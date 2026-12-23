# Passaggio di consegne — Health Athlete AI Hub

Documento per chi riprende il progetto da un computer (o da un altro agente). Descrive com’è pensata l’app, cosa è già fatto, cosa resta, come si verifica e quali vincoli non rompere.

- Repository: `quadrellif90-collab/health-athlete-ai-hub`
- Branch di lavoro: `health-athlete-ai-hub`
- Deploy: **online su Render Free** dal 2026-12-22: https://health-athlete-ai-hub.onrender.com (Docker, Francoforte, branch `health-athlete-ai-hub`, auto-deploy a ogni push, spin-down dopo 15 min di inattività). FreeMilk abbandonato (preview de-pubblicato). Nhost resta backend Auth+GraphQL. Vedi §5 Deploy.
- Stack: Node 22 senza dipendenze + SPA React/Vite/TypeScript + Nhost (GraphQL/Auth) + Docker multi-stage. Tutto free, nessun abbonamento.
- Lingua dell’interfaccia: italiano. Roadmap: **76 di 76 fatte** (ultime tre in §4).
- Versione codice: **1.2.0** su `main`-parallelo `health-athlete-ai-hub`, deployata e verificata dall'esterno su Render (`/api/health` = 1.2.0, `/api/config` backend e auth pronti, `/api/health` mostra cron configurato con `cronSecretChars` 32). CI GitHub verde sul commit `1ae9d26` (job `server`, `web`, `docker`). Tutto il fattibile senza account reali è fatto; restano gli step in §8.

---

## 1. Cos’è e come è pensata

Plancia multiutente per atleta, coach umano, squadra e coach AI. Il principio è: **i dati personali restano dell’atleta**; il server non è un deposito di segreti in chiaro e il browser non vede mai chiavi o token dei provider.

Moduli dell’app (barra in basso):

Barra in basso fissa con cinque voci sempre visibili (icona a linea, etichetta, stato attivo, area ≥ 44 px, nessuna voce fuori schermo): Oggi, Allenamento, Nutrizione, Corpo e Profilo. Coach, Integrazioni e Squadra si aprono da Profilo, che fa da hub con ritorno.

1. **Oggi** — readiness, sonno/HRV/FC a riposo, meteo (Open-Meteo), eventi di oggi, carico ultimi 7 giorni, bilancio kcal/macro, forma e peso.
2. **Allenamento** — *Settimana* (piano contro fatto, carico per sport, prossimi workout, filtri sessioni, regole del coach, nuova proposta, nuovo evento), *Revisione* (pagina propria della settimana con grafici a 4 settimane, confronto, note, etichette, salto all’analisi), *Archivio* (ultime 12 settimane più altre a pagine, filtri tag/note/date/ricerca, confronto tra due periodi, esportazioni CSV), *Builder* (passi, ripetute, target %FTP/%LTHR/passo/RPE, stima carico senza salvare, libreria, duplicati, anteprima push e approvazione), *Analisi* (curva potenza, CP/W′, VO2max, previsioni Riegel, confronto a intervalli, timeline interattiva degli stream, ripetizioni, confronto con esecuzioni precedenti, best effort, record personali, note, grafici mensili/settimanali, esportazioni CSV), *Forza* (registro serie, volume, progressione, e1RM), *Gare e gear* (gare A/B/C, disponibilità settimanale, componenti e tagliandi).
3. **Nutrizione** — *Piano e gara* (piano pasti ricalcolato, fueling attorno alla seduta, strategia gara, aderenza, filtri dieta, focus), *Diario* (target, ricerca Open Food Facts/barcode con fallback alla libreria interna, pasti, acqua, TDEE adattivo, check-in kcal), *Ricette e pasti* (ricette con ingredienti e porzioni, macro per porzione, pasti salvati dal diario, aggiunta al diario lato server).
4. **Corpo** — peso e misure, **profilo atleta** (sesso, anno di nascita, altezza, peso, FTP, FC max, LTHR, passo soglia), recupero con check-in giornaliero (fatica, indolenza, stress, umore), trend 7/28/42 giorni con fonte per cella, HRV baseline 28 giorni, sonno 7 giorni, trend peso EMA.
5. **Profilo** — hub con tre sezioni, ciascuna con un ritorno all’hub («Torna a Profilo»): **Coach** (modalità solo, Coach AI, coach umano, squadra; inviti e consensi per scope, roster, provider AI BYOK o OAuth — OpenRouter, Anthropic Claude —, chat con thread e messaggi), **Integrazioni** (Intervals.icu con API key cifrata, sync incrementale, cronologia e retry; server MCP — Garmin/WHOOP/Auto di MissingMCP o altri, con OAuth 2.1 o token; fonti gratuite; MCP per il coach AI esterno — endpoint `/mcp` read-only; avvisi email opt-in; stato connessioni; esportazione dati JSON e cancellazione account con conferma forte nella zona pericolo in «I tuoi dati») e **Squadra** (crea squadra, entra con codice, membri e ruoli).

### Scelte di prodotto già prese

- **Nessuna stima spacciata per misura**: i valori misurati dagli stream Intervals restano misurati; le stime (readiness, VO2max, TDEE, carico) sono marcate come tali. Valori mancanti = “non disponibile”, mai inventati.
- **Il carico è la metrica di compliance**: lo stato delle sedute è stimato da durata e carico; la compliance confronta carico svolto e pianificato.
- **Un solo posto per i segreti**: API key Intervals, token MCP, chiavi AI e token OAuth sono cifrati AES-256-GCM sul server; il browser riceve solo stato pubblico.
- **Nhost è l’identità**: Google OAuth via Nhost Auth con PKCE; sessione dell’app in cookie cifrato `hah_session` (HttpOnly, SameSite=Lax, Secure in produzione, scadenza assoluta 30 giorni dal login verificata lato server con `iat`/`exp`; cookie precedenti senza `exp` richiedono un nuovo login). Dopo il login il server scambia il codice PKCE con Nhost, verifica l’utente e apre la sessione. Il logout cancella il cookie; la revoca del refresh token Nhost non è implementata (nessun endpoint di sign-out documentato nel repo: non indovinarlo, va verificato sul progetto reale).
- **Hasura owner-only**: ogni tabella personale ha filtri per `user_id`/JWT; il ruolo `user` non legge le colonne dei segreti cifrati. Il server usa `NHOST_GRAPHQL_ADMIN_SECRET` solo per coach/team, job, MCP e per leggere/scrivere le credenziali con filtro esplicito sull’utente. Il segreto admin non arriva al browser.
- **Tutto free**: Open Food Facts, Open-Meteo, Intervals.icu (API key dell’utente), coach locale senza chiavi, BYOK per i provider AI (solo endpoint ufficiali HTTPS), Nhost free, Resend opzionale.

---

## 2. Architettura e mappa del codice

```
server.mjs                      HTTP, sessione, route /api, /mcp, cron, static
server/
  store.mjs                     persistenza (memoria per demo, GraphQL Nhost), stato utente
  nhost-graphql.mjs             client GraphQL, contesto utente/admin
  security.mjs                  cifratura AES-256-GCM token
  http-security.mjs             stessa origine, Content-Type JSON, origin
  cron-security.mjs             header x-cron-key
  providers.mjs                 Intervals.icu (sync, merge, push, delete), cibo, meteo
  mcp-sources.mjs               client MCP Streamable HTTP, normalizzazione wellness
  mcp-oauth.mjs                 OAuth 2.1: discovery, registrazione, PKCE, refresh
  ai-oauth.mjs                  OAuth provider AI: OpenRouter (PKCE) e Claude (codice + refresh)
  analysis.mjs                  stream, best effort, CP/W′, VO2max, confronti
  analysis-notes.mjs            note personali per attività
  planning.mjs                  builder, carico, push, piano/fatto, gear, regole
  fueling.mjs                   piano pasti, fueling, gara, aderenza, focus
  strength.mjs                  serie, volume, progressione, e1RM
  recipes.mjs                   ricette e pasti salvati
  recovery.mjs                  check-in e trend recupero
  training-alerts.mjs           preferenze e candidati avvisi email
  provider-http.mjs             lettura risposte provider con cap 5 MB
  user-lock.mjs                 lock per-utente rientrante (serializza mutazioni stato)
  state-schema.mjs              validazione PUT /api/state (tipi, cap, campi server-owned)
  state-cas.mjs                 CAS stato: versione, fallback pre-migrazione, conflitto 409 (P1-03)
  nutrition-targets.mjs         BMR per sesso, peso recente, TDEE adattivo
  rate-limit.mjs                rate limiting in memoria + sanitizzazione log
  session.mjs                   scadenza assoluta sessione (iat/exp, 30 giorni)
  mcp-token.mjs                 token MCP versionato/ruotabile, firma HMAC
  runtime-config.mjs            configurazione fail-closed (niente default Nhost)
  week-archive.mjs              archivio settimane a pagine
  observability.mjs             log JSON sanitizzati, request-id, health componenti
  week-notes.mjs / week-tags.mjs note ed etichette settimanali
  week-insights.mjs             carico per sport, obiettivo sessioni, recupero del periodo
  account-deletion.mjs          conferma forte e perimetro tabelle cancellazione account (P0-01)
  http-helpers.mjs              helper HTTP puri: header sicurezza/CSP, JSON, rate limit, cookie, token auth
  version.mjs                   fonte unica APP_VERSION 1.2.0 (health, MCP, Sentry)
web/src/
  App.tsx                       shell, viste Oggi/Allenamento/Nutrizione/Corpo/Coach/Integrazioni/Squadra
  views-extra.tsx               Settimana, Revisione, Archivio, Builder, Analisi, Forza, Gare/gear, Piano nutrizione, Meteo
  views-format.mjs              formattazione pura estratta da views-extra (numeri, date, etichette, CSV)
  recipes.tsx                   Ricette e pasti
  recovery.tsx                  Check-in recupero
  styles.css                    design system (chalk/paper/ink/moss + segnali calmi, tipografia di sistema, card piatte raggio 12–20 px)
  api.ts                        fetch, config, login demo, PKCE Google, callback Nhost
  *.mjs                         logica pura testata (settimane, date, report CSV, ecc.)
web/public/                     manifest PWA, service worker, icona SVG
nhost/migrations/default/       5 migrazioni: schema app (22 tabelle), note analisi, note settimana, etichette settimana (25 tabelle totali), versione CAS `user_state.version` (additiva, da applicare su Nhost reale con i metadata)
nhost/metadata/                 permessi Hasura owner-only
tests/                          node:test su moduli puri + HTTP demo-mode (http-demo.test.mjs); nessun E2E browser
.github/workflows/checks.yml    CI: check + test server, audit+build web, build Docker
Dockerfile                      verify (check+test) → web build → runtime
```

