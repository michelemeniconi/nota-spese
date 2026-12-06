#!/usr/bin/env bash
# Pubblica (o aggiorna) il codice dell'app su Azure. Uso: bash deploy/deploy-code.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source deploy/azure.env
echo "-> Preparo il pacchetto"
rm -rf .build && mkdir .build
cp -r host.json package.json package-lock.json src public .build/
( cd .build && npm ci --omit=dev --no-audit --no-fund --loglevel=error && zip -qr ../app.zip . )
rm -rf .build
echo "-> Pubblico su $APP"
az functionapp deployment source config-zip -g "$RG" -n "$APP" --src app.zip -o none
rm -f app.zip
echo "Fatto: https://$HOST"
