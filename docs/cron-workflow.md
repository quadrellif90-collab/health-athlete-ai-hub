# Cron esterno gratuito — workflow da aggiornare via web UI

Stato: **attivo su `main`**, da aggiornare con la versione corretta qui sotto.
GitHub Actions esegue gli `schedule` **solo dal branch di default (`main`)**:
questo file si modifica da GitHub → branch `main` → `.github/workflows/cron.yml`
(la web UI serve perché l'integrazione GitHub non può scrivere file
`.github/workflows/*`, 403).

## Perché il cron falliva (2026-12-23)

Le sei esecuzioni del workflow `cron` su `main` finivano tutte in errore 403
«Chiave cron non valida» (log Render `cron-rifiutato`, `expectedChars: 32`,
`suppliedChars: 0`): il secret GitHub `HAAH_CRON_SECRET` risultava fatto di
soli spazi/newline, quindi l'header `x-cron-key` arrivava vuoto al server.
Da qui le notifiche di errore a ogni esecuzione (lo schedule GitHub delle
02:30 UTC è arrivato alle 08:58 UTC, con 4 tentativi da 20 s).

## Cosa è cambiato

- **Secret trim** (`tr -d '[:space:]'`): spazi o newline copiati per errore
  non rompono più l'header.
- **Secret vuoto = avviso, non fallimento**: la chiamata sveglia comunque
  Render; il cron in-process gira all'avvio e ogni 10 minuti, recupera il job
  notturno per tutta la giornata (dalle 03:00) e il recap domenica sera
  (recupero lunedì fino alle 12:00). Il workflow resta verde con un
  `::warning::` in Actions.
- **403 = avviso**: se il secret non combacia, il servizio è già sveglio e il
  cron in-process esegue i job; il workflow segnala l'avviso senza notifiche
  di errore. 5xx/rete restano errori veri (dopo i retry).
- **Recap settimanale dalla schedulazione** (`github.event.schedule`): parte
  con `?weekly=1` se è stata la schedulazione domenicale, anche quando GitHub
  la ritarda di ore o finisce lunedì (non dipende più dall'ora del runner).
- **Server**: `POST /api/cron` salta i job già eseguiti oggi dall'istanza e il
  cron in-process salta quelli fatti dal cron esterno (niente doppio sync).
- **Recap mensile**: il cron in-process lo invia il primo del mese dalle 03:00
  locali (il ping notturno sveglia Render), con recupero il giorno 2 fino alle
  12:00 e chiave del mese precedente per non duplicarlo. `POST
  /api/cron?monthly=1` permette di forzarlo anche da un workflow esterno, con
  lo stesso segreto.
- **Free**: solo GitHub Actions (già configurato) + Render Free; nessun servizio
  a pagamento.

## Passi di Filippo (una volta sola)

1. GitHub → repo `health-athlete-ai-hub` → Settings → Secrets and variables →
   Actions → secret `HAAH_CRON_SECRET` → **Update**: incolla il valore di
   `CRON_SECRET` di Render senza spazi né newline (32 caratteri).
2. GitHub → branch `main` → `.github/workflows/cron.yml` → Edit → incolla il
   contenuto qui sotto → Commit.

## Contenuto `.github/workflows/cron.yml`

```yaml
name: cron

on:
  schedule:
    # 02:30 UTC = 03:30 Europe/Rome (inverno) / 04:30 (estate): sveglia per il sync notturno.
    - cron: '30 2 * * *'
    # Domenica 17:30 UTC = 18:30 Europe/Rome (inverno) / 19:30 (estate): recap settimanale.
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
          CRON_SCHEDULE: ${{ github.event.schedule }}
        run: |
          set -eu
          # Il recap settimanale dipende dalla schedulazione che ha svegliato il
          # job, non dall'ora del runner (GitHub Actions può ritardare di ore).
          WEEKLY=""
          if [ "$CRON_SCHEDULE" = "30 17 * * 0" ]; then WEEKLY="?weekly=1"; fi
          # Trim: spazi/newline copiati per errore non devono rompere il cron.
          SECRET="$(printf '%s' "$HAAH_CRON_SECRET" | tr -d '[:space:]')"
          if [ -z "$SECRET" ]; then
            echo "::warning::Secret HAAH_CRON_SECRET mancante o fatto di soli spazi: sveglio il servizio, il cron in-process recupera i job alla riattivazione."
            curl --silent --show-error --output /dev/null --write-out 'wake HTTP %{http_code}\n' \
              --max-time 240 --retry 3 --retry-delay 20 --retry-all-errors \
              -X POST "https://health-athlete-ai-hub.onrender.com/api/cron" \
              -H "Content-Type: application/json" -d '{}'
            exit 0
          fi
          BODY="$(mktemp)"
          set +e
          CODE="$(curl --fail-with-body --silent --show-error --output "$BODY" --write-out '%{http_code}' \
            --max-time 240 --retry 3 --retry-delay 20 --retry-all-errors \
            -X POST "https://health-athlete-ai-hub.onrender.com/api/cron${WEEKLY}" \
            -H "Content-Type: application/json" \
            -H "x-cron-key: ${SECRET}" \
            -d '{}')"
          CURL_EXIT=$?
          set -e
          cat "$BODY"; echo
          if [ "$CURL_EXIT" -eq 0 ]; then exit 0; fi
          if [ "$CODE" = "403" ]; then
            echo "::warning::Chiave cron rifiutata (HTTP 403): il servizio è sveglio e il cron in-process recupera i job; aggiorna HAAH_CRON_SECRET con il valore di CRON_SECRET di Render."
            exit 0
          fi
          if [ -z "$CODE" ] || [ "$CODE" = "000" ]; then
            echo "::error::Cron irraggiungibile (rete/timeout dopo i retry)."
            exit 1
          fi
          echo "::error::Il cron ha risposto HTTP ${CODE}."
          exit 1
```

## Note

- L'endpoint `POST /api/cron` è idempotente: doppia chiamata concorrente
  condivide la stessa esecuzione notturna; una chiamata dopo un job già fatto
  oggi risponde `{ skipped: "gia-eseguito" }` (verificato da test HTTP demo).
- Senza secret il job sveglia comunque il servizio; il cron in-process copre
  la giornata. Con secret sbagliato il workflow resta verde con un avviso.
- 5xx dopo i retry e problemi di rete restano errori del job (curl esce non 0).
- Rollback: disattiva il workflow da Actions o rimuovi il secret; il cron
  in-process resta come ripiego quando il servizio è sveglio.