### Flusso dati

1. **Login**: il browser apre Google via Nhost PKCE → `/auth/callback` → `POST /api/auth/callback` → cookie di sessione cifrato.
2. **Stato**: `/api/state` restituisce l’intero stato personale dell’utente (profilo atleta, diario, piano, note, tag, analisi, misurazioni, ecc.) salvato in `user_state`. Le modifiche passano da `PUT /api/state` (il server non fa merge parziale: il client invia lo stato completo; in caso di errore il client ripristina lo stato precedente). Da v0.6.0 il PUT è validato (`server/state-schema.mjs`: rifiuta array/tipi corrotti, cap generosi sugli array, campi server-owned `intervals`/`trainingAlerts`/`preferences.mcpTokenVersion` preservati dal server, risposta con lo stato effettivamente salvato) e tutte le mutazioni autenticate, i sync e i job cron sono serializzati per utente da un lock in-process rientrante (`server/user-lock.mjs`, helper `mutateState`). **CAS (P1-03, codice locale)**: `user_state.version` monotona (migrazione additiva `1767571200000_user_state_version` + metadata `version` in select/insert/update) con scritture condizionate in `store.saveState` (atteso esplicito da `mutateState`/PUT client o versione registrata alla lettura nella richiesta; senza atteso bump `_inc`; riga assente = versione 0, insert a 1) e conflitto 409 `state_conflict` in italiano senza scrivere nulla; il client rimanda `stateVersion` nel PUT e su 409 ricarica lo stato aggiornato. **Fallback compatibile**: finché migrazione e metadata non sono applicati su Nhost reale, le query con `version` falliscono «field not found», lo store ripiega sul percorso legacy, lo dichiara nei log (`state-cas-non-attivo`) e lo ricorda fino al riavvio; dopo l'applicazione basta riavviare/redeployare. Scritture dirette su `user_state` fuori dall'app restano fuori dal CAS se non fanno avanzare `version`.
3. **Intervals.icu**: `POST /api/connections/intervals` cifra l’API key, esegue il sync completo, salva la connessione. I sync successivi sono incrementali (partono da `lastSyncAt − 21 giorni`), idempotenti per ID e registrati in `sync_runs` con stato, intervallo, conteggi post-normalizzazione (con `skipped`) ed errori per risorsa. Da P1-04 il merge riconcilia le cancellazioni in finestra solo da payload autoritativi (risorsa ok, zero scartate, non stale) con freno anti-svuotamento e tombstone anti-resurrezione; priorità wellness dichiarata Intervals > MCP. Da v0.6.0 `lastSyncAt` avanza solo con sync completo (un parziale non crea buchi nella finestra successiva) e una risposta provider 200 con forma non-array è un errore della risorsa, non «ok, 0 importati». `POST /api/connections/sync-runs/retry` ritenta l’intervallo originale.
4. **Server MCP**: in Integrazioni si aggiunge nome, URL https e token, oppure si usa **Accedi con OAuth**. OAuth fa discovery RFC 9728/8414, registrazione dinamica RFC 7591, PKCE S256; lo state è sigillato AES-GCM, legato all’utente e scade in 15 minuti. Il token (access + refresh + client) resta cifrato nella connessione; il sync rinnova il token e riprova una volta su 401. I giorni wellness vengono normalizzati e uniti senza sovrascrivere i campi già forniti da Intervals.icu (`fieldsSource` per campo). Le esecuzioni finiscono nella stessa cronologia e nello stesso retry. Dopo il collegamento (anche OAuth) si può cambiare lo strumento del sync senza ricollegare: `POST /api/connections/mcp/tools` con `{provider}` scopre gli strumenti con il token salvato sul server (OAuth rinnovato una volta su 401 se il server lo rifiuta) e `PATCH /api/connections/mcp/:provider/tool` valida e salva lo strumento conservando URL, conteggio e OAuth. Senza scelta lo strumento predefinito è il primo di benessere dedicato (sonno/HRV/FC/readiness), poi il ripiego; errori di rete, timeout e accesso richiesto sono in italiano (dettaglio tecnico solo nei log).
5. **Cron**: sync notturno 03–05, recap settimanale domenica sera, avvisi per sedute dure di domani e readiness bassa. Tutto rispetta l’opt-in esplicito; l’outbox simula e non chiama Resend finché `APP_URL` configurata non è HTTPS non-preview (mai derivata dall’header Host). `POST /api/cron` richiede solo header `x-cron-key` (trim difensivo anti copia-incolla, minimo 32 caratteri, confronto timing-safe; diagnostica 1.1.1: `/api/health` espone `components.cron`/`cronSecretChars` e il rifiuto logga `cron-rifiutato` con sole lunghezze attesa/fornita, mai valori/hash); GET e segreti in URL sono rifiutati. Le scritture di stato in contesto admin passano `user_id` esplicito (i preset Hasura del ruolo `user` non si applicano all’admin).
6. **MCP in uscita (per il coach AI esterno)**: `POST /mcp` Streamable HTTP, JSON-RPC, read-only, token per utente versionato (`state.preferences.mcpTokenVersion`, default 1) con header `Authorization: Bearer` o `X-API-Key`; in Integrazioni è mascherato e ruotabile (`POST /api/mcp-token/rotate` invalida subito i precedenti; i vecchi token senza versione non valgono più). 8 strumenti (`get_today`, `get_week`, `get_activities`, `get_nutrition`, `get_plan`, `get_week_plan`, `get_analysis`, `get_strength`); ogni `tools/call` è registrato nell’audit log (best-effort).
7. **Coach AI**: locale (regole, zero chiavi, nessuna rete) o provider BYOK con API key cifrata; la chat passa la cronologia del thread e su errore del provider o della rete mostra un errore in italiano senza risposte o messaggi finti. **OAuth dove il provider lo consente** (`server/ai-oauth.mjs`): OpenRouter con OAuth 2.0 PKCE ufficiale e callback `APP_URL/api/ai/oauth/callback` (chiave personale restituita dallo scambio, senza scadenza); Anthropic Claude con il flusso del client pubblico Claude Code (`https://claude.ai/oauth/authorize`, redirect registrato su `https://console.anthropic.com/oauth/code/callback`, codice `codice#state` incollato in Coach → I tuoi coach AI, token con refresh). Lo state è sigillato AES-GCM con chiave dedicata e legato all’utente; il token resta cifrato nel blob di `ai_providers.encrypted_api_key` (come i server MCP), si rinnova da solo prima della scadenza o dopo un 401 e si scollega con «Rimuovi» (cancella il provider). Lo scambio e il refresh di Claude usano `platform.claude.com/v1/oauth/token` con ripiego su `console.anthropic.com`; OpenAI, Google, Groq e Mistral restano con la API key. La lista provider espone solo `hasKey`/`oauth`, mai chiavi o token.

### MissingMCP (Garmin/WHOOP/Auto)

- Il connettore è un gateway esterno (`https://missingmcp.com/<connettore>/mcp`), non codice nel nostro server. Funziona con OAuth 2.1; l’app scopre i metadati, registra il client e sigilla lo state.
- **Non dipende da FreeMilk**: l’URL è un campo della sorgente; si può self-hostare `https://github.com/VelkyVenik/missingmcp` su un host sempre attivo e incollare `https://tuo-dominio/<connettore>/mcp` in Integrazioni senza toccare il codice (`GATEWAY_SECRET`, worker Python per utente e SQLite lato gateway).
- Limiti noti: Garmin via MissingMCP usa il login dell’app Garmin (non ufficiale, contro i ToS); WHOOP ha un tetto di membri sul gateway; Auto è in beta e chiede marchio/API key MyŠkoda/VIN.

---

## 3. Ultimo giro UI/UX e funzionalità (fatto)

Questo passaggio ha chiuso i seguenti problemi. Non reintrodurli:

### Layout, PWA, mobile

