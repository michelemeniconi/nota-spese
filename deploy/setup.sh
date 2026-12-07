#!/usr/bin/env bash
# Crea su Azure tutto ciò che serve a Nota Spese e pubblica l'app.
# Da eseguire UNA volta in Azure Cloud Shell (Bash), dalla cartella del progetto:
#   bash deploy/setup.sh
set -euo pipefail
cd "$(dirname "$0")/.."

STATE=deploy/azure.env
if [[ -f "$STATE" ]]; then
  echo "Questa installazione esiste già ($STATE). Per aggiornare il codice usa: bash deploy/deploy-code.sh"
  exit 1
fi

az config set extension.use_dynamic_install=yes_without_prompt --only-show-errors >/dev/null

echo "== Nota Spese: installazione su Azure =="
az account show --query "{abbonamento:name, tenant:tenantId}" -o table
read -rp "Procedo su questo abbonamento? [s/N] " ok; [[ "${ok,,}" == "s" ]] || exit 1
read -rp "Email degli amministratori (vedono le spese di tutti), separate da virgola: " ADMIN_EMAILS
read -rp "Regione Azure [italynorth]: " LOCATION; LOCATION=${LOCATION:-italynorth}

SUFFIX=$(od -An -N3 -tx1 /dev/urandom | tr -d ' \n' | cut -c1-5)
RG="rg-nota-spese"
ST="notaspese${SUFFIX}"
DI="notaspese-ocr-${SUFFIX}"
APP="nota-spese-${SUFFIX}"
TENANT_ID=$(az account show --query tenantId -o tsv)

echo "-> Attivo i servizi Azure necessari sull'abbonamento (solo la prima volta richiede qualche minuto)"
for NS in Microsoft.Web Microsoft.Storage Microsoft.CognitiveServices Microsoft.Insights Microsoft.OperationalInsights; do
  az provider register -n "$NS" --wait -o none
done

echo "-> Gruppo di risorse $RG ($LOCATION)"
az group create -n "$RG" -l "$LOCATION" -o none

echo "-> Archivio (Storage) $ST"
az storage account create -n "$ST" -g "$RG" -l "$LOCATION" --sku Standard_LRS --kind StorageV2 \
  --min-tls-version TLS1_2 --allow-blob-public-access false -o none
ST_CONN=$(az storage account show-connection-string -n "$ST" -g "$RG" --query connectionString -o tsv)

echo "-> Lettura scontrini (Document Intelligence) $DI"
DI_OK=0
for DI_LOC in "$LOCATION" francecentral swedencentral northeurope germanywestcentral; do
  for SKU in F0 S0; do
    if az cognitiveservices account create -n "$DI" -g "$RG" -l "$DI_LOC" --kind FormRecognizer --sku "$SKU" \
         --custom-domain "$DI" --yes -o none 2>/dev/null; then
      echo "   Creato in $DI_LOC (piano $SKU)"; DI_OK=1; break 2
    fi
  done
done
[[ $DI_OK == 1 ]] || { echo "Impossibile creare Document Intelligence in nessuna regione."; exit 1; }
DI_ENDPOINT=$(az cognitiveservices account show -n "$DI" -g "$RG" --query properties.endpoint -o tsv)
DI_KEY=$(az cognitiveservices account keys list -n "$DI" -g "$RG" --query key1 -o tsv)

echo "-> Function App $APP (Flex Consumption, Node 22)"
az functionapp create -g "$RG" -n "$APP" --storage-account "$ST" --flexconsumption-location "$LOCATION" \
  --runtime node --runtime-version 22 -o none
HOST=$(az webapp show -g "$RG" -n "$APP" --query defaultHostName -o tsv)
[[ -n "$HOST" ]] || { echo "Indirizzo della Function App non trovato."; exit 1; }

