#!/usr/bin/env bash
# Rinnova il segreto dell'app registration (scade ogni 2 anni) e aggiorna la Function App.
set -euo pipefail
cd "$(dirname "$0")/.."
source deploy/azure.env
SECRET=$(az ad app credential reset --id "$APP_ID" --display-name "nota-spese" --years 2 --query password -o tsv --only-show-errors)
az functionapp config appsettings set -g "$RG" -n "$APP" -o none --settings \
  "GRAPH_CLIENT_SECRET=$SECRET" "MICROSOFT_PROVIDER_AUTHENTICATION_SECRET=$SECRET"
echo "Segreto rinnovato."