- Header e tab non stanno più nello stesso contenitore: `.shell-top` contiene solo l’header; l’altezza viene misurata con `ResizeObserver` e scritta in `--shell-top-h` (`App.tsx`, dipendenze `[me, loading, tab]`, così riparte all’avvio, al login e a ogni cambio vista). Le tab in alto sono state sostituite dalla barra in basso fissa `.bottom-nav` (commit `383411d`): cinque voci — Oggi, Allenamento, Nutrizione, Corpo, Profilo — con icona a linea, etichetta, stato attivo (`aria-selected`, colore e fondo `--moss`), area ≥ 44 px (52 px di altezza), griglia a 5 colonne uguali senza scorrimento né voci fuori schermo; niente più fade `::after`. Coach, Integrazioni e Squadra vivono dentro Profilo (`web/src/nav-bar.tsx`, voci in `web/src/nav.mjs`, test `tests/nav.test.mjs`): l’hub ha tre righe (`.profile-link`) e ogni sezione apre la vista esistente con il pulsante «Torna a Profilo»; su desktop `.bottom-nav` è `position: fixed` in fondo (contenuto centrato max 620 px, `.app` ha 80 px di padding in fondo e il toast sta a 80 px), su mobile sta in flusso nel guscio (vedi sotto). Su desktop `.week-page-head` si ferma sotto l’header con `top: var(--shell-top-h, 110px)` e le date restano visibili.
- Guscio fisso su iPhone (sotto 700 px, commit `52b560a`): `html`/`body` non scorrono (`body` fixed, overflow hidden, niente rimbalzo), `.app` è una colonna alta `--app-h` (impostata da `visualViewport` in `App.tsx`, così la tastiera aperta accorcia il guscio invece di coprire i campi), header in cima e barra in basso (`.bottom-nav`) in fondo stanno in flusso e restano fermi, solo `.main` scorre (`overflow-y: auto`, `overscroll-behavior: contain`). Login e boot scorrono dentro il proprio guscio; il banner installazione va tra header e `.main`. `.week-page-head` si ancora in cima a `.main` (`top: 0`) e `.card` ha `scroll-margin-top: 12px`. `web/src/shell-scroll.mjs` (`viewportAppHeight`, `scrollShellToTop`) sostituisce `window.scrollTo` in App e Ricette: il cambio tab/subtab riporta in cima `.main` (su desktop la pagina) e su visualViewport/resize/focusin il campo in uso viene portato in vista con `scrollIntoView({ block: 'nearest' })`. Verificato su Render a 430×932: pagina ferma, header 0–67, `.main` 67–860 scorrevole, tab 860–922 senza sovrapposizioni, nessun overflow orizzontale, `--app-h` a 500 px e banner simulato gestiti. Non verificato a 390 px in browser né con safe area/tastiera di un iPhone fisico.
- Aggiunti `padding-bottom` e `bottom` con `env(safe-area-inset-bottom)` per app e toast.
- Niente zoom iOS: tutti i campi form a 16px; overflow orizzontale dei form gestito (`min-width: 0`, `max-width: 100%`); `.form-row.three` e `.form-row.four` diventano a 2 colonne sotto 540px.
- Brand compatto sotto 430px (via “AI HUB”); CTA e controlli principali con area tocco ≥ 44px (`.btn`, settimana, modalità, tab); `.x` 36px; `.session-open` 36px; chip/etichette 36px; toggle note 44px. Sotto 430 px il brand scende a 16 px (15 px sotto 400), resta su una riga con ellissi e “Esci” resta sulla stessa riga delle pill (header 67 px a 394 px).
- Tabelle larghe (confronto periodo, best effort potenza/passo, trend recupero) dentro `.table-scroll.wide` con scorrimento orizzontale.
- Testi lunghi mandano a capo (`overflow-wrap: anywhere`) nelle righe attività/meal/link/note.
- Manifest: `color-scheme: light`, `format-detection: telephone=no`; service worker v2: cache del guscio aggiornata anche sulle navigazioni riuscite; asset `/assets/*` con cache immutabile; asset mancanti 404 (non più `index.html` servito come JS).
- `/api/config` e chiamate API: messaggio italiano se la rete manca; callback Nhost con messaggio dedicato.

### Navigazione e accessibilità

- Barra in basso e subtab: `role="tablist"`, frecce/Home/End (`tabKeyNav` con `tabKeyTarget` in `web/src/nav.mjs`), roving `tabIndex`, `aria-selected`, `aria-controls` verso i pannelli principali con `role="tabpanel"`; la barra ha `aria-label="Sezioni"`, le sezioni dentro Profilo hanno il ritorno «Torna a Profilo».
- Grafico timeline: focusabile, frecce per spostare il cursore, Home/End/Esc; readout `aria-live`.
- Grafici a barre di Oggi, settimanali, mensili con `role="list"`/`listitem` ed etichette accessibili; elementi visivi `aria-hidden`.
- Etichette italiane per tutti i campi senza label (ricerca cibo, barcode, grammi, check-in, codici coach, provider AI, chat, squadra, ecc.).
- Conferme native su azioni distruttive: evento calendario, misura, revoca coach, provider AI, scollegamento Intervals/MCP, ricetta, pasto salvato, sessione forza, gear, gara.
- Cambio tab/subtab: scroll in cima all’area del guscio (`scrollShellToTop`: `.main` su mobile, pagina su desktop); apertura settimana dall’archivio: scroll in cima; apertura analisi: `scrollIntoView` con margine sotto l’header e rispetto di `prefers-reduced-motion`.

### Bug funzionali corretti

- `WeekPlanPanel` non faceva più doppio caricamento all’avvio; ora eredita `currentPeriodStart`, quindi una settimana passata aperta dalla revisione è davvero in sola lettura e il pulsante “Successiva” è coerente.
- “Proponi settimana” manda `from`/`to` del periodo che stai guardando (prima propose la settimana corrente anche da una passata).
- `BodyView` non chiama più `e.currentTarget.reset()` dopo un `await` (in React `currentTarget` è null dopo il dispatch) e il form resta compilato se il salvataggio fallisce.
- Salvataggio stato: in caso di errore lo stato UI torna al valore precedente e l’avviso è mostrato; niente più successi finti.
- **Builder**: “Stima carico” ora chiama `/api/workouts` con `preview: true` e **non salva più una “Bozza” in libreria**; l’approvazione push usa esattamente la richiesta che hai visto in anteprima (anche per una seduta caricata dalla libreria), quindi non scrive più il workout del builder al posto di quello scelto.
- **Ricette e pasti**: l’aggiunta al diario usa il refresh dello stato dal server dopo che il server ha già salvato la voce (niente doppio salvataggio né doppie voci in caso di errore).
- **Profilo atleta**: nuova scheda in Corpo per sesso, anno di nascita, altezza, peso, FTP, FC max, LTHR e passo soglia; il BMR ora usa il sesso (M: +5, F: −161) e l’età è limitata; i confronti con i target e la stima carico usano finalmente i valori dell’atleta. Il peso più recente nelle misure ha precedenza.
- **Chat AI**: scroll automatico ai nuovi messaggi; il coach locale risponde senza chiave; con un provider la chat passa la cronologia del thread e non ripiega più in silenzio sul coach locale. Errori del provider o della rete sono mostrati in italiano nella chat (`role="alert"`), il testo torna nel campo e il thread resta com’era: niente risposte o messaggi finti. La scelta “Coach locale” è esplicita (anche in un thread creato con un provider) e le chiavi restano solo sul server.
- **Errori**: pannelli Settimana, Revisione, Analisi e Piano nutrizione mostrano alert con “Riprova” e mantengono il contenuto precedente invece di restare su “Carico…” per sempre; i retry riprovano la settimana giusta (`failedFrom`).
- **Archivio**: conteggio durante il caricamento non è più un finto “12 settimane”; intervallo date invertito segnalato; la ricerca dichiara che copre le settimane caricate.
- **Impostazioni italiane**: categorie eventi (`Allenamento`, `Gara A/B/C`, `Malattia`, `Infortunio`, `Ferie`, `Nota`), ruoli squadra, stati link coach, scope, tipo provider, fonte connessioni, sport gare; etichette settimana con “×” per rimuovere.
- **Export dati**: nuova scheda in Integrazioni che scarica `/api/export` in JSON (senza token delle integrazioni).
- **Garmin/strength**: corretto il testo che prometteva l’import forza via MCP: il log forza è manuale.
- **McpSourcesCard**: il testo non dice più che OAuth non è supportato; il callback OAuth aggiorna anche lo stato wellness.
- **Sicurezza OAuth**: lo state sigillato include l’ID utente e il callback verifica che coincida; in caso contrario `mcp=error&reason=user`.

---

## 3-bis. Tranche 1 «gate dati reali» (implementata in locale, 2026-12-22, v0.5.0)

Chiusi dall'audit di sicurezza: S-01 SSRF (redirect vietati su tutte le fetch provider/MCP/OAuth, hint `resource_metadata` e endpoint OAuth validati come https pubblici, niente header `X-API-Key` verso i server MCP: solo Bearer), S-10 cap 5 MB sulle risposte provider (`server/provider-http.mjs`), S-03 scadenza assoluta sessione 30 giorni, S-04 token MCP versionato/ruotabile/mascherato con audit `tools/call` e `MCP_TOKEN_SECRET` ≥32 caratteri, S-05 fail-closed (niente default Nhost di produzione, demo locale funzionante, avvio produzione rifiutato senza config Nhost/chiave; `APP_URL` mancante = warning), S-09 email reali solo da `APP_URL` configurata non-preview, S-06 rate limiting in memoria istanza singola (callback auth, inviti, sync, chat, client-error con log sanitizzati e dedupe Sentry, `/mcp`), S-08 `saveState` admin con `user_id` esplicito. Verifiche: check + test verdi, build web ok, demo locale provata via curl (config, login demo, rotazione token con vecchio token rifiutato, 429 client-error).

