# Piano di prodotto: sviluppo prima in FreeMilk, migrazione solo a prodotto verificato

Stato: proposta di pianificazione; nessun servizio esterno è stato creato o modificato.

## Obiettivo

Completare e provare la versione funzionale di Health Athlete AI Hub nel repository e nel preview privato FreeMilk, usando esclusivamente dati sintetici e servizi simulati. Solo dopo aver superato i criteri di accettazione locali, scegliere insieme il backend e l’hosting, creare le risorse necessarie e migrare l’intero sito funzionante con autenticazione e persistenza reali.

## Regole di progetto

- Nessun nuovo progetto o servizio Nhost, Firebase, Render o altro host durante le fasi locali.
- Nessun dato reale di atleti; per le prove usare fixture sintetiche e account demo separati.
- Le chiamate esterne a Intervals.icu, Open Food Facts, Open-Meteo, email e AI devono essere simulabili. Il demo non deve richiedere credenziali né inviare email o scrivere su calendari reali.
- La modalità demo deve essere esplicita e fallire chiusa su un deployment pubblico. Deve mostrare che i dati sono fittizi e temporanei.
- Prima di un futuro provisioning verranno scelti e approvati provider, costi/limiti, regione, dominio e procedura di rollback. Se non esiste un’opzione gratuita compatibile con il vincolo già presente nei documenti, fermarsi e chiedere.
- Assunzione per questo piano: il preview privato di FreeMilk è consentito per la verifica interattiva; non equivale a creare un account su un host di terze parti o a pubblicare il sito. Run usa comunque un runtime preview remoto di FreeMilk. Se per “qui” si intende anche niente preview remoto FreeMilk, la verifica interattiva dovrà essere rinviata.

## Mappa delle capacità

| Modulo | Responsabilità | Dipende da |
|---|---|---|
| `local-workspace` | Avvio del sito senza backend esterno, account demo sintetici, store in memoria isolato e resettable | — |
| `training-sync` | Cronologia dei sync, risultati per risorsa, retry idempotente e dati Intervals simulati durante lo sviluppo | `local-workspace` |
| `nutrition-library` | Ricette personali con ingredienti, porzioni, macro/micro e riuso nel diario | `local-workspace` |
| `recovery-checkin` | Check-in soggettivo e tendenze con provenienza misurata/manuale/stimata | `local-workspace` |
| `training-comparison` | Confronto intervallo per intervallo tra workout pianificato e stream registrato | `local-workspace`, fixture degli stream |
| `training-alerts` | Preferenze opt-in, recap/promemoria e registro di consegna simulato | `local-workspace` |
| `private-accounts` | Autenticazione reale, persistenza remota e isolamento per proprietario | Accettazione locale, scelta e approvazione del provider |

Ordine: `local-workspace` → feature di sync, ricette, recupero, confronto e notifiche (una per milestone) → `private-accounts` e migrazione integrale.

## Stato attuale rilevato nel repository

- Il prodotto ha già una SPA React/Vite, un server Node 22 e un Dockerfile. L’interfaccia comprende Oggi, Allenamento, Nutrizione, Corpo, Coach, Integrazioni e Squadra.
- Sono già presenti, almeno in forma base, diario e ricerca alimenti/barcode, stima TDEE, builder e libreria workout, calendario, confronto settimanale piano/fatto, analisi stream, forza, coach, team, export, meteo e sync Intervals.icu.
- L’analisi piano/fatto attuale confronta soprattutto durata e carico per giorno; la comparazione dei singoli passi con gli stream non è ancora equivalente al ticket dettagliato.
- Il recupero mostra già alcuni aggregati (HRV, sonno e peso), ma non offre il check-in giornaliero richiesto per fatica/indolenzimento/stress/umore né tutte le finestre 7/28/42 giorni.
- Il sync manuale e il merge per identificativo esistono; il server scrive alcuni record `sync_runs`, ma manca una schermata di cronologia e un retry completo per singola esecuzione.
- Ricette riutilizzabili e notifiche di allenamento con opt-in/stato invio non risultano implementate.
- Il progetto Nhost è stato eliminato dall’utente. Il codice continua a dipendere da Nhost, contiene il vecchio subdomain come fallback e abilita il login demo solo fuori da `NODE_ENV=production`; senza Nhost il preview non offre oggi una modalità demo completa. Il file `server/store.mjs` contiene uno store demo in memoria con tre ruoli, utile come base ma non persistente dopo il riavvio del processo.
- L’accesso dati è ancora accoppiato alle query Hasura in `server/store.mjs` e al client `server/nhost-graphql.mjs`. La migrazione futura dovrà introdurre un confine Auth/Store stabile, non solo cambiare URL.
- I comandi di verifica documentati sono `npm test`, `npm run check` e `cd web && npm run build`. Il Dockerfile esegue già i test server e la build web. GitHub Actions era bloccato da un problema di billing; durante lo sviluppo si userà il build privato FreeMilk se approvato.

