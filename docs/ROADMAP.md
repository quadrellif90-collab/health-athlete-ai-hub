# Roadmap operativa — Health Athlete AI Hub

Creata il 2026-12-22 applicando il master prompt di Filippo (Fase 0/1/2).
Baseline verificata alla creazione: branch `health-athlete-ai-hub` a `70e1457`,
produzione Render Free v0.7.0 (`/api/health` ok), CI GitHub verde
(server/web+audit/docker), `npm run check` ok (29 moduli), `npm test` 257/257.
Stato e decisioni di dettaglio restano in [HANDOFF.md](HANDOFF.md); questo file
è il piano a wave. Regola di Filippo: a ogni step allineare repo, host,
database/auth, env (per nome), redirect e documenti, verificare dal vivo
prima di dichiarare chiuso; tutto gratis; mai segreti in chat/repo.

## Wave P0 — Bloccanti sicurezza / uptime / gate terzi

| ID | Obiettivo | Ambito | Impatto / Rischio | DoD (accettazione) | Rollback |
|---|---|---|---|---|---|
| P0-01 | Cancellazione account/dati vera (oggi `DELETE /api/account` = 501) | Codice + Nhost | Alto / alto: gate GDPR prima di terzi; richiede verifica endpoint Nhost reale con Filippo | Account di prova cancellato end-to-end (Auth + righe DB cascade), sessione invalidata, test demo + prova reale documentata | Revert commit; nessun dato toccato finché non provato su account usa-e-getta |
| P0-02 | Prova isolamento due account + decisione PostgreSQL Public access | Nhost / sicurezza | Alto / medio: contraddizione audit aperta | Due account reali: A non legge/scrive dati di B via GraphQL diretto; esito e impostazione Public access documentati in HANDOFF | Nessuna modifica codice; se emerge un buco, fix permessi metadata + riverifica |
| P0-03 | Cron esterno gratuito per spin-down Render (sync notturno, recap, alert) | Ops | Alto / basso: senza ping esterno i job in-process non girano a servizio spento; richiede che Filippo copi `CRON_SECRET` da Render nel servizio di ping (mai in chat) | Ping schedulato su `POST /api/cron` (header `x-cron-key`) finestre 03–05 e domenica 18+ Europe/Rome; log Render mostra esecuzione | Disattivare il job esterno; il cron in-process resta |
| P0-04 ✅ locale | Shutdown pulito su SIGTERM/SIGINT + timeout HTTP server | Ops / codice | Medio / basso: deploy Render senza richieste tagliate a metà | Processo demo termina con exit 0 su SIGTERM entro il grace period; test automatico; check/test/build verdi | Revert commit singolo |

## Wave P1 — Core UX e affidabilità

| ID | Obiettivo | Ambito | Impatto / Rischio | DoD | Rollback |
|---|---|---|---|---|---|
| P1-01 ✅ locale | Code splitting viste pesanti (`views-extra`, ricette, recupero) | Performance UI | Medio / basso: bundle unico ~380 kB oggi; login e Oggi più leggeri | Build produce chunk separati; fallback italiano; build/test verdi; verifica visiva 390–430 px dopo deploy | Revert commit singolo |
| P1-02 ✅ locale | Target tocco ≥44 px su tab/subtab/chip/pulsanti small | UX / accessibilità | Medio / basso: oggi 36–40 px in `styles.css` | Nessun controllo interattivo primario sotto 44 px; layout mobile non rotto | Revert CSS |
| P1-03 | CAS/versionamento stato su DB (oltre il lock in-process) | Affidabilità dati | Alto / medio-alto: schema DB, richiede migrazione e prova su Nhost reale | Scritture concorrenti multi-istanza: conflitto rilevato, nessuna perdita silenziosa; migrazione reversibile | Migrazione down + revert; colonna versione additiva |
| P1-04 ✅ locale | Merge sync con cancellazioni e priorità fonte (A11) | Affidabilità dati | Alto / medio: rischio di resurrezioni o perdite | Test su casi: cancellato su Intervals non ricompare; fonte prioritaria dichiarata per campo | Revert; sync idempotente |
| P1-05 ✅ locale | Timezone atleta (A17) con fallback Europe/Rome | Codice / prodotto | Medio / medio: tocca cron, date, finestre | Fuso per utente in profilo; cron e "oggi" coerenti; test date limite | Default Europe/Rome = comportamento attuale |
| P1-06 ✅ locale | Profilo default senza valori inventati per nuovi utenti | Prodotto / dati | Medio / medio: oggi `store.mjs` crea sesso M, 1990, 175 cm, 75 kg; BMR/target ne risentono; decisione prodotto su onboarding | Nuovo utente: valori assenti = "non disponibile" finché non compila; nessun target calcolato su dati finti | Revert; profili esistenti intatti |
| P1-07 🔶 parziale | Target workout senza invenzioni (A14): niente target/carico inventati, libreria con requisiti; preset builder resta decisione | Prodotto / dati | Medio / medio: libreria con target %FTP ecc. è scelta di prodotto, non bug evidente | Target mostrati solo se derivati da profilo/libreria dichiarata; decisione Filippo registrata | Revert commit |
| P1-08 ✅ locale | Osservabilità minima: log strutturati, health con stato componenti, request-id (Sentry resta env di Filippo) | Ops | Medio / basso: oggi log `console.*` liberi, `/api/health` non prova il DB, `SENTRY_DSN` non configurato | Log JSON con livello/contesto senza segreti; health distingue config/DB; Sentry solo se Filippo crea account free e inserisce DSN lui | Revert; env rimossa da Render |
| P1-09 | E2E browser demo-mode (login demo, tab, PUT stato) in CI | Test | Medio / medio: Playwright aggiunge dipendenze/peso CI | Suite headless senza credenziali reali, verde in CI, tempo CI accettabile | Rimuovere job CI |

