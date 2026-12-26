# Health Athlete AI Hub

Plancia multiutente per atleta, coach e squadre: Google OAuth via Nhost, integrazioni personali con token cifrati sul server, coach AI locale o BYOK. **Tutto free**: nessun abbonamento, nessuna API a pagamento.

Versione del codice: **1.2.0** (fonte unica `server/version.mjs`, allineata a package/lockfile root+web; health, MCP e Sentry la leggono da lì). Produzione: **Render Free**, https://health-athlete-ai-hub.onrender.com (branch `health-athlete-ai-hub`, auto-deploy a ogni push; Render Free va in spin-down dopo 15 minuti senza richieste, ma il workflow `keepalive.yml` su `main` chiama `/api/health` ogni 5 minuti senza secret e lo tiene sveglio); FreeMilk è stato abbandonato e il preview è de-pubblicato. Ultima verifica dall'esterno sul commit `ed26d9e`: `/api/health` = 1.2.0 con database/auth/cifratura/cron configurati, `/api/config` = backend e auth pronti. CI GitHub verde su quel commit. Roadmap dell’app **123/176** (tutte le 118 voci storiche completate più l’export CSV, i totali giornalieri di fibre, zuccheri e sodio, il filtro dei pasti del diario per gruppo, l’andamento settimanale di fibre, zuccheri e sodio e Garmin Connect con la chiave personale; 53 nuove proposte dalla ricerca GitHub in attesa) e restano gli step che richiedono un account reale o una decisione (elenco in `docs/HANDOFF.md` §8). Tema grafico **Pedale Bellariese** (come Fuel Coach): palette del club (blu notte `#001319`, turchese `#1DBECF`, verde PB `#00FABC`, blu cyano `#0066B3` per accenti, barre e focus, carta fredda `#EEF3F5`, superfici `#FDFEFE`, grigio `#4C5B5F`, pannelli `#001319`/`#14262B`), superfici di vetro, header scuro, barra inferiore su mobile e barra laterale scura da 1024 px, tipografia display maiuscola con font locali Manrope e Barlow Condensed serviti da `/fonts` (licenza OFL, nessuna richiesta esterna) e accesso a pannello scuro in stile PB. La resa visiva reale va verificata su iPhone.

## Cos'è

- check-in del mattino: sonno, HRV, FC a riposo, forma, readiness, sessione di oggi, meteo per uscire
- allenamento di tutte le discipline (bici, corsa, nuoto, forza, cammino), non solo ciclismo
- piano contro fatto: confronto giorno per giorno tra calendario e attività, con deriva aerobica
- builder di sedute strutturate (passi, ripetute, target %FTP/LTHR/passo/RPE) con carico stimato, libreria e push sul calendario Intervals.icu previa approvazione
- analisi dagli stream: best effort, curva potenza, potenza critica e W′, decoupling, VO2max stimato, previsioni gara
- forza: serie, ripetizioni, carico, RPE, volume, progressione e e1RM
- gear: km per bici/scarpe, tagliandi e promemoria
- diario alimentare (Open Food Facts, barcode, libreria interna), dettaglio espandibile di fibre, zuccheri e sodio per alimento, filtro dei pasti di oggi per gruppo, andamento settimanale di fibre, zuccheri e sodio, obiettivi kcal/macro legati al carico e promemoria serale opt-in via email/push se il diario di oggi è vuoto
- piano pasti dinamico con fueling prima/durante/dopo, carico carboidrati, strategia gara, aderenza e focus plan
- peso, misure, idratazione, recupero (baseline HRV, sonno, trend peso)
- calendario e obiettivi, sincronizzati con Intervals.icu (e quindi Garmin/Wahoo/Zwift), con gare A/B/C, malattia e ferie
- sorgente Garmin Connect diretta con chiave personale (attività e recupero: sonno, HRV, FC a riposo, Body Battery, stress, respirazione, SpO2)
- coach AI (locale senza chiave o provider BYOK), coach umano con consenso esplicito, squadre
- endpoint MCP read-only per il coach AI esterno

