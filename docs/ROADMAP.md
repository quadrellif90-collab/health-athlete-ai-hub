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
| P1-04 | Merge sync con cancellazioni e priorità fonte (A11) | Affidabilità dati | Alto / medio: rischio di resurrezioni o perdite | Test su casi: cancellato su Intervals non ricompare; fonte prioritaria dichiarata per campo | Revert; sync idempotente |
| P1-05 | Timezone atleta (A17) invece di Europe/Rome fisso server | Codice / prodotto | Medio / medio: tocca cron, date, finestre | Fuso per utente in profilo; cron e "oggi" coerenti; test date limite | Default Europe/Rome = comportamento attuale |
| P1-06 | Profilo default senza valori inventati per nuovi utenti | Prodotto / dati | Medio / medio: oggi `store.mjs` crea sesso M, 1990, 175 cm, 75 kg; BMR/target ne risentono; decisione prodotto su onboarding | Nuovo utente: valori assenti = "non disponibile" finché non compila; nessun target calcolato su dati finti | Revert; profili esistenti intatti |
| P1-07 | Target workout senza invenzioni (A14) | Prodotto / dati | Medio / medio: libreria con target %FTP ecc. è scelta di prodotto, non bug evidente | Target mostrati solo se derivati da profilo/libreria dichiarata; decisione Filippo registrata | Revert commit |
| P1-08 | Osservabilità minima: log strutturati, health con stato DB, Sentry attivo | Ops | Medio / basso: oggi log `console.*` liberi, `/api/health` non prova il DB, `SENTRY_DSN` non configurato | Log JSON con livello/contesto senza segreti; health distingue config/DB; Sentry solo se Filippo crea account free e inserisce DSN lui | Revert; env rimossa da Render |
| P1-09 | E2E browser demo-mode (login demo, tab, PUT stato) in CI | Test | Medio / medio: Playwright aggiunge dipendenze/peso CI | Suite headless senza credenziali reali, verde in CI, tempo CI accettabile | Rimuovere job CI |

## Wave P2 — Semplificazione / refactor / upgrade

| ID | Obiettivo | Ambito | Impatto / Rischio | DoD | Rollback |
|---|---|---|---|---|---|
| P2-01 | Spezzare `server.mjs` (~1950 righe) e `views-extra.tsx` (~2400) per dominio | Codice | Medio / medio: refactor ampio, solo a comportamento invariato | Moduli per dominio, test invariati verdi, nessuna route cambiata | Revert per commit atomici |
| P2-02 | Lint + formattazione coerenti (oggi assenti) | Codice / CI | Basso / basso: nuove dev-deps da valutare gratis | `npm run lint` in CI verde senza riscrivere il repo | Rimuovere script/job |
| P2-03 | Font self-hosted o system font (oggi Google Fonts esterni, CSP li consente) | Performance / privacy | Basso / basso: niente richieste terze, offline PWA migliore | Nessuna richiesta a fonts.googleapis/gstatic; resa visiva verificata | Revert index.html/CSS/CSP |
| P2-04 | Compressione gzip asset statici + ETag | Performance | Basso / basso | Asset serviti compressi con `Vary: Accept-Encoding`; test HTTP demo | Revert commit |
| P2-05 | Documenti storici GAP/plans: archiviare o marcare obsoleti | Pulizia docs | Basso / basso: `docs/GAP-*.md`, `PIANO-GAP.md`, `plans/freemilk-*` pre-Render | Ogni doc storico marcato con data/stato o spostato in `docs/archive/`; link HANDOFF aggiornati | Revert commit |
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