## Wave P2 — Semplificazione / refactor / upgrade

| ID | Obiettivo | Ambito | Impatto / Rischio | DoD | Rollback |
|---|---|---|---|---|---|
| P2-01 🔶 parziale | Spezzare monoliti: estratti recap/scope in `server/recap.mjs`, dead code rimosso; resto da fare a fette | Codice | Medio / medio: refactor ampio, solo a comportamento invariato | Moduli per dominio, test invariati verdi, nessuna route cambiata | Revert per commit atomici |
| P2-02 ✅ locale | Lint leggero senza dipendenze (formattazione non imposta) | Codice / CI | Basso / basso: nuove dev-deps da valutare gratis | `npm run lint` in CI verde senza riscrivere il repo | Rimuovere script/job |
| P2-03 | Font self-hosted o system font (oggi Google Fonts esterni, CSP li consente) | Performance / privacy | Basso / basso: niente richieste terze, offline PWA migliore | Nessuna richiesta a fonts.googleapis/gstatic; resa visiva verificata | Revert index.html/CSS/CSP |
| P2-04 ✅ locale | Compressione gzip asset statici + ETag | Performance | Basso / basso | Asset serviti compressi con `Vary: Accept-Encoding`; test HTTP demo | Revert commit |
| P2-05 ✅ locale | Documenti storici GAP/plans archiviati in docs/archive | Pulizia docs | Basso / basso: `docs/GAP-*.md`, `PIANO-GAP.md`, `plans/freemilk-*` pre-Render | Ogni doc storico marcato con data/stato o spostato in `docs/archive/`; link HANDOFF aggiornati | Revert commit |
| P2-06 | Pin immagine Docker a digest + action CI a SHA | Supply chain | Basso / basso | Build CI verde con pin; procedura aggiornamento documentata | Revert pin |
| P2-07 | React 19 / TypeScript più recente quando audit lo richiede | Dipendenze | Basso / medio: upgrade major solo con motivo | Audit pulito, build/test verdi, verifica UI | Lockfile precedente |

## Wave P3 — Innovazione (in attesa di ok esplicito di Filippo)

| ID | Obiettivo | Ambito | Impatto / Rischio | DoD | Rollback |
|---|---|---|---|---|---|
| P3-01 | Carico settimanale per sport (roadmap 74/76) | Prodotto | Medio / basso | Come HANDOFF §4.1; valori assenti = non disponibili | Revert commit |
| P3-02 | Obiettivo settimanale di sessioni (75/76) | Prodotto | Medio / basso | Come HANDOFF §4.2; senza obiettivo UI invariata | Revert commit |
| P3-03 | Confronto recupero vs carico settimanale (76/76) | Prodotto | Medio / basso | Come HANDOFF §4.3; fonte etichettata, niente stime | Revert commit |
| P3-04 | OAuth reale Garmin/WHOOP end-to-end | Integrazioni | Medio / medio: Filippo ha detto "passa oltre" il 2026-12-22 | Sync reale provato con suo account, solo se riapre lui | Scollegare sorgente in Integrazioni |
| P3-05 | Nuove funzioni brainstorming (avviso coach, check-in mattutino, piano gara, export PDF, Telegram) | Prodotto | Da valutare / — | Una alla volta, scelta di Filippo | Per commit |

## Registro esecuzione

- 2026-12-22: roadmap creata (Fase 0/1/2). Step Fase 3 eseguiti in locale
  sotto; push/deploy e verifica live a carico del coordinamento con Filippo.