**Gate ancora aperti prima di invitare terzi con dati reali:** S-02 cancellazione account/dati implementata in locale (vedi §6.7: resta prova su account usa-e-getta reale e residuo identità Auth), prova di isolamento con due account reali + decisione su PostgreSQL Public access, OAuth reale Garmin/WHOOP end-to-end. Attenzione al deploy: senza `NHOST_SUBDOMAIN` (o URL espliciti) + admin secret + chiave di cifratura nell'ambiente, la produzione non parte più; i vecchi cookie di sessione e i vecchi token MCP vengono invalidati.

## 3-ter. Tranche 2 «affidabilità dati» (implementata in locale, 2026-12-22, v0.6.0)

Chiusi dall'audit backend: C2 mitigazione (lock per-utente rientrante su mutazioni autenticate/sync/cron + guard in-flight su `runNightly`; **limite residuo: niente CAS su DB, non coordina multi-istanza**), A1 (schema `PUT /api/state`, campi server-owned non sovrascrivibili, risposta normalizzata), A3 (BMR Mifflin per sesso F −161/M +5, clamp età/peso/altezza/proteinPerKg/fatPerKg, peso da ultima misura/wellness con fonte dichiarata), A4 (TDEE adattivo: span ≥7 giorni, stessa finestra intake/pesi, dedupe per data, niente futuro, clamp 1,0–2,5×BMR; client allineato), A10+A19 (`lastSyncAt` solo su sync completo, 200 non-array = errore risorsa, conteggi post-normalizzazione con `skipped`), A12 parte sicura (readiness misurata 0–100 accettata, senza input = non disponibile/null invece di 72, ctl/atl mancanti = null invece di 44 in alert, contesto coach e UI Oggi). Restano fuori: CAS/versionamento stato, merge con cancellazioni/priorità fonte (A11), timezone atleta (A17), target workout inventati (A14), profilo default inventato per nuovi utenti.

## 3-quater. Tranche 3 «rete di sicurezza» (implementata in locale, 2026-12-22, v0.7.0)

Chiusi dall'audit docs/test/deploy: F3 riproducibilità (lockfile root e `web/package-lock.json` versionati, `npm ci` in CI/Docker, cache npm da lockfile), F6 check esaustivo (`npm run check` itera `server.mjs` + `server/*.mjs` via glob, incluso `week-archive.mjs`; Dockerfile senza elenchi manuali, `COPY web/src/*.mjs`, `.dockerignore`), F9 CI (job build Docker di produzione, audit dipendenze web bloccante su high/critical, permessi minimi, concurrency, timeout), F2 parte HTTP (test demo-mode su porta effimera: health/config demo, 401 senza sessione, login demo, PUT stato valido/invalido, origine diversa 403, cron senza chiave 403, MCP senza token 401). Frontend: ErrorBoundary italiana con ricarica e segnalazione, timeout fetch API 30s (120s per sync/chat) con messaggio italiano. Residui dichiarati: niente E2E browser, immagine Docker non pinnata a digest, audit locale non eseguibile in questo ambiente (endpoint registry bloccato da policy: l'esito vero lo dà la CI), build Docker non verificata localmente se Docker assente.

## 3-quinquies. Master prompt: roadmap P0–P3 e primi step (locale, 2026-12-22, v0.7.1)

Filippo ha applicato il master product engineering prompt: Fase 0/1/2 in [ROADMAP.md](ROADMAP.md) (baseline 0.7.0, wave con DoD/rollback, residui noti prioritizzati, 3 funzioni roadmap in P3 in attesa di ok esplicito, Garmin/WHOOP fermo al suo "passa oltre"). Primi step Fase 3 a basso rischio fatti in locale: P0-04 shutdown pulito SIGTERM/SIGINT + timeout HTTP server (test SIGTERM, 258 test), P1-01 code splitting viste pesanti (chunk principale 380→226 kB, fallback italiano), P1-02 target tocco 44 px. Bloccati in attesa di Filippo/decisioni: P0-01 cancellazione account e P0-02 isolamento due account (verifica Nhost reale), P0-03 cron esterno (copia lui `CRON_SECRET` da Render nel ping), P1-03 CAS DB (migrazione), P1-06/P1-07 decisioni prodotto su valori inventati.

## 3-sexies. Ciclo autonomo "fai tutto senza fermarti" (locale, 2026-12-22, v0.8.0)

Step sicuri eseguiti in locale con gate a ogni commit (push/deploy/verifica live a carico del coordinamento): P1-08 osservabilità (log JSON sanitizzati, `X-Request-Id`, health con componenti), P1-04 merge con cancellazioni/tombstone/priorità fonte, P1-06 profilo nuovo utente senza valori inventati (target non disponibili finché Corpo non è completo), P1-05 timezone atleta con fallback Europe/Rome, P2-04 gzip/ETag asset, P2-02 lint senza dipendenze anche in Docker verify, P2-05 archivio docs storici, P2-01 parziale (modulo recap puro, dead code rimosso), P1-09 parziale (smoke HTTP percorsi critici). Saltati dichiarati: font self-hosted (binari non pushabili via snapshot, system font = decisione estetica), pin Docker/action, target workout P1-07, CAS P1-03, gate P0 e P3.

## 3-octies. Fix da screenshot iPhone (locale, 2026-12-22, v0.9.1)

- **Garmin MCP `get_stats`**: `argsForTool` ignorava la `date` obbligatoria dello schema e il sync falliva con validation error. Ora gli argomenti rispettano `required`, gli strumenti a data singola senza range vengono chiamati una volta per giorno della finestra (data nel timezone atleta, risposta senza data datata con quella richiesta).
- **Errori provider in UI**: messaggi italiani brevi (`cleanProviderError`); il dettaglio tecnico grezzo va solo nei log server sanitizzati (`mcp-sync-provider-error`).
- **Header mobile**: la nav era dentro `.shell-top` sticky con `backdrop-filter`, che diventa containing block dei discendenti `fixed`: la barra in basso finiva sopra il titolo. Nav spostata fuori dall'header; desktop sticky sotto l'header, mobile fissa in basso con safe-area.

## 3-decies. Selezione strumento MCP benessere (locale, 2026-12-22, v0.9.3)

Diagnosi chiusa dai log Render reali su 0.9.2: `get_stats` del server Garmin missingmcp (157 strumenti) restituisce 14 elementi con sole chiavi `date,distance_meters,total_calories,active_calories`. È uno strumento di statistiche attività, non di benessere: nessun sonno/HRV/FC/readiness. Il problema era la **selezione** dello strumento (`defaultMcpTool` preferiva nomi con `stats`), non il parser. Ora `selectWellnessTools` in `server/mcp-sources.mjs` sceglie strumenti dedicati per categoria — sleep, hrv, heart rate/resting HR, training readiness/readiness/body battery/recovery, wellness/daily summary/health data, weight — uno per categoria (max 6), solo se i `required` dello schema sono costruibili (date/days/range; niente `activity_id`), preferendo range/days alla data singola. `syncMcpSource` li chiama tutti (per giorno se a data singola, budget complessivo 72 chiamate riducendo la finestra per strumento) e fonde le righe per data con la normalizzazione esistente; un errore su uno strumento non blocca gli altri (401 escluso: serve il refresh OAuth). Lo strumento salvato, se di benessere, è incluso per primo; se è `get_stats` o simili resta solo ripiego, chiamato solo se nessun dedicato esiste o nessuno ha dato righe. Distanza/calorie giornaliere non hanno campi nel modello wellness: ignorate, dichiarato. Se nessuna riga è riconoscibile, errore italiano 422 con gli strumenti provati e diagnostica chiavi-only nei log (resta attiva: i nomi reali degli strumenti benessere Garmin sono ignoti finché Filippo non riprova il sync). `defaultMcpTool` alla connessione OAuth ora salva il primo strumento benessere, non `get_stats`.

## 3-nonies. Garmin get_stats: forme riconosciute (locale, 2026-12-22, v0.9.2)

Secondo tentativo reale Filippo: `get_stats` rispondeva ma 14 elementi non erano riconoscibili. Cause probabili: chiavi Garmin tipiche fuori dagli alias (`totalSteps`, `averageStressLevel`, Body Battery, `sleepTimeSeconds`, `lastNightAvg`), DTO annidati (`dailySleepDTO`, `hrvSummary`), payload wrappato `{result: ...}` o testo non-JSON puro. Ora: alias allargati, sotto-oggetti appiattiti con priorità al livello superiore, unwrap `result`, JSON estratto da testo con prefisso, mai l'array `content` MCP come righe. Diagnostica sicura: se nessun elemento è riconoscibile, log `mcp-sync-forma-non-riconosciuta` con sole chiavi (mai valori) e dettaglio errore con le chiavi, così il prossimo tentativo reale rivela la forma esatta. Nota: Body Battery è mappata su readiness come riserva energetica 0-100, solo in assenza di readiness vera e senza sovrascrivere Intervals.

## 3-septies. Redesign UI "Pulse" (locale, 2026-12-22, v0.9.0)

