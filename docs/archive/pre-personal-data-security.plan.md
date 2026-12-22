# Migrazione Nhost GraphQL prima dei dati personali

## Obiettivo
Spostare tutte le API applicative dal collegamento PostgreSQL diretto a Nhost GraphQL, usare il JWT Nhost e i permessi Hasura per le operazioni personali e mantenere disattivato l'accesso PostgreSQL pubblico solo dopo verifica end-to-end. Non inserire dati personali reali durante la migrazione.

## Modifiche locali in questa passata
- Le operazioni di storage dell'app usano GraphQL Nhost; le richieste normali portano il JWT dell'utente, isolato per richiesta tramite `AsyncLocalStorage`.
- Le tabelle personali hanno permessi Hasura con filtro `X-Hasura-User-Id`; il ruolo `user` non può leggere le credenziali provider cifrate. Il server le recupera e aggiorna tramite segreto admin con filtro esplicito `user_id`; i dati cross-account di team/coach e i processi di sistema restano server-side, mai nel browser.
- Migrazione SQL e metadata sono in formato Nhost versionato; il server non applica più SQL all'avvio.
- `DATABASE_URL` e `NHOST_DB_URL` non sono usate per connettere l'app: mantenerne una solo temporaneamente per decifrare integrazioni già cifrate con la vecchia derivazione, finché non saranno ricifrate con `TOKEN_ENCRYPTION_KEY`.
- Il join di una squadra non restituisce più il codice invito riutilizzabile; query e output evitano di esporlo ai membri invitati.
- La lista provider AI legge `encrypted_api_key` solo lato server con segreto admin e filtro esplicito `user_id`, compatibile con i permessi Hasura che escludono il campo dal ruolo `user`.

## Verifica live Nhost
- Le 22 tabelle applicative esistenti sono state confrontate con la migrazione versionata: colonne e vincoli PK/FK/UNIQUE corrispondono ai riscontri precedenti; tutti i 9 indici secondari dichiarati dalla migrazione sono presenti. La query dei conteggi non ha trovato righe applicative nelle 21 tabelle diverse da `profiles`; non sono stati inseriti dati di test o dati personali.
- `public.app_schema_migrations` contiene `0001_init`, ma non è la migration history interna di Nhost e non prova che la migrazione versionata sia stata registrata da Nhost. Non è stato rieseguito SQL su tabelle già esistenti e riconciliate.
- Il backup metadata Nhost v3 (resource version 88) conteneva 17 tabelle Auth/Storage e nessuna tabella applicativa. I metadata versionati sono stati importati preservando il backup e aggiungendo tutte le 22 tabelle pubbliche. Nhost ha confermato l'import e “All metadata is consistent”.
- Il ruolo `user` espone query e mutazioni applicative; la ricerca dello schema live non trova `delete_profiles`. I permessi importati applicano il filtro/preset `X-Hasura-User-Id` alle scritture personali e non espongono le colonne cifrate. L'isolamento con JWT reali di due utenti resta da provare.
- Google è abilitato in Nhost e i campi Client ID/Secret risultano popolati (i valori non sono stati letti); l'URL di redirect consentito configurato è `https://siviglino-cycling-xcwd--preview.freemilk.app/auth/callback`. La validità end-to-end non è ancora stata verificata.
- PostgreSQL Public access è rimasto abilitato e non è stato modificato.

## Verifiche ancora necessarie prima di chiudere il ticket o disattivare PostgreSQL pubblico
1. `NHOST_GRAPHQL_ADMIN_SECRET` e `TOKEN_ENCRYPTION_KEY_OVERRIDE` sono state riconosciute dal preview: `/api/config` riporta `backendReady`, `adminReady`, `encryption.configured` e `authReady` a `true`. L'alias di sostituzione viene preferito alla vecchia chiave bloccata.
2. Verificare Google OAuth end-to-end e CRUD di profilo e dati di allenamento con due account Google usa-e-getta. Provare esplicitamente che ciascun account non legge né modifica il profilo o lo stato dell'altro. Non usare dati reali.
3. Verificare coach/team con link revocati, scope vuoti e scope selettivi. La tabella `user_state` è privata al proprietario; il server filtra gli scope dopo il controllo del link.
4. Cancellazione completa account ancora bloccata: la documentazione Auth Nhost non espone un endpoint di self-delete e la reference OpenAPI corrente non contiene una route DELETE per l'utente (`https://docs.nhost.io/reference/auth`; router generato upstream: `https://github.com/nhost/nhost/blob/main/services/auth/go/api/server.gen.go`). Non indovinare endpoint non documentati né cancellare direttamente `auth.users`; `/api/account` ora fallisce in modo esplicito (501) senza cancellare dati o terminare la sessione. Riprendere solo quando Nhost documenta un percorso supportato e verificabile.
5. Solo dopo aver completato i test e ricifrato eventuali segreti legacy, rimuovere le vecchie URL DB dalle chiavi server e disattivare `Public access` in Nhost; quindi verificare di nuovo l'app e i job.

## Limiti
La migrazione di schema e i metadata sono stati riconciliati. Il preview riporta `authReady: true`. Il precedente 403 same-origin era dovuto al confronto con l'host interno dietro proxy; ora l'origine inoltrata è accettata solo se corrisponde a `Origin`, ha un singolo host/protocollo validi e `Sec-Fetch-Site` è `same-origin`. I test di regressione passano nel build del preview. Da `/api/config`, senza visitare l'app autenticata o leggere profili, il `POST /api/auth/logout` ha restituito HTTP 200 (`{"ok":true}`) e ha cancellato il cookie di sessione dell'app. Nessun dato del profilo Google o di allenamento è stato letto in questa verifica. Un precedente tentativo OAuth aveva usato l'account Google personale già autenticato e potrebbe aver creato/aggiornato il profilo minimo; nessun dato di allenamento è stato inserito. OAuth Google end-to-end e isolamento cross-account restano da verificare con due account usa-e-getta, non disponibili al momento. PostgreSQL Public access resta abilitato; non usare dati reali per i test.