- P0-04 fatto in locale: shutdown SIGTERM/SIGINT + timeout HTTP, test 258/258.
- P1-01 fatto in locale: chunk principale 380→226 kB, viste extra/ricette/recupero a richiesta; verifica visiva mobile dopo deploy.
- P1-02 fatto in locale: controlli interattivi primari a 44 px; verifica visiva mobile dopo deploy. Versione 0.7.1.
- P1-08 fatto in locale: log JSON sanitizzati senza segreti (`server/observability.mjs`), `X-Request-Id` su ogni risposta, `/api/health` con componenti configurati e uptime (niente prova DB nel health check), test 262/262.
- P2-04 fatto in locale: gzip (soglia 1 kB, tipi testuali, cache in memoria) + ETag debole/304 + `Vary: Accept-Encoding` sugli asset statici, test puri e smoke HTTP.
- P2-02 fatto in locale: `npm run lint` senza dipendenze (sintassi tutti i .mjs, niente console.* fuori da observability, niente debugger/spazi finali/newline mancante), eseguito anche nello stage verify del Dockerfile; workflow CI non toccato (push integrazione 403 sui workflow).
- P1-04 fatto in locale: riconciliazione cancellazioni solo da payload Intervals autoritativi (risorsa ok, skipped 0, range, non stale), freno anti-svuotamento con `blockedDeletions`, tombstone 90 giorni anti-resurrezione con ripristino `plannedSteps`, priorità fonte dichiarata intervals>mcp, `sleepScore` MCP separato da `sleepQuality` 1–4, id mancante = riga scartata. Residuo: fantasmi fuori finestra sync restano finché non rientrano in finestra.
- P2-05 fatto in locale: GAP/PIANO-GAP/plans spostati in `docs/archive/` con nota di stato, riferimenti README/HANDOFF aggiornati.
- P1-06 fatto in locale: nuovi utenti con profilo nullo (sesso/anno/altezza/peso), BMR/target/piano/strategia non disponibili con campi mancanti dichiarati finché il profilo in Corpo non è completo; profili esistenti intatti. P1-07 target workout resta decisione prodotto.
- P1-05 fatto in locale: `profile.timezone` IANA selezionabile in Corpo (rilevato dal browser), server `isoDay`/recap/alert/MCP nel fuso atleta, finestre cron esplicite Europe/Rome, fallback dichiarato Europe/Rome; client già su data locale browser. Residuo: route autenticate senza stato caricato usano il default.
- P2-01 parziale in locale: `filteredState`/`weekRecapText`/`trainingAlertEmail` in `server/recap.mjs` con test, rimossi 4 export morti verificati (`foodById`, `intervalsActivity`, `demoIds`, `isDemoId`). Split completo server/views-extra resta a fette future.
- Ciclo "fai tutto senza fermarti" chiuso in locale come **0.8.0**: P1-08, P1-04, P1-06, P1-05, P2-04, P2-02, P2-05 fatti; P2-01 e P1-09 parziali. Saltati dichiarati: P2-03 font (self-hosting richiede binari woff2 non pushabili via snapshot UTF-8, system font cambia identità visiva: decisione Filippo), P2-06 pin Docker/action (action = workflow escluso; digest da verificare con registry), P1-07 target workout (decisione prodotto), P1-03 CAS (schema DB), P0-01/02/03 e P3 (Filippo/ok esplicito).
- P1-07 parziale in locale: target assente = kind null, intensità/carico/IF null con copertura, descrizione senza prescrizioni inventate, `icu_training_load` omesso se ignoto, libreria con `source`/`requires`, run-tempo derivato dal passo soglia o RPE. Residui da analisi: salvataggio profilo parziale fatto, W/kg senza 75 kg, aderenza su peso risolto.
- Redesign UI "Pulse" 0.9.0 in locale su richiesta Filippo (priorità sopra P0-03 cron, in pausa): design system teal/volt, tema scuro automatico, navigazione mobile in basso, hero dashboard, componenti coerenti; contrasti AA calcolati; verifica visiva iPhone dopo deploy.
- Fix 0.9.1 da screenshot iPhone Filippo (2026-12-22): tool MCP a data singola (`get_stats` Garmin richiede `date`) ora chiamato per giorno con data nel fuso atleta, errori provider puliti in italiano in UI (dettaglio tecnico solo nei log server), nav mobile spostata fuori dall'header sticky (il `backdrop-filter` intrappolava il `position: fixed` sopra il titolo).
- Fix 0.9.2 Garmin `get_stats` (2026-12-22): alias Garmin (`totalSteps`, `averageStressLevel`, Body Battery, `sleepTimeSeconds`, `lastNightAvg`), DTO annidati appiattiti, unwrap `{result}`, JSON da testo con prefisso, diagnostica chiavi-only nei log se forma ancora ignota.
- Fix 0.9.3 selezione strumento MCP (2026-12-22): diagnosi reale dai log Render — `get_stats` missingmcp restituisce sole chiavi attività `date,distance_meters,total_calories,active_calories`, nessun benessere; il problema era la selezione, non il parser. Ora `selectWellnessTools` preferisce strumenti dedicati (sleep/hrv/heart rate/readiness/body battery/recovery/wellness/daily summary/weight, uno per categoria, max 6, solo required costruibili), li chiama tutti fondendo per data, budget 72 chiamate; `get_stats` solo ripiego, distanza/calorie ignorate (nessun campo nel modello wellness, dichiarato). Errore italiano con strumenti provati; diagnostica chiavi-only resta attiva. Nomi reali degli strumenti benessere Garmin ignoti finché Filippo non riprova.