## Architettura

- **App**: Node 22 senza dipendenze (`server.mjs`) + SPA React/Vite in `web/` (build in `web/dist`, servita dal server). `Dockerfile` per hosting Docker (Render/Koyeb); `render.yaml` per Render Blueprint.
- **Database e auth**: Nhost (free) — GraphQL + Auth (Google OAuth, PKCE). Schema versionato in `nhost/migrations/default/` e permessi Hasura in `nhost/metadata/`; le 25 tabelle applicative (4 migrazioni versionate applicate e riconciliate, più la migrazione CAS `user_state.version` pronta in repo da applicare con i metadata aggiornati) hanno metadata importati con esito consistente. Filtri e preset owner-only sono presenti nei metadata e nel codice, ma **la prova di isolamento con due account reali resta da fare** (vedi `docs/archive/pre-personal-data-security.plan.md`): finché non è eseguita e finché non si decide su PostgreSQL Public access in Nhost, non usare dati reali di terzi. L'endpoint GraphQL di Nhost è `https://<subdomain>.graphql.<region>.nhost.run/v1` (senza suffisso `/graphql`).
- **Accesso ai dati**: le richieste personali usano il JWT Nhost dell'utente e i filtri `X-Hasura-User-Id`. Il server usa `NHOST_GRAPHQL_ADMIN_SECRET` solo lato server per flussi privilegiati (coach/team, job, MCP) e per leggere o scrivere credenziali provider cifrate con filtro esplicito sull'utente. Nessun accesso PostgreSQL diretto all'avvio o nelle API.
- **Cifratura**: in produzione è richiesta una chiave `TOKEN_ENCRYPTION_KEY` di 32 byte (64 caratteri esadecimali o Base64, oppure segreto casuale di almeno 32 caratteri derivato con SHA-256); cifra sessione e token dei provider.
- **Sessione**: dopo il login Google il server scambia il codice PKCE con Nhost, verifica l'utente e salva la sessione in un cookie `hah_session` cifrato AES-256-GCM, HttpOnly, SameSite=Lax, con scadenza assoluta di 30 giorni dal login verificata lato server (`iat`/`exp` nel payload; i cookie emessi prima di questa modifica richiedono un nuovo login). Il logout cancella il cookie; la revoca del refresh token Nhost non è ancora implementata (nessun endpoint di sign-out documentato nel repo).
- **Integrazioni personali**: ogni utente collega le proprie (Intervals.icu con API key cifrata sul server; Garmin Connect con la chiave personale creata in Garmin Connect → API personale, cifrata sul server; server MCP remoti con token cifrato; Open Food Facts e Open-Meteo senza chiave). Le API key non tornano mai al browser.
- **Coach AI**: locale (regole, zero chiavi) o BYOK (OpenAI, Anthropic, Google Gemini, Groq, OpenRouter, Mistral — solo endpoint ufficiali HTTPS). Con OpenRouter e Anthropic Claude puoi accedere con **OAuth** invece della API key (token cifrato sul server come per i server MCP, refresh automatico per Claude, disconnessione con «Rimuovi» in Coach → I tuoi coach AI); gli altri provider usano la API key. Senza chiave o se il provider o la rete falliscono la chat mostra un errore in italiano e non simula risposte; il coach locale resta sempre usabile senza chiave.
- **Automazioni**: sync notturno in-process (03–05), recap settimanale domenica sera, recap mensile del mese precedente il primo del mese (recupero il giorno 2 fino alle 12:00), promemoria serale del diario dalle 20:00 nel fuso dell’atleta se oggi non ci sono pasti e avvisi per workout duri di domani/readiness bassa. Recap, promemoria e avvisi si inviano solo con opt-in esplicito, revocabile in Integrazioni; il consenso è disattivato di default. Nel preview l’outbox è simulata e non chiama Resend; gli invii reali richiedono `APP_URL` configurata su un’origine HTTPS non-preview e `RESEND_API_KEY` (mai l’header Host della richiesta). Lo stato dell’ultimo recap settimanale, mensile e del promemoria diario è visibile in Integrazioni. `POST /api/cron` è autenticato dall’header `x-cron-key` con il valore di `CRON_SECRET`; le richieste GET e le chiavi in URL sono rifiutate. Su `main` il workflow `keepalive.yml` chiama `GET /api/health` ogni 5 minuti (nessun secret né variabile da aggiungere) per tenere sveglio Render Free.
- **Sorgenti MCP in sync**: ogni utente può collegare server MCP remoti (per esempio il gateway MissingMCP per Garmin) indicando URL https e lo strumento da usare. Due modi di accesso: **OAuth 2.1** con discovery automatica (RFC 9728/8414), registrazione dinamica del client (RFC 7591) e PKCE S256 — la pagina di accesso si apre sul server, il token resta cifrato lato server e si rinnova da solo con il refresh token; oppure **token/API key** per i server senza login interattivo. Il server fa `initialize`, `tools/list` e `tools/call`, normalizza i giorni restituiti (sonno, qualità, HRV, FC a riposo, readiness, peso, passi, stress) e li unisce al wellness: un campo già fornito da Intervals.icu non viene sovrascritto, uno mancante sì (`fieldsSource` per campo). Un valore fuori scala o in unità ambigue resta mancante, mai stimato. Le esecuzioni finiscono nella stessa cronologia di `sync_runs` con provider, intervallo, conteggi ed errori; il sync notturno copre anche le sorgenti MCP e il retry riparte dal provider giusto.
- **Sync Intervals.icu**: ogni esecuzione è registrata in `sync_runs` con inizio, fine, stato (`ok`/`partial`/`error`), tipo (`manual`/`scheduled`), intervallo di date, conteggi delle novità per risorsa (wellness, attività, eventi) ed errori per singola risorsa. Il sync è incrementale: riparte da `last_sync_at` meno 21 giorni di margine, così non riscarica tutta la storia; il merge è idempotente per identificativo, quindi ripetere un sync non crea duplicati. Un'esecuzione fallita o parziale si può ritentare dalla stessa cronologia e riusa l'intervallo originale. Le credenziali del provider restano solo lato server, cifrate.
- **Sync Garmin Connect (Personal API)**: in Integrazioni si incolla la chiave personale creata in Garmin Connect → API personale (gratuita, sola lettura, scade dopo 30–365 giorni); resta cifrata sul server e il browser non la riceve mai. Il server la scambia con un token breve (24 ore, nessun refresh token) e importa attività e recupero (sonno, HRV, FC a riposo, Body Battery, stress, respirazione, SpO2, peso, passi): backfill iniziale una tantum dell’ultimo anno, poi sync incrementale da `last_sync_at` meno 21 giorni, merge idempotente per data e per `garmin-<activityId>`, priorità di fonte `intervals` > `garmin` > `mcp` (Intervals resta primaria, Garmin aggiorna i propri campi e riempie i vuoti), errori per risorsa in italiano, rinnovo del token una volta su 401, sync automatico/notturno e ritentativi dalla cronologia; scollegare non cancella i dati già importati.
- **MCP**: `POST /mcp` (Streamable HTTP, JSON-RPC) read-only per il coach AI esterno: strumenti `get_today`, `get_week`, `get_activities`, `get_nutrition`, `get_plan`, `get_week_plan`, `get_analysis`, `get_strength`. Token per utente mostrato mascherato in Integrazioni, ruotabile (la rotazione invalida subito i token precedenti; i vecchi token senza versione non sono più validi); header `Authorization: Bearer <token>` o `X-API-Key`. Le chiamate `tools/call` sono registrate nell’audit log.
- **Logica pura e testata** (`server/`): `analysis.mjs` (stream, best effort, CP/W′, decoupling, VO2max, Riegel), `planning.mjs` (builder, carico, push, piano/fatto, gear, regole del coach), `fueling.mjs` (pasti, fueling, gara, aderenza, focus), `strength.mjs` (serie, volume, progressione). Test in `tests/` con `node:test`; CI in `.github/workflows/checks.yml`.

