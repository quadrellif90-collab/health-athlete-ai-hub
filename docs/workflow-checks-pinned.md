# Workflow CI con action pinnate a SHA — da applicare via web UI

Stato al 2026-12-22: **preparato, non applicato**. Il file
`.github/workflows/checks.yml` non è modificabile tramite l'integrazione
GitHub di Muse (403 sui workflow): va incollato da Filippo (o da Muse nel
suo Chrome) nell'editor web di GitHub, poi verificato con la CI verde.

## Pin applicati in questo contenuto

- `actions/checkout` v4.4.0 →
  `11d5960a326750d5838078e36cf38b85af677262`
- `actions/setup-node` v4.4.0 →
  `49933ea5288caeca8642d1e84afbd3f7d6820020`

SHA corroborati da più fonti pubbliche indipendenti il 2026-12-22 (tag
`v4`/`v4.4.0` correnti). Prima di incollare, riverificarli dalla pagina
release ufficiale o con `gh api repos/actions/checkout/commits/v4.4.0 --jq .sha`
(e analogo per `setup-node`): un pin sbagliato deve far fallire la CI, non
passare in silenzio.

Unico cambiamento funzionale rispetto al workflow attuale: aggiunto lo step
`npm run lint` nel job server (il lint esiste già ed è eseguito nel
Dockerfile, ma non in CI).

## Immagine Docker: digest ancora da pinnare

`Dockerfile` usa ancora `node:22-slim` (tag mobile) in tutti e tre gli stage.
Il tentativo di risolvere il digest dal registry Docker Hub il 2026-12-22 non
è andato a buon fine (richiesta di rete non approvata in tempo): **nessun
digest è stato inventato**. Per chiudere P2-06, da una macchina con rete:

```bash
docker buildx imagetools inspect node:22-slim
# oppure: docker pull node:22-slim && docker inspect --format='{{index .RepoDigests 0}}' node:22-slim
```

Poi sostituire ogni `FROM node:22-slim` con
`FROM node:22-slim@sha256:<digest>` (stesso digest nei tre stage), build CI
verde, e annotare qui data e digest. Aggiornamento periodico: ripetere la
procedura e bumpare il digest in un commit dedicato, mai a mano da memoria.

## Contenuto completo da incollare in `.github/workflows/checks.yml`

```yaml
name: checks

on:
  push:
    branches: [health-athlete-ai-hub, main]
  pull_request:

permissions:
  contents: read

concurrency:
  group: checks-${{ github.ref }}
  cancel-in-progress: true

jobs:
  server:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0
      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0
        with:
          node-version: '22'
          cache: npm
          cache-dependency-path: package-lock.json
      - name: Installa dipendenze (lockfile)
        run: npm ci --ignore-scripts --no-audit --no-fund
      - name: Lint leggero senza dipendenze
        run: npm run lint
      - name: Sintassi di tutti i moduli del server
        run: npm run check
      - name: Test (node:test, inclusi HTTP demo-mode)
        run: npm test

  web:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0
      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0
        with:
          node-version: '22'
          cache: npm
          cache-dependency-path: web/package-lock.json
      - name: Installa dipendenze web (lockfile)
        working-directory: web
        run: npm ci --no-audit --no-fund
      - name: Audit dipendenze web (blocca su high/critical)
        working-directory: web
        run: npm audit --audit-level=high
      - name: Typecheck e build
        working-directory: web
        run: npm run build

  docker:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0
      - name: Build immagine Docker di produzione
        run: docker build -t health-athlete-ai-hub:ci .
```
