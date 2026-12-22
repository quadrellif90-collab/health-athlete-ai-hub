# Cron esterno gratuito — workflow da applicare via web UI

Stato: **pronto, da applicare**. L'integrazione GitHub non può scrivere file
`.github/workflows/*` (403), e GitHub Actions esegue gli `schedule` **solo dal
branch di default (`main`)**: il workflow va quindi creato su `main` dalla web
UI di GitHub, anche se l'app si deploya dal branch `health-athlete-ai-hub`.

## Passi di Filippo (una volta sola)

1. Render → servizio `health-athlete-ai-hub` → Environment → copia il valore
   di `CRON_SECRET` (mai in chat/repo).
2. GitHub → repo `health-athlete-ai-hub` → Settings → Secrets and variables →
   Actions → New repository secret: nome `HAAH_CRON_SECRET`, valore incollato.
3. GitHub → branch `main` → Add file → Create new file:
   `.github/workflows/cron.yml` con il contenuto qui sotto → Commit.
4. Actions → workflow `cron` → Run workflow (prova manuale) → esito verde e
   log Render con `cron-sync-notturno` / risposta 200.

## Contenuto `.github/workflows/cron.yml`

```yaml
name: cron

on:
  schedule:
    # 02:30 UTC = 03:30 Europe/Rome (inverno) / 04:30 (estate): finestra 03–05.
    - cron: '30 2 * * *'
    # Domenica 17:30 UTC = 18:30 Europe/Rome (inverno) / 19:30 (estate).
    - cron: '30 17 * * 0'
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: cron
  cancel-in-progress: false

jobs:
  ping:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - name: Ping cron Health Athlete AI Hub
        env:
          HAAH_CRON_SECRET: ${{ secrets.HAAH_CRON_SECRET }}
        run: |
          set -eu
          if [ -z "$HAAH_CRON_SECRET" ]; then echo "Secret HAAH_CRON_SECRET mancante"; exit 1; fi
          WEEKLY=""
          if [ "$(date -u +%u)" = "7" ] && [ "$(date -u +%H)" -ge 17 ]; then WEEKLY="?weekly=1"; fi
          # Timeout lungo: Render Free si risveglia in ~1 minuto. Retry su 5xx/rete.
          curl --fail-with-body --silent --show-error \
            --max-time 240 --retry 3 --retry-delay 20 --retry-all-errors \
            -X POST "https://health-athlete-ai-hub.onrender.com/api/cron${WEEKLY}" \
            -H "Content-Type: application/json" \
            -H "x-cron-key: ${HAAH_CRON_SECRET}" \
            -d '{}'
```

## Note

- L'endpoint `POST /api/cron` è idempotente: doppia chiamata concorrente
  condivide la stessa esecuzione notturna (verificato da test HTTP demo).
- Senza secret il job fallisce in chiaro, senza chiamare l'endpoint.
- Rollback: disattiva il workflow da Actions o rimuovi il secret; il cron
  in-process resta come ripiego quando il servizio è sveglio.
