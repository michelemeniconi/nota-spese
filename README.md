# Nota Spese

App aziendale per la nota spese mensile. Ognuno entra con il proprio account Microsoft 365, fotografa gli scontrini, li assegna a una sezione (es. *Carta aziendale* / *Spese personali*) e ogni mese l'app invia in automatico, dalla casella Outlook della persona, un'email con il recap e il PDF di tutti gli scontrini.

## Cosa fa

- **Foto dello scontrino → dati compilati.** Esercizio, data, importo e categoria vengono letti dalla foto (Azure AI Document Intelligence). La persona controlla e salva.
- **Sezioni personalizzabili.** Ognuno sceglie le proprie sezioni (fino a 6); la numerazione riparte da 01 in ogni sezione, ogni mese. Ogni scontrino è nominato `NN - Esercizio` in ordine di foto.
- **Recap e PDF.** Riepilogo per sezione con subtotali, totale e importi per categoria; PDF con la pagina di riepilogo e una pagina per ogni scontrino con la sua foto.
- **Invio automatico.** Ognuno sceglie destinatari, copia conoscenza e giorno del mese (1-28). Quel giorno, alle 7:30 circa, parte la nota spese del mese precedente. Una sola volta per mese: se è già stata inviata a mano, non viene ripetuta. Anche il pulsante *Invia email ora* chiede conferma prima di inviare.
- **Vista azienda** (solo amministratori): totali di ogni persona per mese, stato dell'invio, PDF di ciascuno.
- **Si installa sul telefono** come un'app (icona sulla schermata Home, a tutto schermo).

## Come è fatta

| Parte | Servizio Azure |
|---|---|
| App web + API + invio programmato | Azure Functions, piano Flex Consumption (Node.js 22) |
| Accesso | Autenticazione integrata App Service con Microsoft Entra ID (solo account della tua organizzazione) |
| Foto e dati | Azure Storage (Blob per le foto, Table per scontrini e impostazioni) |
| Lettura scontrini | Azure AI Document Intelligence, modello `prebuilt-receipt` |
| Email | Microsoft Graph: bozza nella casella dell'utente, PDF allegato, invio |

Nessun dato esce dal tuo tenant Azure / Microsoft 365.

## Installazione (circa 15 minuti)

Ti servono:
- un **abbonamento Azure** su cui hai il ruolo *Proprietario* o *Collaboratore*;
- un **amministratore globale di Microsoft 365**, che deve approvare una volta che l'app invii email per conto degli utenti. Se non lo sei tu, lo script ti stampa il link da mandargli.

Passi:

1. Su GitHub, nella pagina di questo repository: **Code → Download ZIP**.
2. Apri [portal.azure.com](https://portal.azure.com) e fai clic sull'icona **Cloud Shell** (`>_`) in alto. Scegli **Bash**.
3. In Cloud Shell: **Gestisci file → Carica** e carica lo ZIP.
4. Scrivi:
   ```bash
   unzip nota-spese-main.zip && cd nota-spese-main
   ```
   ```bash
   bash deploy/setup.sh
   ```
5. Lo script ti chiede conferma dell'abbonamento, l'email degli amministratori e la regione (premi Invio per *westeurope*). Poi crea tutto da solo e alla fine stampa l'indirizzo dell'app, tipo `https://nota-spese-ab12c.azurewebsites.net`.
6. Se lo script dice che manca il consenso dell'amministratore, manda il link stampato all'amministratore Microsoft 365: deve aprirlo e premere **Accetta**.

### Sul telefono

Apri l'indirizzo dell'app ed entra con l'account aziendale, poi:
- **iPhone (Safari):** Condividi → **Aggiungi alla schermata Home**.
- **Android (Chrome):** menu ⋮ → **Installa app** (o *Aggiungi a schermata Home*).

Manda lo stesso indirizzo ai colleghi: entrano con il loro account e ognuno imposta le sue sezioni e i suoi destinatari da ⚙︎ Impostazioni.

### Aggiornare l'app

Dopo una modifica al codice, da Cloud Shell nella cartella del progetto:
```bash
bash deploy/deploy-code.sh
```

Il segreto dell'app scade dopo 2 anni. Per rinnovarlo:
```bash
bash deploy/renew-secret.sh
```

## Sicurezza: limitare chi usa l'app e da quali caselle si invia

L'app chiede a Microsoft Graph i permessi *Mail.Send* e *Mail.ReadWrite* di tipo applicazione: è ciò che permette l'invio automatico anche quando la persona non ha l'app aperta. Per impostazione predefinita, però, Microsoft concede questi permessi su **tutte** le caselle del tenant. Il codice invia solo dalla casella di chi ha attivato l'invio, ma è buona pratica limitare anche i permessi:

1. **Solo alcune persone possono entrare.** Portale Azure → *Microsoft Entra ID* → *Applicazioni aziendali* → **Nota Spese** → *Proprietà*: **Assegnazione utenti obbligatoria = Sì**. Poi in *Utenti e gruppi* aggiungi il gruppo dei dipendenti che usano l'app.
2. **Invio solo dalle caselle di quel gruppo.** Con *RBAC for Applications* di Exchange Online puoi limitare *Mail.Send* e *Mail.ReadWrite* ai membri di un gruppo. Segui la guida Microsoft [Role Based Access Control for Applications in Exchange Online](https://learn.microsoft.com/exchange/permissions-exo/application-rbac). Dopo aver assegnato i ruoli limitati in Exchange, togli i due permessi *Application* dall'app registration in Entra: se restano, continuano a valere su tutto il tenant.

## Costi indicativi

Con poche decine di utenti la spesa resta di pochi euro al mese:
- **Azure Functions Flex Consumption:** paghi solo l'uso. Un'app usata poche volte al giorno rientra di norma nella quota gratuita mensile.
- **Storage:** pochi centesimi al mese per migliaia di foto (circa 200 KB l'una).
- **Document Intelligence:** il piano gratuito F0 legge 500 pagine al mese. Oltre, con il piano S0, si paga per pagina letta (circa 1 centesimo a scontrino).

Controlla i prezzi aggiornati nel [calcolatore Azure](https://azure.microsoft.com/pricing/calculator/).

## Sviluppo in locale

```bash
npm install
```
```bash
npm test
```

Per avviare l'app in locale servono [Azure Functions Core Tools](https://learn.microsoft.com/azure/azure-functions/functions-run-local) e [Azurite](https://learn.microsoft.com/azure/storage/common/storage-use-azurite). Copia `local.settings.example.json` in `local.settings.json`: con `DEV_USER_OID` impostato l'app usa un utente di prova, senza login. Questa scorciatoia è disattivata automaticamente una volta pubblicata su Azure. Poi:
```bash
func start
```

### Struttura

```
src/functions/api.js      API: profilo, scontrini, PDF, invio, vista azienda
src/functions/monthly.js  invio automatico (ogni mattina controlla chi deve inviare oggi)
src/functions/static.js   serve l'app web (cartella public/)
src/lib/report.js         numerazione "NN - Esercizio", totali, testo del recap
src/lib/pdf.js            PDF di riepilogo + una pagina per scontrino
src/lib/mail.js           invio via Microsoft Graph (allegati grandi con upload session)
src/lib/ocr.js            lettura scontrini con Document Intelligence
src/lib/store.js          Azure Table + Blob Storage
public/                   app web installabile (PWA)
deploy/                   script di installazione per Azure Cloud Shell
```
