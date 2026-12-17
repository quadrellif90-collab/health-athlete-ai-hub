# Health Athlete AI Hub

Plancia multiutente per atleta, coach e squadre: Google OAuth via Nhost, integrazioni personali con token cifrati sul server, coach AI locale o BYOK. **Tutto free**: nessun abbonamento, nessuna API a pagamento.

## Cos'è

- check-in del mattino: sonno, HRV, FC a riposo, forma, readiness, sessione di oggi, meteo per uscire
- allenamento di tutte le discipline (bici, corsa, nuoto, forza, cammino), non solo ciclismo
- piano contro fatto: confronto giorno per giorno tra calendario e attività, con deriva aerobica
- builder di sedute strutturate (passi, ripetute, target %FTP/LTHR/passo/RPE) con carico stimato, libreria e push sul calendario Intervals.icu previa approvazione
- analisi dagli stream: best effort, curva potenza, potenza critica e W′, decoupling, VO2max stimato, previsioni gara
- forza: serie, ripetizioni, carico, RPE, volume, progressione e e1RM
- gear: km per bici/scarpe, tagliandi e promemoria
- diario alimentare (Open Food Facts, barcode, libreria interna) e obiettivi kcal/macro legati al carico
- piano pasti dinamico con fueling prima/durante/dopo, carico carboidrati, strategia gara, aderenza e focus plan
- peso, misure, idratazione, recupero (baseline HRV, sonno, trend peso)
- calendario e obiettivi, sincronizzati con Intervals.icu (e quindi Garmin/Wahoo/Zwift), con gare A/B/C, malattia e ferie
- coach AI (locale senza chiave o provider BYOK), coach umano con consenso esplicito, squadre
- endpoint MCP read-only per il coach in FreeMilk

## Architettura

- **App**: Node 22 senza dipendenze (`server.mjs`) + SPA React/Vite in `web/` (build in `web/dist`, servita dal server). `Dockerfile` per FreeMilk/Render.
- **Database e auth**: Nhost (free) — GraphQL + Auth (Google OAuth, PKCE). Schema versionato in `nhost/migrations/default/` e permessi Hasura in `nhost/metadata/`; migrazioni e metadata vanno applicati a Nhost prima del deploy. Verifica live: le tabelle applicative esistono nel database, ma non sono ancora esposte nel GraphQL API; non inserire dati personali finché metadata e permessi non sono verificati.
- **Accesso ai dati**: le richieste personali usano il JWT Nhost dell'utente e i filtri `X-Hasura-User-Id`. Il server usa `NHOST_GRAPHQL_ADMIN_SECRET` solo lato server per flussi privilegiati (coach/team, job, MCP) e per leggere o scrivere credenziali provider cifrate con filtro esplicito sull'utente. Nessun accesso PostgreSQL diretto all'avvio o nelle API.
- **Cifratura**: in produzione `TOKEN_ENCRYPTION_KEY` è obbligatoria e deve codificare 32 byte (64 caratteri esadecimali o Base64). I dati cifrati con la precedente derivazione dalla URL DB restano leggibili durante la transizione; le nuove cifrature usano solo la chiave dedicata.
- **Sessione**: dopo il login Google il server scambia il codice PKCE con Nhost, verifica l'utente e salva la sessione in un cookie `hah_session` cifrato AES-256-GCM, HttpOnly, SameSite=Lax.
- **Integrazioni personali**: ogni utente collega le proprie (Intervals.icu con API key cifrata sul server; Open Food Facts e Open-Meteo senza chiave). Le API key non tornano mai al browser.
- **Coach AI**: locale (regole, zero chiavi) o BYOK (OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, Mistral — solo endpoint ufficiali HTTPS).
- **Automazioni**: sync notturno in-process (03–05) e recap settimanale domenica sera via Resend (se `RESEND_API_KEY`); endpoint `POST /api/cron` per cron esterni, autenticato solo dall’header `x-cron-key` con il valore di `CRON_SECRET`. Le richieste GET e le chiavi in URL sono rifiutate.
- **MCP**: `POST /mcp` (Streamable HTTP, JSON-RPC) read-only per il coach in FreeMilk: strumenti `get_today`, `get_week`, `get_activities`, `get_nutrition`, `get_plan`, `get_week_plan`, `get_analysis`, `get_strength`. Token per utente mostrato in Integrazioni; header `Authorization: Bearer <token>` o `X-API-Key`.
- **Logica pura e testata** (`server/`): `analysis.mjs` (stream, best effort, CP/W′, decoupling, VO2max, Riegel), `planning.mjs` (builder, carico, push, piano/fatto, gear, regole del coach), `fueling.mjs` (pasti, fueling, gara, aderenza, focus), `strength.mjs` (serie, volume, progressione). Test in `tests/` con `node:test`; CI in `.github/workflows/checks.yml`.

## Variabili (tutte free)

| Nome | Serve per |
|---|---|
| `NHOST_SUBDOMAIN` / `NHOST_REGION` | URL Nhost Auth e GraphQL (default `rvjmvzijhcbtxsudsevy` / `eu-central-1`) |
| `NHOST_GRAPHQL_URL` | Endpoint GraphQL completo, opzionale se si usano subdomain e regione |
| `NHOST_GRAPHQL_ADMIN_SECRET` | Segreto server-only Nhost, necessario per operazioni coach/team, processi di sistema e gestione server-side delle credenziali provider cifrate; mai esposto al browser |
| `TOKEN_ENCRYPTION_KEY` | Obbligatoria in produzione: chiave AES-256-GCM di 32 byte, in hex (64 caratteri) o Base64; mantiene la cifratura dei token |
| `DATABASE_URL` / `NHOST_DB_URL` | Non usate per connessioni runtime; mantenerne almeno una temporaneamente solo per decifrare i segreti legacy cifrati dalla vecchia URL DB |
| `RESEND_API_KEY` (opzionale) | Recap settimanale via Resend |
| `CRON_SECRET` (opzionale, necessario per cron esterni) | Segreto casuale di almeno 32 byte, ricevuto solo nell’header `x-cron-key` per `POST /api/cron`; mai nella URL |
| `RECAP_FROM` (opzionale) | Mittente del recap (default `onboarding@resend.dev`) |
| `SENTRY_DSN` (opzionale) | Errori client inviati a Sentry via `/api/client-error` |
| `APP_URL` (opzionale) | URL pubblico per link e MCP |