Filippo ha chiesto grafica nuova, moderna e usabile prima del cron esterno (P0-03 in pausa dietro questa priorità). Nuovo design system in `web/src/styles.css`: palette teal/volt su superfici chiare e **tema scuro automatico** da `prefers-color-scheme` (prima solo chiaro), token semantici con contrasti WCAG AA calcolati in entrambi i temi, hero readiness a gradiente scuro con KPI grandi, navigazione mobile fissa in basso a vetro (target >=44 px mantenuti), card radius 20 con ombre morbide, pulsanti primari teal, input con focus ring, barre/progress a gradiente, chat/tabelle/badge/stati vuoti/loading coerenti in tutte le viste incluse quelle lazy. Nessuna dipendenza nuova, nessun font nuovo (Anybody/Instrument Sans), nessun contratto API/testo/funzione cambiato. Da verificare visivamente su iPhone dopo il deploy. **Superato dal rinnovo visivo del 2026-12-23** (vedi §3-septies-bis): restano i token colore semantici e il tema scuro, ma niente gradienti/ombre/glass, un solo accento calmo.

## 3-septies-bis. Rinnovo visivo Pulse (2026-12-23, commit `712b4ad` e `e113889`)

Un solo passaggio visivo su tutte le schermate, senza cambiare funzioni o etichette:

- **Tipografia di sistema**: `--font-display` e `--font-text` sono lo stack nativo (`system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`), via `'Avenir Next'`; titoli, numeri e card a peso 700 (prima 800), `kicker` 600 con spaziatura 0.08em, `letter-spacing` ridotto, interlinea 1.5 (body 15.5px). Test `tests/system-fonts.test.mjs` aggiornato (font 700, nessun Avenir Next).
- **Un accento calmo**: `--moss` teal calmo (`#1e6b5c` chiaro, `#7fc4b4` scuro) guida bottoni, tab attivi, focus, link e grafici; `--volt` diventa un mint tenue (`#cfe6e0`) solo per selezione e testo sull’hero; i segnali semantici sono attenuati (`--flame`, `--gold`, `--azure`, `--danger`) e le barre colorate inline usano i token (prima hex fissi).
- **Card piatte raggio 12–20 px**: `--radius` 18, `--radius-sm` 14; card 18, hero e login 20, righe interattive 14–16, `--shadow-card`/`--shadow-pop` = `none`; via gradienti (body e login tinta unita, hero `#17332d`/`#0c211c` senza alone, mark piatto, barre/progress tinta unita, niente `::after` decorativo), via `backdrop-filter` (header, barra in basso, intestazione settimana tinta unita).
- **Più respiro e meno riquadri**: `.main` 20/56 px desktop e 16/20 px mobile, card 22 px (20 mobile), griglia 16 px, righe 13 px, intestazioni 18/24 px; rimossi bordi/riquadri annidati su `.week-comparison-period`, `.completion-consistency-state`, `.template-dialog`, `.analysis-note`, `.week-note`, `.step`, `.mode`, `.thread`, `.food-result`, `.week-sport-load li`, `.code-box`, empty senza bordo né sfondo; mark `.brand .mark` con testo `--on-accent` leggibile (collisione con `.brand span` risolta).
- **Testi brevi in italiano**: accorciati lead, sottotitoli, hint e avvisi lunghi in `App.tsx`, `views-extra.tsx`, `recipes.tsx`, `recovery.tsx` e `main.tsx`; tutte le etichette, i campi, i pulsanti e i flussi restano.

Verificato su Render a 430×932 e 1280×800: font di sistema e peso 700, card raggio 18 (hero/login 20), `box-shadow: none`, nessun gradiente, nessun raggio > 20 px e nessun overflow orizzontale in Oggi, Allenamento, Nutrizione, Corpo, Profilo e Integrazioni; marca HAH bianca su teal; barra in basso fissa a desktop e in flusso a mobile; anteprima scura con i token scuri applicati inline. Contrasti calcolati WCAG AA in entrambi i temi: chiaro moss/paper 6,34 · muted/chalk 5,78 · hero-muted/hero-bg 7,79 · hero-ink 12,53; scuro moss/paper 8,48 · muted/paper 8,00 · on-accent/moss 8,54 · hero-muted 8,74. CI verde (web, server, docker). **Non verificato**: tema scuro con `prefers-color-scheme` reale (solo token inline), schermata di login aperta (stili da CSS) e resa su iPhone fisico.

## 3-septies-quater. Pulsanti: stato occupato ed errori (2026-12-23, commit `2ce0479` e `95b33e5`)

Passaggio su ogni schermata: ogni azione asincrona mostra lo stato occupato (etichetta sul pulsante — «Salvo…», «Invio…», «Creo…», «Sincronizzo…», «Elimino…», «Riprovo…», «Preparo…», «Calcolo…», «Aggiorno…», «Apro…», «Esco…», «Stimo…», «Analizzo…» — e pulsanti disabilitati) e un errore in italiano con messaggio di riserva quando la rete o il server falliscono; i salvataggi di stato (`save`) sono catturati in ogni form (niente promesse non gestite), le validazioni vuote danno un avviso invece del silenzio (codice coach, nome/codice squadra, nome componente/gara, nome seduta, alimento), `SyncRunsPanel` e `McpSourcesCard` mostrano l'errore di caricamento con «Riprova», meteo con posizione negata dà «Permesso posizione negato: riabilitalo e riprova.». Tolto il «×» duplicato in `WeekTagControl` (il chip attivo rimuove l'etichetta); disabilitato il chip dell'unico canale timeline selezionato (resta sempre un canale). Verificato su Render a 430×932 con browser in primo piano: Salva profilo, Crea squadra (anche vuoto), Accetta codice coach (anche vuoto), Aggiorna roster, Stima carico e Anteprima invio mostrano stato occupato e poi errore italiano con rete simulata assente; Aggiorna meteo con permesso negato; errore sync con Riprova; chip etichetta settimana senza ×. CI verde (web, server, docker). Residui: il salvataggio etichetta/nota settimanale sul progetto Nhost reale risponde con «Errore interno del server.» perché `week_tags`/`week_notes` non sono esposte in GraphQL (gap Nhost già noto; il pulsante mostra l'errore e torna pronto); non provati con provider AI esterni o sync Intervals reali.

## 3-septies-quinquies. Vetro, cron e allineamento su tutti i fronti (2026-12-23, commit `ff9d6c6`, `e52dfba`, `bf815ac` su `main`)

Richiesta di Filippo: allineare tutti i fronti, monitorare GitHub e le richieste in sospeso, ottimizzare i cron gratuiti, rinnovare l'interfaccia in stile «Vetro» con palette ottimizzata e usabilità, aggiornare ogni componente e verificare tutto il sistema. Versione invariata 1.2.0 (fonte unica `server/version.mjs`, test allineati).

- **Cron esterno: causa reale dai log GitHub/Render**: le 6 esecuzioni del workflow `cron` su `main` (una schedulata il 23 dic alle 08:58 UTC e cinque manuali dal 22 dic) sono tutte fallite in 1m13–1m54s con 403 «Chiave cron non valida». Il log Render `cron-rifiutato` riporta `expectedChars: 32`, `suppliedChars: 0`: il secret GitHub `HAAH_CRON_SECRET` risulta fatto di soli spazi/newline, quindi l'header `x-cron-key` arriva vuoto (il controllo `-z` non scatta perché la stringa non è vuota); ogni esecuzione ha fatto 4 tentativi da 20 s. La CI `checks` è invece verde (ultimo run su `b168e90` e `e52dfba`: web/server/docker). **Workflow aggiornato su `main`** (`bf815ac`, contenuto in [cron-workflow.md](cron-workflow.md)): trim del secret, secret vuoto o 403 = `::warning::` senza notifiche di errore (la chiamata sveglia comunque Render), 5xx/rete restano errori dopo i retry, `?weekly=1` deciso da `github.event.schedule` (recap settimanale anche se GitHub ritarda il job a lunedì); run manuale #7 verificato **verde in 13 s** con l'avviso «Secret HAAH_CRON_SECRET mancante o fatto di soli spazi: sveglio il servizio, il cron in-process recupera i job alla riattivazione.». **Step Filippo**: reincollare in GitHub → Settings → Secrets and variables → Actions il valore di `CRON_SECRET` di Render senza spazi/newline; fino ad allora il workflow resta verde con avviso e il cron in-process copre i job.
- **Cron in-process ottimizzato** (`server/cron-schedule.mjs`, test `tests/cron-schedule.test.mjs`): il servizio Render Free può svegliarsi tardi o essere riavviato; il job notturno resta dovuto per tutta la giornata locale dalle 03:00 (prima solo 03–05) e il recap domenicale parte domenica dalle 18:00 con recupero lunedì fino alle 12:00. Il controllo gira 15 s dopo l'avvio e ogni 10 minuti (prima solo ogni 20 minuti senza controllo all'avvio), con guardia anti-sovrapposizione e log `cron-notturno-failed` / `cron-recap-failed` / `cron-failed`. Anche il solo ping GitHub che sveglia Render (anche con 403 o secret vuoto) fa partire il cron; `POST /api/cron` salta i job già eseguiti dall'istanza (`{ skipped: "gia-eseguito" }`) e segna i propri, così non ci sono doppi sync. **Verificato su Render**: al boot del deploy `e52dfba` (17:13:46 UTC = 18:13:46 Europe/Rome) i log mostrano `cron-sync-notturno` (`synced: 1, errors: 1`, l'errore è il noto Garmin MCP) e `cron-alert-training` (`sent: 0`); in Integrazioni l'Intervals.icu automatico delle 18:13 è riuscito e Garmin fallito come noto (nessun dato wellness riconoscibile, residuo già dichiarato).
- **Richieste in sospeso — funzioni non utili**: tolte `wellness-project` e `ai-vitals` da `freeProviders` in `/api/config` (non avevano una scheda di collegamento); restano Intervals.icu, server MCP, Open Food Facts, Open-Meteo e coach locale. La card «Fonti gratuite» in Integrazioni ora elenca anche il Coach locale; test HTTP demo aggiornato (lista esatta, assenza dei due provider).
- **Stile «Vetro»** (`web/src/styles.css`, `web/index.html`): token rinnovati — palette teal profondo `#0f6557` chiaro / `#7fd6c4` scuro, superfici `--glass`/`--glass-strong`/`--glass-soft` traslucide con `backdrop-filter: blur(18px) saturate(160%)` e riflesso `--glass-highlight`, sfondo ambiente a radiali tenui, campi `--field`, toast con token propri; header, barra in basso, card, hero, login, banner installazione, intestazione settimana, chip/pulsanti e messaggi sono di vetro; ombre morbide `--shadow-card`/`--shadow-pop`; fallback `@supports not (backdrop-filter)` e `prefers-reduced-transparency` con superfici piene; `prefers-reduced-motion` senza transizioni. Contrasti WCAG AA (>= 4.5:1) verificati dal test `tests/glass-theme.test.mjs` su chiaro e scuro (testo, muted, accento, pericolo, oro, azzurro, hero, bottoni primari). `web/index.html` theme-color aggiornati (`#e7f0ee` chiaro, `#07110f` scuro). Usabilità invariata: guscio fisso mobile, barra in basso, target >= 44 px, input 16 px, nessun overflow orizzontale.
- **Verifica completa**: `npm run lint`, `npm run check`, `npm test` in CI (web/server/docker verdi su `e52dfba`), deploy Render `e52dfba` live, `/api/health` (1.2.0, componenti database/auth/cifratura/cron configurati, `cronSecretChars` 32), `/api/config` (freeProviders senza Wellness/Vitals), `GET /api/cron` 405 e `POST /api/cron` senza chiave 403, workflow `cron` manuale #7 verde con avviso. Controllo visivo su Render (browser dell'app): Oggi, Allenamento, Nutrizione, Corpo, Profilo hub, Integrazioni, Coach e Squadra senza overflow orizzontale, card `blur(18px) saturate(1.6)`, bordo `rgba(255, 255, 255, 0.78)`, raggio 20/22, tab attivo `rgb(15, 101, 87)` con testo bianco, barra in basso in flusso 65 px sotto `.main` (67–604 px) a 394×669; desktop 1280×800 con barra `fixed` centrata (620 px interni), blur attivo e nessun overflow; token scuri inline verificati a schermo attivo (`body` `rgb(7, 17, 15)`, card scura, campo `rgba(10, 22, 19, 0.74)`, primario `rgb(127, 214, 196)` con testo `rgb(5, 32, 27)`). **Residui**: secret GitHub da reincollare (fino ad allora avviso verde e cron in-process al risveglio); gap Nhost già noti (`week_tags`, `week_notes`, `user_state.version`); Garmin MCP senza righe wellness; OAuth e sync reali non provati con account esterni; tema scuro reale via `prefers-color-scheme` non verificato (solo token scuri inline, come già dichiarato).