## Variabili (tutte free)

| Nome | Serve per |
|---|---|
| `NHOST_SUBDOMAIN` / `NHOST_REGION` | URL Nhost Auth e GraphQL; nessun default per il subdomain (fail-closed), regione default `eu-central-1`. In produzione sono obbligatori subdomain (o URL espliciti), admin secret e chiave di cifratura: senza, il server rifiuta l’avvio |
| `NHOST_AUTH_URL` | Endpoint Auth completo, opzionale se si usano subdomain e regione |
| `NHOST_GRAPHQL_URL` | Endpoint GraphQL completo, opzionale se si usano subdomain e regione |
| `NHOST_GRAPHQL_ADMIN_SECRET` | Segreto server-only Nhost, necessario per operazioni coach/team, processi di sistema e gestione server-side delle credenziali provider cifrate; mai esposto al browser |
| `TOKEN_ENCRYPTION_KEY` | Obbligatoria in produzione: chiave AES-256-GCM di 32 byte, in hex (64 caratteri) o Base64, oppure segreto casuale ≥32 caratteri derivato con SHA-256; mantiene la cifratura di sessione e token |
| `MCP_TOKEN_SECRET` (opzionale) | Firma i token MCP e sigilla lo state OAuth; se assente usa `TOKEN_ENCRYPTION_KEY`. Se impostato deve avere almeno 32 caratteri casuali (in produzione un valore più corto blocca l’avvio). Va mantenuto stabile: cambiarlo invalida i token MCP e i login OAuth in corso |
| `RESEND_API_KEY` (opzionale) | Recap, promemoria diario, avvisi di allenamento ed email di prova via Resend, per gli utenti che hanno attivato i relativi opt-in |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` (opzionali) | Notifiche push del browser: chiave pubblica 65 byte P-256 e privata 32 byte in base64url, subject `mailto:` o `https://`. Stanno solo nelle env del server (mai nel browser, nel sorgente o nel repo); senza chiavi il push resta spento e le email funzionano come prima |
| `CRON_SECRET` (opzionale, necessario per cron esterni) | Segreto casuale di almeno 32 byte, ricevuto solo nell’header `x-cron-key` per `POST /api/cron`; mai nella URL |
| `RECAP_FROM` (opzionale) | Mittente del recap (default `onboarding@resend.dev`) |
| `SENTRY_DSN` (opzionale) | Errori client inviati a Sentry via `/api/client-error` |
| `APP_URL` | URL pubblico HTTPS per link, callback OAuth MCP e invii email reali. In produzione, se manca o non è HTTPS/non-preview, il server parte con un warning esplicito ma email reali e callback OAuth restano disattivati/simulati |

