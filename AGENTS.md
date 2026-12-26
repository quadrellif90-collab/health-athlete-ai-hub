# AGENTS.md — guida per chi lavora su questo repository

**Health Athlete AI Hub** è una plancia multiutente per atleta, coach e squadre: allenamento, nutrizione, recupero, forza, integrazioni (Intervals.icu, server MCP) e coach AI. Tutta l’interfaccia è in italiano.

Prima di modificare codice leggi [docs/HANDOFF.md](docs/HANDOFF.md): contiene stato attuale, roadmap rimanente, decisioni di progetto, vincoli di sicurezza e come verificare. Il [README.md](README.md) descrive architettura, API e variabili d’ambiente.

## Regole rapide

- **Stack**: Node 22 senza dipendenze per il server (`server.mjs` + moduli puri in `server/`), SPA React + Vite + TypeScript in `web/` (build in `web/dist`), Nhost (GraphQL + Auth), Hasura metadata e migrazioni in `nhost/`, `Dockerfile` multi-stage; produzione su Render Free (https://health-athlete-ai-hub.onrender.com, branch `health-athlete-ai-hub`).
- **Non committare segreti**: `.env`, `.env.*` (tranne `.env.example`), chiavi, token. Il browser non deve mai ricevere API key, token provider o segreti cifrati: passano solo dal server.
- **Logica pura e testata**: i moduli `server/*.mjs` e `web/src/*.mjs` senza I/O hanno test in `tests/` con `node:test`. Aggiungi o aggiorna i test quando cambi quella logica.
- **UI**: componenti in `web/src/App.tsx`, `web/src/views-extra.tsx`, `web/src/recipes.tsx`, `web/src/recovery.tsx`; formattazione pura in `web/src/views-format.mjs`; stili in `web/src/styles.css` (tema Pedale Bellariese / Fuel Coach: palette del club blu notte `#001319`, turchese `#1DBECF`, verde PB `#00FABC`, blu cyano `#0066B3` per accenti, barre, grafici e focus, carta fredda `#EEF3F5`, superfici `#FDFEFE`, grigio `#4C5B5F`, bordi `#D1D8DB`/`#BAC2C5`, pannelli `#001319`/`#14262B`; vetro con blur, header e barra laterale scuri da 1024 px, barra inferiore su mobile, tipografia display maiuscola con font locali Manrope e Barlow Condensed serviti da `/fonts`, nessuna richiesta esterna); testi in italiano, apostrofi tipografici `’` dove già usati. Versione applicativa a fonte unica in `server/version.mjs` (1.2.0, deployata e verificata su Render).
- **Nhost**: schema versionato in `nhost/migrations/default/`, permessi in `nhost/metadata/`. Le richieste personali usano il JWT dell’utente e i filtri `X-Hasura-User-Id`; il segreto admin resta solo lato server.
- **Dati e privacy**: ogni utente vede e modifica solo i propri dati. Il coach vede un atleta solo con link attivo e consenso esplicito per scope. Esportazioni e note non devono contenere token.
- **API**: tutte sotto `/api`, JSON, sessione via cookie `hah_session` (AES-256-GCM, HttpOnly, SameSite=Lax, Secure in produzione). Le mutazioni richiedono `Content-Type: application/json` e stessa origine.
- **Stile**: moduli ESM `.mjs`, funzioni piccole, commenti in italiano, nessuna nuova dipendenza senza necessità. Segui la struttura e i nomi già presenti.

## Comandi

```bash
npm ci
npm run lint       # lint leggero senza dipendenze (scripts/lint.mjs)
npm run check      # node --check su tutti i moduli del server
npm test           # node --test tests/*.test.mjs
npm run coverage   # coverage integrata Node, nessuna dipendenza
cd web && npm ci && npm run build   # tsc -b + vite build
```

Demo locale senza Nhost (solo sviluppo, dati in memoria):

```bash
NODE_ENV=development DEMO_MODE=true npm start
```

Assicurati che `NHOST_SUBDOMAIN`, `NHOST_GRAPHQL_URL` e `NHOST_GRAPHQL_ADMIN_SECRET` non siano impostate nel guscio, altrimenti la demo non viene attivata.

Docker (stesso controllo di CI + build web):

```bash
docker build -t health-athlete-ai-hub .
docker run --rm -p 8080:8080 health-athlete-ai-hub
```

La produzione richiede `TOKEN_ENCRYPTION_KEY` (32 byte hex/base64 oppure segreto casuale ≥32 caratteri derivato con SHA-256), `NHOST_GRAPHQL_ADMIN_SECRET` e `APP_URL` HTTPS stabile. Vedi `.env.example`.

## Cosa resta da fare

Roadmap: **124 di 177 fatte** (tutte le 118 voci storiche completate più l’export CSV, i totali giornalieri di fibre, zuccheri e sodio, il filtro dei pasti del diario per gruppo, l’andamento settimanale di fibre, zuccheri e sodio, Garmin Connect con la chiave personale e Oura con il token personale; 52 nuove proposte dalla ricerca GitHub e Ultrahuman con OAuth in attesa). Versione **1.2.0** deployata su Render e verificata dall'esterno (`/api/health`, `/api/config`); CI GitHub verde sul commit allineato `09434ea`. Restano gli step che richiedono un account reale o una decisione (prove OAuth/cancellazione/isolamento, migrazione CAS su Nhost, merge di `main`, VAPID push): elenco preciso in [docs/HANDOFF.md](docs/HANDOFF.md) §8. Piano a wave P0–P3: [docs/ROADMAP.md](docs/ROADMAP.md).

## Allineamento servizi (regola di Filippo, 2026-12-22)

A ogni modifica allinea sempre ogni servizio collegato — repository/GitHub, host (Render), database/auth (Nhost), variabili d'ambiente, URL/redirect, documentazione (README/HANDOFF) e memoria — e controlla che tutto sia ok prima di consegnare: test e build verdi, deploy verificato dall'esterno (`/api/health`, `/api/config`), nessun documento o impostazione rimasto indietro rispetto al codice. Se un pezzo non è verificabile, dichiaralo esplicitamente invece di darlo per allineato.

## Verifica prima di consegnare

- `npm run lint && npm run check && npm test`
- `cd web && npm ci && npm run build` (lockfile versionati: niente `npm install` senza aggiornare il lockfile)
- Se tocchi `server.mjs` o Nhost: verifica anche il flusso con un account vero o due account usa-e-getta, senza usare dati reali.
- Se tocchi UI: controlla almeno una volta a 390–430 px di larghezza, con tastiera e safe area iOS.
- Non lasciare la produzione rotta: dopo ogni push sul branch `health-athlete-ai-hub` Render redeploya da solo; verifica `/api/health` e `/api/config` su https://health-athlete-ai-hub.onrender.com.