## 3-undecies. P0-01 cancellazione account + P1-03 CAS stato (locale, 2026-12-22)

Due gate chiusi lato codice, entrambi con step reale residuo per Filippo (niente push/deploy in questo giro, versione invariata 0.9.3):

- **P0-01**: vedi §6.7. Residuo: prova su account usa-e-getta reale + identità Auth/sessioni altre non revocabili da endpoint documentato nel repo.
- **P1-03 CAS**: migrazione additiva reversibile `nhost/migrations/default/1767571200000_user_state_version` (`version bigint not null default 1`, check >= 1; down rimuove colonna e vincolo) e metadata `user_state` con `version` in select/insert/update. Codice già attivo con fallback: lettura con versione, scrittura condizionata (update `where version = atteso`, insert a 1 da riga assente, bump `_inc` senza atteso), conflitto 409 italiano, client che rimanda `stateVersion` e ricarica su 409. Test mock GraphQL (successo/conflitto/race insert/bump/fallback colonna assente) + HTTP demo (PUT stale 409, PUT senza versione legacy). **Step Filippo per attivarlo in produzione**: applicare migrazione e metadata sul progetto Nhost reale (in quest'ordine o insieme; finché manca uno dei due il fallback legacy resta attivo e dichiarato nei log), poi redeploy/riavvio Render e verifica: log senza `state-cas-non-attivo`, due tab con salvataggi incrociati = la seconda riceve l'avviso di ricarica. Rollback: down della migrazione (il codice ripiega da solo) o revert del commit.

## 3-duodecies. Ciclo finale 1.0.0 (locale, 2026-12-22)

Tutto il fattibile senza Filippo, commit atomici con gate lint/check/test/build a ogni step, niente push:

- **Font (P2-03)**: via Google Fonts, system font stack Pulse (`--font-display` pesante per titoli/numeri con cifre tabulari, `--font-text` nativo), CSP senza domini font esterni, test anti-regressione. **Verifica visiva reale: Filippo su iPhone** (titoli, numeri hero, nav).
- **Pin supply chain (P2-06)**: workflow CI con `actions/checkout`/`setup-node` v4.4.0 pinnate a SHA corroborati da più fonti + step lint, pronto in `docs/workflow-checks-pinned.md` da incollare via web UI GitHub (integrazione 403 sui workflow). Digest `node:22-slim` **non verificato**: la richiesta di rete al registry è scaduta senza approvazione e non è stata riprovata; nessun digest inventato, procedura di risoluzione/pin documentata nello stesso file.
- **Split monoliti (P2-01)**: `server/http-helpers.mjs` (server.mjs 2005→1941 righe), `web/src/views-format.mjs` (views-extra 2512→2429), `server/version.mjs`; solo estrazioni pure/coese con test dedicati, nessuna route o UI cambiata. Resto dei monoliti (route `handleAuthed`, componenti views-extra) a fette future.
- **Smoke/coverage (P1-09)**: `tests/http-demo-extended.test.mjs` (23 route di lettura autenticate senza segreti, 401/404, MCP initialize/tools-list + rotazione token con revoca, errori body 400/415, client-error senza Sentry, checkin, logout; weather esclusa: rete esterna) e `npm run coverage` con strumenti Node integrati: 328/328 test, 80,76% righe / 74,46% branch / 80,75% funzioni.
- **Pulizia**: scansione dead code verificata — nessuna funzione/costante morta; 26 export usati solo internamente de-esportati, 1 import inutilizzato rimosso. README/ROADMAP/HANDOFF allineati allo stato reale.
- **Versione 1.0.0**: fonte unica `server/version.mjs`; package/lockfile root+web, health, MCP serverInfo/clientInfo e Sentry allineati, con test di allineamento.

## 4. Roadmap completata (76/76)

Stato roadmap: **76/76 fatte**. Le ultime tre, implementate in locale il 2026-12-22 su richiesta esplicita di Filippo (logica pura in `server/week-insights.mjs`, test in `tests/week-insights.test.mjs`):

### 1. Carico settimanale per sport ✅

In Allenamento → Revisione, card «Carico settimanale per sport»: pianificato/svolto e sessioni per sport dalle righe piano/fatto e dalle attività senza piano (`sportLoad` in `/api/plan/week` e MCP `get_week_plan`). Etichetta mancante = «Altro»; se anche un solo carico del gruppo manca, il totale è «non disponibile (carico mancante)», mai stimato; ogni riga ha etichetta accessibile completa.

### 2. Obiettivo settimanale di sessioni ✅

`preferences.weeklySessionGoal` (intero 1–21 o null, validato in `state-schema.mjs`, normalizzato in `store.mjs`): si imposta/salva/rimuove dalla card in Revisione (salvataggio stato account, rollback su errore). Progresso reale completate/target con barra accessibile in Revisione e «Obiettivo N/M» nelle righe Archivio (`sessionGoal` in `/api/plan/week` e per settimana in `/api/plan/weeks`); senza obiettivo nessun progresso viene mostrato. Piano e compliance invariati.

### 3. Confronto recupero vs carico settimanale ✅

Nel confronto tra due periodi in Revisione, accanto ai carichi: sonno medio (h) e HRV media (ms) di ciascun periodo con giorni registrati e fonte per misura (`recovery` in `/api/plan/week`, da `fieldsSource`/`source` wellness), più variazione sonno/HRV in «Variazioni». Medie sui soli giorni con misura; valori assenti = «non disponibile», nessuna stima.

---

## 5. Come lavorare sul PC

### Setup

```bash
git clone https://github.com/quadrellif90-collab/health-athlete-ai-hub.git
cd health-athlete-ai-hub
git switch health-athlete-ai-hub
npm ci
cd web && npm ci && cd ..
```

Node 22 è richiesto (`package.json` engines). Il server non ha dipendenze npm; il pacchetto web ha React/Vite/TypeScript.

### Verifica

```bash
npm run lint
npm run check
npm test
npm run coverage   # coverage integrata Node, nessuna dipendenza
cd web && npm ci && npm run build && cd ..
```

Sono gli stessi comandi del Docker `verify` e della CI GitHub (che aggiunge audit dipendenze web bloccante su high/critical e build dell'immagine Docker; il workflow con action pinnate a SHA e step lint è preparato in `docs/workflow-checks-pinned.md`, da applicare via web UI). I test HTTP demo-mode avviano il server vero su porta effimera senza rete esterna: 328/328 al 2026-12-22, coverage Node integrata 80,76% righe / 74,46% branch / 80,75% funzioni (`server.mjs` sottostimato: processo demo figlio non strumentato). Non c’è una suite E2E browser: gli smoke HTTP estesi coprono il contratto API dei percorsi critici; una suite browser vera resta opzionale su decisione di Filippo.

### Sviluppo locale

- Con Nhost: copia `.env.example` in `.env`, compila `NHOST_*`, `NHOST_GRAPHQL_ADMIN_SECRET`, `TOKEN_ENCRYPTION_KEY` (obbligatoria in produzione anche in locale se vuoi testare i token), `APP_URL`.
- Demo senza Nhost: `NODE_ENV=development DEMO_MODE=true npm start` (assicurati che `NHOST_AUTH_URL`/`NHOST_SUBDOMAIN`/`NHOST_GRAPHQL_URL` non siano nel guscio). La demo usa memoria e dati fittizi; si entra come Atleta/Coach/Squadra. Verificata funzionante il 2026-12-22 (tranche 1).
- UI: `cd web && npm run dev` per Vite; il server `npm start` serve `web/dist`, quindi per il flusso completo ricorda `npm run build` in `web/`.

### Docker

```bash
docker build -t health-athlete-ai-hub .
docker run --rm -p 8080:8080 --env-file .env health-athlete-ai-hub
```

Il Dockerfile fa: `verify` (`npm ci` da lockfile + check glob di tutti i moduli + test) → `web` indipendente (`npm ci` da `web/package-lock.json` + build) → runtime Node 22 slim con `server/`, `nhost/` e `web/dist`, check sintassi su tutti i moduli. `.dockerignore` esclude `.env*`, `node_modules`, `web/dist`. La porta è `8080` (o `PORT` dell'host); il server ascolta su `0.0.0.0`.

### Deploy

- Produzione Render Free (servizio `health-athlete-ai-hub`, Docker da `Dockerfile`, branch `health-athlete-ai-hub`, health check `/api/health`, porta da `PORT` iniettata dall'host, `TZ=Europe/Rome`): env impostate sul servizio — `NHOST_SUBDOMAIN`, `NHOST_REGION=eu-central-1`, `NHOST_GRAPHQL_ADMIN_SECRET` (segreto admin Nhost ruotato il 2026-12-22 perché FreeMilk era offline e i segreti Nhost sono write-only), `TOKEN_ENCRYPTION_KEY`/`CRON_SECRET`/`MCP_TOKEN_SECRET` generati da Render (valori mai in chat/repo), `APP_URL=https://health-athlete-ai-hub.onrender.com`. Nhost Auth: Client URL = dominio Render, redirect consentito `https://health-athlete-ai-hub.onrender.com/auth/callback` (vecchi URL FreeMilk ancora in elenco, innocui). Nuova chiave di cifratura = token provider cifrati vecchi illeggibili: ricollegare Intervals/MCP e reinserire chiavi AI. Cron notturno/recap in-process: con spin-down serve ping esterno (es. cron-job.org) su `POST /api/cron` con header `x-cron-key` nelle finestre 03–05 e domenica 18+ Europe/Rome. Regola di allineamento (Filippo, 2026-12-22): a ogni modifica allineare sempre repo, host, database/auth, env, URL/redirect e documenti, e verificare che tutto sia ok (`/api/health`, `/api/config`) prima di consegnare.
- GitHub Actions: `.github/workflows/checks.yml` esegue server check/test, audit dipendenze web (blocca su high/critical) + build web e build Docker a ogni push su `health-athlete-ai-hub`/`main` e su pull request; permessi `contents: read`, cache npm da lockfile.

### Cosa non committare

`.env`, `.env.*` (tranne `.env.example`), chiavi, PEM, token, `web/node_modules`, `web/dist`. Non mettere segreti nei documenti. Il file `.env.example` contiene solo nomi e valori di esempio.

---

## 6. Limiti noti e prossimi passi suggeriti

1. **OAuth reale non ancora provato fino in fondo**: in questo ambiente sono stati verificati discovery, registrazione dinamica, pagina di consenso (`GET /garmin/oauth/authorize` risponde “Connect Garmin — MissingMCP”) e una registrazione di prova; non sono stati provati scambio codice, refresh e primo sync con credenziali Garmin/WHOOP reali. Fallo dal PC con un account di prova, controllando che torni `?mcp=connected` e che il primo sync aggiunga giorni wellness.
2. **Callback e `APP_URL`**: la callback OAuth è `APP_URL/api/connections/mcp/oauth/callback`. In produzione senza `APP_URL` il server parte con warning ma callback OAuth ed email reali restano disattivati/simulati; imposta `APP_URL` con l’origine HTTPS pubblica prima di avviare login OAuth o invii reali.
3. **Segreti stabili**: `MCP_TOKEN_SECRET` (se assente, la chiave di cifratura) firma i token MCP e sigilla lo state OAuth. Cambiarlo invalida i token MCP già copiati e i login OAuth in corso. In produzione la chiave di cifratura è obbligatoria, quindi il caso “chiave casuale a ogni avvio” resta solo in sviluppo.
4. **MissingMCP è un servizio di terzi**: `missingmcp.com` è gestito da una persona sola. Se cade, Garmin/WHOOP/Auto si fermano; l’app non ne dipende per il resto. Per non dipendere da lui, self-hosta `VelkyVenik/missingmcp` e cambia l’URL in Integrazioni. I termini Garmin sul login via gateway sono un rischio da tenere presente.
5. **Scelta dello strumento MCP**: alla fine del login OAuth il server salva il primo strumento benessere dedicato (`defaultToolFor`/`selectWellnessTools`, v0.9.3); al sync la selezione multi-strumento avviene comunque sulla lista completa, quindi uno strumento salvato sbagliato (es. `get_stats`) non blocca più il benessere. Dopo il collegamento lo strumento si cambia da Integrazioni → Server MCP con «Scegli strumento» (`PATCH /api/connections/mcp/:provider/tool`), senza ricollegare e anche per le sorgenti OAuth; il token resta sul server e l’OAuth viene rinnovato se il server lo rifiuta. **Residuo dichiarato**: sul Garmin reale (MissingMCP) il sync non trova ancora righe wellness (42 elementi; gli strumenti del gateway restituiscono forme vuote o testo non riconosciuto) — lo strumento si sceglie e si salva, ma i dati Garmin non arrivano ancora.
6. **Forza da Garmin**: non è importata via MCP; il log è manuale. Se serve, estendere `server/mcp-sources.mjs` per normalizzare le serie dello strumento `get_strength`/equivalente e salvarle in `state.strength`.
7. **Eliminazione account (P0-01, codice locale fatto; prova reale = step Filippo)**: `DELETE /api/account` autenticata richiede conferma forte (corpo JSON con frase esatta «ELIMINA IL MIO ACCOUNT», rate limit 5/10 min, stessa origine); cancella via GraphQL admin, in una sola mutation, tutte le 25 tabelle applicative note dai metadata (stato, connessioni/token cifrati, chat, link coach/consensi, membership e squadre di cui è proprietario — `teams.owner_id` non ha cascade — audit log, profilo per ultimo) e chiude la sessione corrente (cookie azzerato). UI in Integrazioni → I tuoi dati con avviso di irreversibilità. Test: frase errata rifiutata senza cancellare, non autenticato 401, demo completa con squadra owner, mutation admin mockata con delete su ogni tabella, perimetro allineato ai metadata. **Residuo preciso**: nel repository non è documentato alcun endpoint Nhost Auth per eliminare l’identità Google/Nhost né per revocare le altre sessioni (cookie stateless, scadenza 30 giorni): la risposta dichiara `authIdentityDeleted: false` e un nuovo accesso ricrea un profilo vuoto. Prima di invitare terzi: prova su account usa-e-getta reale con Filippo (creare, popolare, cancellare, verificare righe DB e nuovo accesso vuoto) e decisione su come chiudere il residuo Auth (es. cancellazione manuale da console Nhost o endpoint verificato sul progetto reale; non indovinarlo nel codice).
8. **PWA 1.2.0 + notifiche push del browser (implementate 2026-12-23)**: app installabile completa (manifest italiano standalone Vetro, icone PNG 192/512/maskable/apple-touch generate a build-time senza binari/dipendenze, SW v3 network-first con mai-cache su `/api/*`/`/mcp`/`/auth/*`, registrazione solo produzione HTTPS, banner Installa app / istruzioni Safari iPhone). **Push del browser** (`server/web-push.mjs`, `web/src/push.mjs`, `web/public/sw.js`): stessi avvisi opt-in (recap settimanale, sedute dure di domani, readiness bassa) più interruttore «Notifiche push sul telefono» in Integrazioni → Avvisi email allenamento; il permesso si chiede solo al tocco, l’iscrizione del dispositivo si registra per utente/dispositivo nello stato server (`trainingAlerts.pushSubscriptions`, max 8, endpoint https pubblico, chiavi p256dh/auth in base64url) e si rimuove da `/api/push/unsubscribe`; invio dal cron esistente con cifratura aes128gcm (RFC 8291/8188) e VAPID ES256 senza dipendenze, rimozione delle iscrizioni scadute (404/410), chiavi push solo nelle env del server (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; valori mai in chat/repo/browser, la pubblica arriva a runtime) e stato dell’ultimo invio push in Integrazioni. Se le chiavi VAPID mancano il pulsante resta disabilitato con un avviso in italiano e le email funzionano come prima; niente nuovo schermo. Test: `tests/web-push.test.mjs` (VAPID, JWT, cifratura/decifratura, payload, campagna con 404/410), `tests/push.test.mjs` (helpers browser), `tests/training-alerts.test.mjs` (iscrizioni, tetto, pushLast), HTTP demo (stato, iscrizione, preferenze, rimozione). **Verificato su Render** (deploy `6fe974b`): CI verde (server 15s, web 13s, docker 20s); `/api/push/status` 200 con `configured: false`, `publicKey: null`, nessuna chiave privata; iscrizione e disiscrizione di prova via HTTP (1 → 0 dispositivi, poi rimossa); in Integrazioni il blocco «Notifiche push sul telefono» è visibile con interruttore disabilitato, avviso «Notifiche push non configurate sul server (mancano le chiavi VAPID): le email funzionano come prima.» e «Ultimo invio push · Nessun invio push finora.», nessun overflow. Da provare su un iPhone fisico con PWA installata e chiavi VAPID reali in Render (non verificabile nel browser incorporato).
9. **Nhost**: le migrazioni e i metadata sono nel repo; prima di usare dati reali su un progetto Nhost nuovo verifica di averli applicati e che le tabelle siano esposte in GraphQL con i filtri owner-only. I segreti admin restano solo lato server.
10. **Test**: logica pura, route HTTP critiche e smoke demo estesi coperti (328 test, coverage 80,76% righe); manca una suite browser/E2E vera, opzionale su decisione di Filippo.
11. **Wellness Project / AI + Vitals (risolto 2026-12-23)**: erano tra i provider liberi nella configurazione senza una scheda di collegamento dedicata; tolti da `freeProviders` in `/api/config` (restano Intervals.icu, server MCP, Open Food Facts, Open-Meteo e coach locale) e la card «Fonti gratuite» elenca anche il Coach locale. La fonte reale resta Intervals.icu più le sorgenti MCP.
12. **OAuth dei provider AI**: OpenRouter (PKCE ufficiale) e Claude (client pubblico Claude Code, flusso a codice incollato, token su `platform.claude.com` con ripiego `console.anthropic.com`, refresh) sono implementati e verificati a 430 px fino al consenso e al rifiuto di un codice non valido (errore italiano con stato HTTP, nessun provider salvato, pending ripristinato). **Non provati con account reali**: serve un accesso OpenRouter o Claude Pro/Max di Filippo per completare il consenso e il primo messaggio. OpenAI, Google, Groq e Mistral restano con la API key: OpenAI richiede un client approvato o il callback su loopback, Google un client OAuth registrato. Il flusso Claude usa il client pubblico di Claude Code: se Anthropic lo cambia, aggiornare `server/ai-oauth.mjs`.
13. **Guscio fisso su iPhone (commit `52b560a`)**: verificato su Render a 430×932 con il browser della chat (pagina ferma, header e barra in basso fissi, solo `.main` scorre, focus e cambio tab in cima, `--app-h` ridotto a 500 px e banner simulato). **Da provare su un iPhone fisico**: larghezza 390 px, safe area con notch/indicatore home (`env(safe-area-inset-*)`) e tastiera reale che accorcia `visualViewport`.
14. **Barra in basso da app (commit `383411d`)**: verificata su Render a 430×932 e 1280×800 — cinque voci (Oggi, Allenamento, Nutrizione, Corpo, Profilo) con icona, etichetta, stato attivo e area 52×81 px a 430 (119 px a desktop), nessuna voce fuori schermo, etichette intere (`Allenamento` 64 px su 69 px disponibili a 390 per la stessa griglia); Profilo apre l’hub con Coach, Integrazioni e Squadra, ogni sezione apre la vista con «Torna a Profilo», cambio tab e frecce della tastiera riportano in cima/in vista. **Da provare su un iPhone fisico**: larghezza 390 px in browser e safe area reale.

---

## 7. Dove guardare per continuare

- QA ambiente reale (2026-12-23, sola lettura, 1.2.0): [QA-REALE-2026-12-23.md](QA-REALE-2026-12-23.md) — esiti, anomalie A1–A8 con evidenza e correzione proposta. A1 **risolta** (commit `6b31237`): l’effetto dell’header dipende ora da `[me, loading, tab]`, `--shell-top-h` = 158 px all’avvio, al login e al cambio vista, 0 px di sovrapposizione e date interamente sotto l’header, verificato su Render. A2 **risolta** (commit `c413093`): `/api/weather` restituisce `fetchedAt`, il client lo conserva e la nota mostra «aperto il 2026-12-23.» oppure «data non disponibile.» quando manca, verificato su Render. A4 **risolta** (commit `7227a31`): i tab stanno in `.tabs-wrap` con fade di 44 px sul bordo destro quando resta contenuto a destra (sparisce scorrendo in fondo), pulsanti 44 px, verificato su Render. A5 **risolta** (commit `715de81`): sotto 430 px il brand va a 16 px (15 px sotto 400) su una riga con ellissi, spaziature più strette, “Esci” 44 px sulla stessa riga, header 67 px misurato a 394 px. A6 **risolta** (commit `42d573b`): il callback OAuth MCP senza sessione (o con sessione scaduta) risponde 302 verso `/?mcp=error&reason=auth` invece del JSON 401, verificato su Render. Restano note da riconfermare `/.git/config` (A7) e il timeout di Revisione (A3). Non verificati con credenziali reali: OAuth Garmin/WHOOP, cancellazione account, isolamento fra due account.

- Stato, roadmap e decisioni: questo file + [README.md](../README.md).
- API e variabili: [README.md](../README.md#api).
- UI e design system: `web/src/styles.css`, `web/src/App.tsx`, `web/src/views-extra.tsx`.
- Logica testata: `server/*.mjs` e `web/src/*.mjs` con i test corrispondenti in `tests/`.
- Nhost: `nhost/migrations/default/` e `nhost/metadata/databases/default/tables.yaml`.
- CI: `.github/workflows/checks.yml`.
- Piano di prodotto e privacy: `docs/archive/freemilk-first-product-plan.md`, `docs/archive/pre-personal-data-security.plan.md`.

---

## 8. Step precisi che restano a Filippo (2026-12-22)

In ordine pratico; nessuno richiede segreti in chat (i valori li copia/inserisce lui nelle interfacce):

1. **Cron esterno + secret GitHub**: il workflow `.github/workflows/cron.yml` su `main` è aggiornato (commit `bf815ac`) e il run manuale #7 è verde (13 s, avviso «Secret HAAH_CRON_SECRET mancante o fatto di soli spazi»). `/api/health` conferma `components.cron: "configurato"` e `cronSecretChars: 32`, ma i log Render mostrano `cron-rifiutato` con `expectedChars: 32` e `suppliedChars: 0`: il secret GitHub `HAAH_CRON_SECRET` va reincollato da Filippo con il valore di `CRON_SECRET` di Render senza spazi né newline. Fino ad allora il workflow resta verde con avviso, sveglia Render e il cron in-process (all'avvio e ogni 10 minuti, recupero in giornata) esegue i job: verificato al boot del deploy `e52dfba` con `cron-sync-notturno` (18:13 Europe/Rome).
2. **Prova cancellazione reale**: account usa-e-getta reale (creare, popolare, cancellare da Integrazioni, verificare righe DB assenti e nuovo accesso con profilo vuoto) + decisione sul residuo identità Nhost Auth/sessioni altre (console Nhost o endpoint verificato sul progetto reale).
3. **Prova isolamento reale**: due account veri, A non legge/scrive dati di B via GraphQL diretto; decisione e impostazione PostgreSQL Public access in Nhost documentate qui. Gate prima di invitare terzi, insieme al punto 2.
4. **Migrazione CAS + metadata Nhost**: applicare migrazione `user_state.version` e metadata aggiornati sul progetto reale, redeploy Render, verifica log senza `state-cas-non-attivo` e due tab con salvataggi incrociati (seconda = avviso ricarica 409).
5. **WHOOP**: riprovare collegamento/sync reale (all'ultimo tentativo i posti erano esauriti).
6. **Controllo visivo + Garmin/WHOOP**: verifica su iPhone design/auto-sync/freschezza e riprova sync Garmin (1.1.0: body battery, peso e testo sleep/hrv/heart parsati; diagnostica per strumento in Integrazioni) e WHOOP (posti esauriti all'ultimo tentativo).
7. **Merge su `main`**: `main` è fermo alla baseline (`98dc27c`) più il solo workflow cron (`e75907e`); tutto il prodotto vive sul branch `health-athlete-ai-hub`, che è quello che Render deploya. Allineare `main` al branch è una decisione di Filippo (merge/PR); finché non la prende, produzione e repository restano su due linee diverse. Nota: `.github/workflows/cron.yml` esiste solo su `main` e la CI lo legge da lì, quindi non va perso in un eventuale merge.
8. **PWA su iPhone + VAPID push**: dopo deploy 1.2.0, Safari → Condividi → Aggiungi alla schermata Home, verifica icona/schermo intero/offline; per le push genera la coppia VAPID (es. `npx web-push generate-vapid-keys` sul PC) e incolla `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` (`mailto:` o `https://`) nelle env Render, poi redeploy; su iPhone attiva «Notifiche push sul telefono» in Integrazioni e verifica la notifica di prova dai log (`push-invio`).
9. **Workflow pin via web UI + digest Docker**: incollare il contenuto di `docs/workflow-checks-pinned.md` in `.github/workflows/checks.yml` dall'editor GitHub (riverificando gli SHA dalle release ufficiali), CI verde; risolvere il digest `node:22-slim` dal registry con la procedura documentata e pinnarlo nei tre stage del Dockerfile.
