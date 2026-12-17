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

## Riscontro live Nhost (sola lettura)
- Il Database Browser elenca le tabelle applicative attese, inclusa `user_state`.
- La tabella pubblica `app_schema_migrations` mostra `0001_init`; non è la migration history interna di Nhost e non prova che la migrazione versionata di questo repository sia stata applicata.
- La documentazione dello schema nel GraphQL Playground mostra solo i 17 tipi built-in di Auth/Storage: le tabelle applicative non sono attualmente esposte nel GraphQL API, quindi metadata e permessi Hasura non risultano applicati/verificati.
- La pagina GraphQL Metadata riporta “All metadata is consistent”; questo non prova che le tabelle applicative siano tracciate, perché non compaiono nello schema esposto.

## Verifiche ancora necessarie prima di dati personali o di chiudere PostgreSQL pubblico
1. Inserire `NHOST_GRAPHQL_ADMIN_SECRET` e `TOKEN_ENCRYPTION_KEY` nell'ambiente server FreeMilk, mai in chat.
2. Riconciliare le tabelle già presenti con la migrazione versionata `nhost/migrations/default/1767225600000_create_app_schema/up.sql`; applicare i metadata in `nhost/metadata/` e verificare che le tabelle applicative appaiano nel GraphQL API e che il ruolo `user` abbia i filtri per proprietario, senza accesso alle colonne cifrate.
3. Verificare OAuth end-to-end e CRUD con due account di test; provare esplicitamente che un account non legge o modifica `user_state`, integrazioni, provider AI, chat o profilo dell'altro.
4. Verificare coach/team con link revocati, scope vuoti e scope selettivi. La tabella `user_state` è privata al proprietario; il server filtra gli scope dopo il controllo del link.
5. Cancellazione completa account ancora bloccata: la documentazione Auth Nhost non espone un endpoint di self-delete e la reference OpenAPI corrente non contiene una route DELETE per l'utente (`https://docs.nhost.io/reference/auth`; router generato upstream: `https://github.com/nhost/nhost/blob/main/services/auth/go/api/server.gen.go`). Non indovinare endpoint non documentati né cancellare direttamente `auth.users`; `/api/account` ora fallisce in modo esplicito (501) senza cancellare dati o terminare la sessione. Riprendere solo quando Nhost documenta un percorso supportato e verificabile.
6. Solo dopo aver verificato i punti precedenti e aver ricifrato i segreti legacy, rimuovere le vecchie URL DB dalle chiavi server e disattivare `Public access` in Nhost; quindi verificare di nuovo l'app e i job.

## Limiti
La configurazione live Nhost, OAuth, metadata applicati, isolamento cross-account e job non sono verificabili da questo repository senza accesso autenticato al progetto. Nessun dato personale reale va inserito prima del completamento delle verifiche.