## API

Tutte sotto `/api`; sessione richiesta tranne `/api/health`, `/api/config` e `/api/auth/*`.

- `GET /api/health`, `GET /api/config`
- `POST /api/auth/callback`, `POST /api/auth/logout`
- `GET /api/me`, `PATCH /api/profile`
- `GET|PUT /api/state`
- `GET /api/connections`, `POST /api/connections/intervals`, `POST /api/connections/intervals/sync`, `DELETE /api/connections/:provider`
- `GET|POST /api/workouts`, `DELETE /api/workouts/:id`
- `POST /api/plan/push` (anteprima senza `approved`, scrittura con `approved: true`), `POST /api/plan/event`, `DELETE /api/plan/event/:id`
- `GET /api/plan/week`, `POST /api/plan/propose`
- `POST /api/analyze`, `GET /api/analysis`
- `GET|POST /api/gear`, `DELETE /api/gear/:id`
- `GET|POST /api/strength`, `DELETE /api/strength/:id`
- `GET /api/nutrition/plan`, `POST /api/nutrition/race`, `GET /api/nutrition/adherence`
- `GET|POST /api/focus`
- `GET|POST /api/races`, `DELETE /api/races/:id`, `PUT /api/availability`
- `GET /api/foods/search?q=&barcode=`, `GET /api/foods/library`, `GET /api/weather?lat=&lon=`
- `GET|POST /api/ai/providers`, `DELETE /api/ai/providers/:id`
- `GET|POST /api/chat/threads`, `GET|POST /api/chat/threads/:id/messages`
- `GET /api/coach/links`, `POST /api/coach/invite`, `POST /api/coach/accept`, `GET /api/coach/roster`, `POST /api/coach/consent/:linkId`, `POST /api/coach/revoke/:linkId`, `GET /api/coach/athlete/:id`
- `GET|POST /api/teams`, `POST /api/teams/join`
- `GET /api/export`, `DELETE /api/account`
- `POST /api/cron` (header `x-cron-key`; `?weekly=1` per il recap; GET e segreti in URL rifiutati)
- `POST /mcp` (token MCP)

## Sicurezza

- Token delle integrazioni cifrati AES-256-GCM sul server; mai in chiaro in DB o nel browser.
- Il browser non riceve mai le API key: le chiamate ai provider passano dal server.
- Cookie di sessione cifrato, HttpOnly, SameSite=Lax, Secure in produzione.
- Le tabelle con dati personali applicano filtri per utente in Hasura; il ruolo `user` non può leggere i campi delle credenziali provider cifrate. Il server li legge e aggiorna con il segreto admin e filtro esplicito sull'utente; le letture coach cross-account avvengono solo dopo il controllo del link attivo e degli scope di consenso (`activities`, `wellness`, `nutrition`, `notes`, `chat`, `plans`). Il segreto admin non arriva al browser.

## Moduli (tab)

1. **Oggi** — readiness, sonno/HRV/FC, meteo, eventi di oggi, carico 7 giorni, bilancio kcal/macro, forma/peso.
2. **Allenamento** — schede: *Settimana* (carico per sport, prossimi workout, piano contro fatto, regole del coach, nuovo evento), *Builder* (passi, ripetute, target, stima carico, libreria, anteprima e push), *Analisi* (curva potenza, CP/W′, VO2max, previsioni, dettaglio per attività), *Forza* (registro serie, volume, progressione, e1RM), *Gare e gear* (gare A/B/C, disponibilità settimanale, componenti e tagliandi).
3. **Nutrizione** — schede: *Piano e gara* (piano pasti ricalcolato, fueling attorno alla seduta, consigli, strategia gara, aderenza, filtri dieta, focus plan) e *Diario* (target, ricerca Open Food Facts/barcode con fallback alla libreria interna, pasti, acqua, TDEE adattivo, check-in).
4. **Corpo** — peso, misure (vita, torace), recupero (baseline HRV, sonno, trend EMA).
5. **Coach** — modalità (solo/AI/umano/squadra), inviti e consensi, roster, provider AI, chat.
6. **Integrazioni** — Intervals.icu, fonti gratuite, MCP per il coach, stato connessioni.
7. **Squadra** — crea squadra, entra con codice, membri e ruoli.

## Sviluppo

`npm test` esegue i test dei moduli (`node:test`, nessuna dipendenza). `npm run check` verifica la sintassi di tutti i moduli del server. La web app si costruisce con `npm run build` dentro `web/` (TypeScript + Vite).

## Documenti

- [docs/GAP-MERCATO.md](docs/GAP-MERCATO.md) — gap rimanenti rispetto al top del mercato
- [docs/PIANO-GAP.md](docs/PIANO-GAP.md) — gap e prossime fette
- [docs/MCP-FREE-OPZIONI.md](docs/MCP-FREE-OPZIONI.md) — opzioni MCP/integrazioni gratuite