echo "-> Registrazione app in Microsoft Entra ID"
APP_ID=$(az ad app create --display-name "Nota Spese" --sign-in-audience AzureADMyOrg \
  --web-redirect-uris "https://$HOST/.auth/login/aad/callback" --enable-id-token-issuance true --query appId -o tsv)
az ad sp create --id "$APP_ID" -o none 2>/dev/null || true
SECRET=$(az ad app credential reset --id "$APP_ID" --display-name "nota-spese" --years 2 --query password -o tsv --only-show-errors)
# Microsoft Graph: User.Read (accesso), Mail.Send + Mail.ReadWrite (invio dalla casella dell'utente)
az ad app permission add --id "$APP_ID" --api 00000003-0000-0000-c000-000000000000 --api-permissions \
  e1fe6dd8-ba31-4d61-89e7-88639da4683d=Scope b633e1c5-b582-4048-a93e-9f11b44c7e96=Role \
  e2a3a72e-5f79-4c64-b1b1-878b674786c9=Role --only-show-errors -o none
CONSENT_OK=1
sleep 20
az ad app permission admin-consent --id "$APP_ID" --only-show-errors 2>/dev/null || CONSENT_OK=0

echo "-> Impostazioni dell'app"
az functionapp config appsettings set -g "$RG" -n "$APP" -o none --settings \
  "STORAGE_CONNECTION_STRING=$ST_CONN" "DOCINTEL_ENDPOINT=$DI_ENDPOINT" "DOCINTEL_KEY=$DI_KEY" \
  "GRAPH_TENANT_ID=$TENANT_ID" "GRAPH_CLIENT_ID=$APP_ID" "GRAPH_CLIENT_SECRET=$SECRET" \
  "MICROSOFT_PROVIDER_AUTHENTICATION_SECRET=$SECRET" "ADMIN_EMAILS=$ADMIN_EMAILS"

echo "-> Accesso con account Microsoft aziendale"
SUB_ID=$(az account show --query id -o tsv)
cat > /tmp/notaspese-auth.json <<JSON
{ "properties": {
  "platform": { "enabled": true },
  "globalValidation": { "requireAuthentication": true, "unauthenticatedClientAction": "RedirectToLoginPage",
                        "redirectToProvider": "azureactivedirectory" },
  "identityProviders": { "azureActiveDirectory": { "enabled": true,
    "registration": { "openIdIssuer": "https://login.microsoftonline.com/$TENANT_ID/v2.0", "clientId": "$APP_ID",
                      "clientSecretSettingName": "MICROSOFT_PROVIDER_AUTHENTICATION_SECRET" },
    "login": { "loginParameters": ["prompt=select_account"] },
    "validation": { "allowedAudiences": ["api://$APP_ID", "$APP_ID"] } } },
  "login": { "tokenStore": { "enabled": false } },
  "httpSettings": { "requireHttps": true }
} }
JSON
az rest --method put --body @/tmp/notaspese-auth.json -o none \
  --url "https://management.azure.com/subscriptions/$SUB_ID/resourceGroups/$RG/providers/Microsoft.Web/sites/$APP/config/authsettingsV2?api-version=2023-12-01"
rm -f /tmp/notaspese-auth.json

cat > "$STATE" <<ENV
RG=$RG
APP=$APP
ST=$ST
DI=$DI
APP_ID=$APP_ID
TENANT_ID=$TENANT_ID
HOST=$HOST
ENV

bash deploy/deploy-code.sh

echo
echo "================================================================"
echo " Nota Spese è online:  https://$HOST"
echo "================================================================"
if [[ $CONSENT_OK == 0 ]]; then
  echo
  echo "ATTENZIONE: manca il consenso dell'amministratore Microsoft 365 per l'invio email."
  echo "Un amministratore globale deve aprire questo indirizzo e premere 'Accetta':"
  echo "  https://login.microsoftonline.com/$TENANT_ID/adminconsent?client_id=$APP_ID"
fi
echo
echo "Il segreto dell'app scade tra 2 anni: rinnovalo con  bash deploy/renew-secret.sh"