## Fasi e gate

### 0. Mettere in sicurezza lo stato Nhost dismesso

1. Rimuovere dal key manager FreeMilk i valori Nhost registrati prima di riprendere test o build che possano riceverli. L’inventario precedente mostrava `DATABASE_URL`, `NHOST_DB_URL` e `NHOST_GRAPHQL_ADMIN_SECRET`, oltre a `TOKEN_ENCRYPTION_KEY` e `TOKEN_ENCRYPTION_KEY_OVERRIDE`; queste ultime sono chiavi di cifratura dell’app, non credenziali Nhost in senso stretto. `CRON_SECRET` non risultava inserita.
2. La chat non espone un’operazione di cancellazione del key registry: la rimozione va fatta dall’utente nelle impostazioni delle chiavi FreeMilk. Eliminare le chiavi di cifratura interrompe sessioni e cifratura dei token fino alla loro successiva configurazione.
3. Non modificare servizi Render collegati ad altri repository. Nel repository non è stato trovato un file `.env`.
4. Considerare il vecchio piano Nhost come storico; non tentare di riconnettersi al progetto cancellato. Nessuna migrazione di dati Nhost è pianificata senza un backup fornito e una richiesta esplicita.

Gate: i valori Nhost non sono più registrati nel progetto FreeMilk; nessuna chiave reale viene copiata in chat, nel codice o nei fixture.

### 1. Rendere il prodotto provabile nel preview privato FreeMilk

- Separare le porte di autenticazione e persistenza dalle regole di dominio; fornire un adapter demo in memoria e mantenere le implementazioni provider-specific dietro il confine esistente finché non si decide la migrazione.
- Abilitare nel solo preview privato una modalità demo esplicita, con ruoli atleta/coach/squadra e dataset sintetici già pronti; tutte le sezioni principali devono essere navigabili e le modifiche devono sopravvivere al refresh finché resta attivo lo stesso processo.
- Rendere visibile la natura sintetica dei dati e offrire un reset. Documentare che un riavvio o un nuovo deploy azzera lo store in memoria.
- Simulare le integrazioni e impedire in demo chiamate che scrivano su account reali o inviino email. Per i provider di sola lettura usare fixture o adapter mock.
- Aggiungere test che dimostrino che i profili e lo stato di due utenti sintetici non si contaminano e che la demo non si attiva sul deployment pubblico.

Gate: preview avviabile senza variabili Nhost o segreti; si possono provare le schermate e salvare/ricaricare dati sintetici; nessuna richiesta esterna con credenziali reali; modalità demo non disponibile sul target pubblico.

### 2. Completare le capacità già in roadmap

Seguire le milestone esistenti, aggiornate per distinguere ciò che è già presente dai gap effettivi:

1. **Sync e retry** — mostrare esecuzioni manuali e pianificate, range, orari, conteggi per risorsa ed errori; retry senza duplicati. Verificare con risposte Intervals simulate. Tenere invio e scheduling reali spenti nel demo.
2. **Ricette** — creare, modificare e riusare ricette da alimenti della ricerca o della libreria personale; quantità, porzioni, calcolo per porzione e aggiunta al diario con fonte preservata.
3. **Check-in di recupero** — fatica, indolenzimento, stress e umore; grafici 7/28/42 giorni per sonno, HRV e FC a riposo; distinguere valori misurati, inseriti manualmente e stimati.
4. **Notifiche di allenamento** — opt-in revocabile, recap settimanale e promemoria/alert richiesti, con esito visibile. Nel preview usare una casella/outbox simulata e non inviare email.
5. **Confronto dei passi** — estendere il confronto giornaliero già presente usando workout strutturati e stream disponibili; mostrare intervalli completati/parziali/mancati e differenze di potenza, passo e FC; mostrare deriva/decoupling solo se i dati lo supportano.

Per ogni milestone: testare i calcoli e le autorizzazioni, usare dati sintetici, eseguire `npm run check`, `npm test` e la build web; il build Docker del preview è un’ulteriore verifica, non sostituisce i test funzionali. Nessuna milestone autorizza provisioning o pubblicazione esterna.

### 3. Gate di accettazione del prodotto locale

- Percorrere tutti i sette moduli della UI da un profilo demo e provare creazione, modifica, rimozione, refresh e reset dei dati previsti.
- Verificare demo atleta/coach/squadra e autorizzazioni/consensi con due identità sintetiche; provare accessi non autorizzati, scope vuoti, scope selettivi e revoca.
- Verificare retry idempotente, ricette e macro, trend e provenienza, comparazione con stream mancanti, opt-in/out e outbox email simulata.
- Controllare mobile, accessibilità di base, messaggi di errore, nessun segreto nel browser/log e assenza di richieste provider nella modalità offline/mock.
- Congelare una versione di riferimento e registrare test, limiti noti e fixture usate. Nessun dato reale è necessario per dichiarare superato questo gate.

### 4. Scegliere e migrare l’intero sito — non in questa fase

Solo dopo il gate precedente:

1. Confrontare le alternative aggiornate per auth, database, hosting, scheduler/email, costo totale, quota gratuita, regione UE, export, cancellazione, backup, lock-in e modalità di test; verificare le documentazioni ufficiali quando si sceglie una piattaforma.
2. Far approvare all’utente provider, piano/costi, domini/redirect OAuth e creazione delle risorse. Non creare nulla online senza tale approvazione.
3. Creare un ambiente staging distinto dalla produzione e portare l’intera app (frontend, API, schema, store, job e configurazione) dietro gli adapter. Mantenere segreti server-side e separati per ambiente.
4. Applicare schema e permessi da migrazioni versionate; testare Google OAuth e CRUD/isolation con due account usa-e-getta e dati sintetici. Non usare l’account personale né dati reali.
5. Prima del go-live verificare export/import, cancellazione account, backup/restore, rate-limit, cookie/sessioni, log senza PII, rollback e assenza di segreti nel client. Promuovere la stessa release completa solo dopo il consenso finale; mantenere un percorso di rollback.

Il progetto Nhost cancellato non è una sorgente disponibile per migrare dati. Il percorso atteso è un avvio pulito, salvo che l’utente fornisca esplicitamente un backup da recuperare.

## Decisioni ancora aperte

- Confermare che il preview privato FreeMilk è accettabile come ambiente di prova, pur essendo eseguito su infrastruttura FreeMilk.
- Confermare se il vincolo “tutto gratuito” resta inderogabile anche per la fase finale. È l’assunzione predefinita perché compare nei documenti del prodotto.
- Scegliere il provider solo al gate finale; questa scelta non blocca il lavoro locale.
- La persistenza demo è deliberatamente effimera tra riavvii/deploy. Una modalità locale durevole/offline richiederebbe una scelta separata e non è inclusa in questa proposta.

## Prossima approvazione richiesta

Rivedere la mappa delle capacità, l’assunzione sul preview FreeMilk e il comportamento demo effimero. Dopo l’approvazione, implementare soltanto la prima milestone locale; non iniziare la migrazione o la creazione di servizi esterni.