## API

Tutte sotto `/api`; sessione richiesta tranne `/api/health`, `/api/config` e `/api/auth/*`.

- `GET /api/health`, `GET /api/config`
- `POST /api/auth/callback`, `POST /api/auth/logout`
- `GET /api/me`, `PATCH /api/profile`
- `GET|PUT /api/state` (PUT validato: tipi/cap controllati, campi server-owned `intervals`/`trainingAlerts` non sovrascrivibili dal client, risposta con lo stato salvato; mutazioni serializzate per utente sulla stessa istanza; CAS P1-03: GET dichiara `stateVersion`, il PUT con `stateVersion` vecchia risponde 409 `state_conflict` invece di sovrascrivere — attivo su DB dopo migrazione+metadata Nhost, fallback legacy dichiarato finché non applicati), `PUT /api/training-alerts/preferences` (consensi email per recap settimanale e mensile, workout duri, readiness e promemoria diario, più `push` per il canale push), `POST /api/training-alerts/test-email` (email di prova all’indirizzo dell’account; non modifica consensi né stato dei recap, rate limit 5 ogni 10 minuti, nel preview simulata, errore italiano se Resend non è configurato o fallisce)
- `GET /api/push/status` (configurato, chiave pubblica VAPID, dispositivi iscritti, ultimo invio push), `POST /api/push/subscribe` (iscrizione del browser per utente/dispositivo), `POST /api/push/unsubscribe` (rimuove il dispositivo)
- `GET /api/connections`, `POST /api/connections/intervals`, `POST /api/connections/intervals/sync` (incrementale; `{full:true}` per l'intero intervallo), `POST /api/connections/garmin` (chiave personale: valida con Garmin, sincronizza e salva cifrata), `POST /api/connections/garmin/sync` (incrementale; `{full:true}` per il backfill dell’ultimo anno), `GET /api/connections/sync-runs`, `POST /api/connections/sync-runs/retry` (entrambi con alias `…/intervals/sync-runs`), `DELETE /api/connections/:provider`
- `GET /api/connections/mcp`, `POST /api/connections/mcp/tools` (scopre gli strumenti senza salvare: `{url, token}` per una sorgente nuova o `{provider}` per una collegata, con il token salvato sul server), `PATCH /api/connections/mcp/:provider/tool` (sceglie lo strumento del sync senza ricollegare), `POST /api/connections/mcp` (collega URL e token, poi sincronizza), `POST /api/connections/mcp/sync`, `POST /api/connections/mcp/oauth/start` (restituisce l’URL di consenso), `GET /api/connections/mcp/oauth/callback`
- `GET|POST /api/workouts` (`preview: true` per stimare il carico senza salvare in libreria), `DELETE /api/workouts/:id`
- `POST /api/plan/push` (anteprima senza `approved`, scrittura con `approved: true`), `POST /api/plan/event`, `DELETE /api/plan/event/:id`
- `GET /api/plan/week`, `GET /api/plan/month`, `POST /api/plan/propose`
- `POST /api/analyze`, `GET /api/analysis`
- `GET|POST /api/gear`, `DELETE /api/gear/:id`
- `GET|POST /api/strength`, `DELETE /api/strength/:id`
- `GET /api/nutrition/plan`, `POST /api/nutrition/race`, `GET /api/nutrition/adherence`
- `GET|POST /api/focus`
- `GET|POST /api/races`, `DELETE /api/races/:id`, `PUT /api/availability`
- `GET /api/foods/search?q=&barcode=`, `GET /api/foods/library`, `GET /api/weather?lat=&lon=`
- `GET|POST /api/recipes`, `PATCH|DELETE /api/recipes/:id`, `POST /api/recipes/:id/add` (porzioni nel diario), `GET|POST /api/saved-meals`, `DELETE /api/saved-meals/:id`, `POST /api/saved-meals/:id/add`
- `GET|POST /api/ai/providers`, `DELETE /api/ai/providers/:id`
- `POST /api/ai/oauth/start`, `GET /api/ai/oauth/callback`, `POST /api/ai/oauth/finish` (OAuth dei provider AI: OpenRouter e Anthropic Claude; il callback senza sessione torna all’app con `?ai=error&reason=auth`)
- `GET|POST /api/chat/threads`, `GET|POST /api/chat/threads/:id/messages`
- `GET /api/coach/links`, `POST /api/coach/invite`, `POST /api/coach/accept`, `GET /api/coach/roster`, `POST /api/coach/consent/:linkId`, `POST /api/coach/revoke/:linkId`, `GET /api/coach/athlete/:id`
- `GET|POST /api/teams`, `POST /api/teams/join`
- `GET /api/export`, `DELETE /api/account` (cancellazione account/dati con conferma forte: corpo JSON `{"confirmation":"ELIMINA IL MIO ACCOUNT"}`; vedi Limiti noti per il residuo sull’identità Auth)
- `POST /api/mcp-token/rotate` (ruota il token MCP personale, invalidando i precedenti)
- `POST /api/cron` (header `x-cron-key`; `?weekly=1` per il recap settimanale, `?monthly=1` per il recap mensile; il controllo del promemoria diario gira a ogni chiamata e dal cron in-process ogni ora, nel fuso di ogni atleta; GET e segreti in URL rifiutati)
- `POST /mcp` (token MCP)

## Sicurezza

- Token delle integrazioni cifrati AES-256-GCM sul server; mai in chiaro in DB o nel browser.
- Il browser non riceve mai le API key dei provider: le chiamate passano dal server. Fa eccezione il token MCP personale, mostrato mascherato solo al proprietario in Integrazioni e ruotabile.
- Notifiche push: le chiavi VAPID restano nelle env del server; la pubblica arriva al browser a runtime solo per `pushManager.subscribe`, la privata non esce mai dal server. Le iscrizioni dei dispositivi sono salvate lato server nello stato dell’utente (max 8, endpoint solo https pubblico) e gli invii usano cifratura aes128gcm; gli endpoint scaduti (404/410) vengono rimossi.
- Cookie di sessione cifrato, HttpOnly, SameSite=Lax, Secure in produzione, scadenza assoluta 30 giorni verificata lato server.
- Fetch verso provider/MCP/OAuth senza redirect (`redirect: 'error'`), URL MCP e metadati OAuth validati come https pubblici (niente IP/localhost/reti interne), risposte dei provider con cap di 5 MB.
- Rate limiting in memoria (istanza singola) su callback auth, codici invito, sync, chat AI, `/api/client-error` e `/mcp`, con 429 in italiano.
- Configurazione fail-closed: nessun default verso un progetto Nhost di produzione; in produzione config Nhost o chiave di cifratura mancanti rifiutano l’avvio.

## Limiti noti

- **Cancellazione account/dati implementata in locale (P0-01), prova reale da fare**: `DELETE /api/account` con conferma forte cancella via GraphQL admin tutte le tabelle applicative dell’utente (incluse squadre di cui è proprietario e audit log) e chiude la sessione corrente; UI in Integrazioni → I tuoi dati. Residuo preciso: nel repository non è documentato un endpoint Nhost Auth per eliminare l’identità Google/Nhost né per revocare le altre sessioni, quindi un nuovo accesso ricrea un profilo vuoto. Prima di invitare terzi serve la prova su account usa-e-getta reale con Filippo e la decisione su come chiudere il residuo Auth.
- **Isolamento cross-account non ancora provato con due account reali** e decisione su PostgreSQL Public access in Nhost ancora aperta (vedi piano di sicurezza in `docs/archive/`).
- OAuth reale Garmin/WHOOP via MCP non ancora provato end-to-end con credenziali vere (WHOOP: posti esauriti all'ultimo tentativo, riprovare). Test HTTP demo-mode in `tests/http-demo.test.mjs` e smoke estesi dei percorsi critici in `tests/http-demo-extended.test.mjs` (route di lettura, MCP con token e rotazione, errori body, checkin, logout; `/api/weather` esclusa perché chiama Open-Meteo); nessuna suite E2E browser.
- **Push del browser (opzionale, dipende da Filippo)**: le notifiche push riusano gli avvisi esistenti (recap settimanale e mensile, promemoria diario, sedute dure di domani, readiness bassa) con gli stessi opt-in e un interruttore in Integrazioni. Servono `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` nelle env Render (valori mai in chat/repo): senza chiavi il pulsante resta disabilitato con un avviso e le email funzionano come prima. Su iPhone le push arrivano solo dall’app installata (iOS 16.4+, Safari → Condividi → Aggiungi alla schermata Home); su Render il browser in-app non riceve push.
- Supply chain: workflow CI con action pinnate a SHA **preparato** in `docs/workflow-checks-pinned.md`, da applicare via web UI GitHub (l'integrazione non può modificare i workflow); immagine Docker ancora su tag `node:22-slim`, digest da risolvere dal registry e pinnare (procedura nello stesso documento, nessun digest inventato).
- Le tabelle con dati personali applicano filtri per utente in Hasura; il ruolo `user` non può leggere i campi delle credenziali provider cifrate. Il server li legge e aggiorna con il segreto admin e filtro esplicito sull'utente; le letture coach cross-account avvengono solo dopo il controllo del link attivo e degli scope di consenso (`activities`, `wellness`, `nutrition`, `notes`, `chat`, `plans`). Il segreto admin non arriva al browser.

## Moduli (barra in basso)

Barra in basso fissa con cinque voci sempre visibili (icona a linea, etichetta, stato attivo, area ≥ 44 px, nessuna voce fuori schermo): Oggi, Allenamento, Nutrizione, Corpo e Profilo. Coach, Integrazioni, Squadra e Aspetto si aprono da Profilo, che fa da hub con un ritorno all’elenco.

1. **Oggi** — readiness, sonno/HRV/FC, meteo, eventi di oggi, carico 7 giorni, bilancio kcal/macro, forma/peso.
2. **Allenamento** — schede: *Settimana* (carico per sport, prossimi workout, piano contro fatto, regole del coach, nuovo evento), *Builder* (passi, ripetute, target, stima carico, libreria, anteprima e push), *Analisi* (curva potenza, CP/W′, VO2max, previsioni, dettaglio per attività), *Forza* (registro serie, volume, progressione, e1RM), *Gare e gear* (gare A/B/C, disponibilità settimanale, componenti e tagliandi).
3. **Nutrizione** — schede: *Piano e gara* (piano pasti ricalcolato, fueling attorno alla seduta, consigli, strategia gara, aderenza, filtri dieta, focus plan), *Diario* (target, ricerca Open Food Facts/barcode con fallback alla libreria interna, pasti, acqua, TDEE adattivo, check-in) e *Ricette e pasti* (ricette con ingredienti e porzioni, macro per porzione, pasti salvati dal diario, aggiunta di una porzione direttamente al diario preservando la fonte del cibo).
4. **Corpo** — peso, misure (vita, torace), recupero (baseline HRV, sonno, trend EMA).
5. **Profilo** — hub con quattro sezioni: **Coach** (modalità solo/AI/umano/squadra, inviti e consensi, roster, provider AI, chat), **Integrazioni** (Intervals.icu, Garmin Connect con chiave personale, server MCP con sync e cronologia, fonti gratuite, MCP per il coach, stato connessioni), **Squadra** (crea squadra, entra con codice, membri e ruoli) e **Aspetto** (tema Automatico/Chiaro/Scuro e densità Comoda/Compatta, salvati sul dispositivo).

## Sviluppo

`npm run lint` è il lint leggero senza dipendenze. `npm test` esegue i test dei moduli e i test HTTP demo-mode (`node:test`, nessuna dipendenza, nessuna rete esterna): 328/328 al 2026-12-22. `npm run coverage` usa la coverage integrata di Node (`--experimental-test-coverage`, nessuna dipendenza): al 2026-12-22 **80,76% righe / 74,46% branch / 80,75% funzioni** su tutti i file; `server.mjs` risulta sottostimato (35,19% righe) perché gli smoke demo lo eseguono in un processo figlio non strumentato. `npm run check` verifica la sintassi di `server.mjs` e di tutti i `server/*.mjs` (glob, nessun elenco manuale). Dipendenze riproducibili da lockfile: `npm ci` in root e in `web/` (usato anche da CI e Dockerfile); la web app si costruisce con `npm run build` dentro `web/` (TypeScript + Vite). La CI esegue check/test server, audit dipendenze web (blocca su high/critical), build web e build dell'immagine Docker di produzione.

## Documenti

- [AGENTS.md](AGENTS.md) — guida rapida per agenti e sviluppatori
- [docs/HANDOFF.md](docs/HANDOFF.md) — passaggio di consegne: stato, roadmap, come portare avanti
- [docs/archive/](docs/archive/README.md) — documenti storici archiviati (gap mercato, piani FreeMilk/sicurezza)
- [docs/MCP-FREE-OPZIONI.md](docs/MCP-FREE-OPZIONI.md) — opzioni MCP/integrazioni gratuite
- [docs/ROADMAP.md](docs/ROADMAP.md) — piano a wave e registro esecuzione
- [docs/workflow-checks-pinned.md](docs/workflow-checks-pinned.md) — workflow CI pinnato a SHA da applicare via web UI + procedura digest Docker
