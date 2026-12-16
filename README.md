# Siviglino Cycling

Plancia personale di allenamento multi-sport, nutrizione e recupero: un solo atleta, tutti i dati in un posto, un coach AI che legge i numeri e propone — tu approvi.

**Vincolo: progetto completamente free** — nessun abbonamento (Supporter escluso), solo piani gratuiti e API key personale.

## Cos'è

Non è un'app di club né un social. È il cruscotto del singolo atleta:

- check-in del mattino: sonno, HRV, FC a riposo, forma, readiness, sessione di oggi
- allenamento di tutte le discipline (bici, corsa, nuoto, forza, cammino), non solo ciclismo
- diario alimentare, obiettivi calorie/macro, diete e periodizzazione dei carboidrati
- peso, composizione corporea, idratazione
- calendario e obiettivi, con i workout che finiscono su Garmin/Wahoo/Zwift
- un coach che legge gli stessi dati, con le regole salvate in Supabase

## Fonti e integrazioni

### Intervals.icu — spina dorsale allenamento e wellness

- API REST ufficiale, gratuita con API key personale: è la via del progetto (nessun Supporter). Base `https://intervals.icu/api/v1`, auth OAuth 2.0 o API key; webhook per attività, calendario e wellness; ogni utente può usare la propria API key.
- Il connettore MCP ufficiale resta aggiunto ma non lo usiamo: è gated sul piano FREE (serve il Supporter, 4 $/mese, https://mcp.intervals.icu/go/subscribe?src=mcp-gate).
- Aggrega più fornitori: HUAWEI Health (sync nativo: attività con GPS/FC/passo, passi, sonno e punteggio, FC a riposo, peso, grasso corporeo, pressione, VO2max, ciclo; fino a 1 anno di storico; workout pianificati inviati all'orologio), Garmin, Polar, Oura, Amazfit; Health Sync porta anche dati HUAWEI Health e Strava. I dati HUAWEI arrivano entro secondi. Nota: peso/grasso/pressione HUAWEI possono finire sul giorno prima se misurati prima delle 08:00 (confine giorno UTC) — normalizzare la data nel sync.
- Scrive: workout pianificati sul calendario (sincronizzati su Garmin/Wahoo/Zwift), note, wellness (calorie, carboidrati, proteine), soglie.
- Limiti: niente confronto passo-passo piano/fatto, split km/nuoto non ovunque, nutrizione solo per giornata (niente diario alimenti), attività provenienti da Strava con dati limitati (solo la data).

### Garmin via missingmcp — al posto della skill garmin-connect

- Hosted MCP: `https://missingmcp.com/garmin/mcp` (OAuth, gratuito, open source: garmin_mcp di Taxuspt + gateway missingmcp). Aggiunto a FreeMilk e già funzionante (login Garmin riuscito, unit system metric).
- 159 tool: attività, sonno (fasi e punteggio), HRV, Body Battery, stress, SpO2, respirazione, training readiness, training status/load, VO2max, race prediction, hill/endurance score, serie di forza, diario Garmin (ricerca alimenti, alimenti personalizzati, obiettivi, idratazione), peso/composizione, gear, dispositivi, corsi GPX, calendario, salute femminile; scrive workout e li programma sul calendario Garmin, logga cibo/peso/gear.
- Meglio della skill `garmin-connect` qui: la skill è uno script locale Bun con `GARMIN_EMAIL`/`GARMIN_PASSWORD` e MFA interattivo, solo lettura, e su FreeMilk non c'è shell/Bun; missingmcp è hosted, OAuth, legge e scrive. La skill resta l'alternativa locale/auditabile (o su GitHub Actions con Bun, gratis su repo pubblico) se non ci si fida del gateway.
- Rischi: accesso non ufficiale a Garmin Connect (termini d'uso Garmin, possibile sospensione, può smettere di funzionare), gateway gestito da una persona sola, dati in transito da lì, nessuna copia persistente (lettura on demand).
- Alternativa ufficiale: Garmin Connect Developer Program — Personal è read-only e la chiave non può essere condivisa con un servizio hosted; Starter ed Enterprise sono a pagamento; nessuno copre readiness/status/race prediction né il logging di cibo/peso. Il progetto resta completamente gratuito.

### Nutrizione — Nutrition MCP

- Diario pasti, ricerca alimenti, macro (fibre, zuccheri, grassi saturi, sodio, caffeina), obiettivi, piani pasto, acqua, peso, circonferenze, tendenze.
- Fonte unica per il cibo: non duplicare con il diario Garmin; il diario Garmin si legge solo se già usato.

### Il resto

- Supabase (free tier): auth, Postgres, RLS, storage; sistema di verità dei dati della plancia (piani dieta, obiettivi, riepiloghi giornalieri, cache, note, sync run, regole del coach).
- Render (free tier): hosting della web app. Cron notturno e webhook via Supabase Edge Function + pg_cron (free) oppure GitHub Actions (gratis; minuti liberi su repo pubblico).
- Resend (free tier): recap settimanale, promemoria, avvisi.
- Sentry (free tier): errori e prestazioni.
- Nutrition MCP (gratuito): diario e obiettivi alimentari.
- Appwrite: non usato, duplica Supabase. Context7: solo documentazione in sviluppo.

## Architettura

- **App**: Node 22 senza dipendenze (`server.mjs`) + SPA statica in `public/` (Oggi, Allenamento, Nutrizione, Corpo, Coach, Integrazioni). Dockerfile su Render, tutto free.
- **Persistenza**: Supabase (free tier) con RLS. Tabella `sc_state` (una riga JSONB per workspace, accesso con header `x-workspace-key`); il file SQL è `supabase/migrations/0001_sc_state.sql`. Se la tabella non è ancora applicata, la plancia salva in localStorage e il cloud resta spento.
- **Sync allenamento**: route `/api/sync` del server (zero dipendenze) chiama `https://intervals.icu/api/v1` con la API key personale dell'utente e normalizza wellness, attività e calendario (90 giorni wellness, 60 attività, calendario da -14 a +30 giorni). L'auto-sync parte se i dati hanno più di 4 ore. Un cron notturno opzionale si può aggiungere con Supabase pg_cron/Edge Function o GitHub Actions, gratis.
- **Nutrizione**: l'app ha diario pasti, acqua, obiettivi e diete in `state.nutrition` e `state.diet`, salvati in Supabase; il coach in chat può usare Nutrition MCP e Garmin MCP per il cibo. La plancia calcola il target kcal/macro dal metabolismo basale, passi e carico di allenamento (carboidrati più alti nei giorni duri).
- **Coach**: la chat FreeMilk usa Garmin (missingmcp), Nutrition MCP e Supabase MCP. La plancia genera un riepilogo da copiare e salva le regole in `sc_state`; l'Intervals MCP Connector resta aggiunto ma gated dal Supporter e non serve.
- **Segreti**: API key Intervals.icu, athlete ID, chiavi Supabase/Resend e service role solo lato server (env Render / Vault Supabase) o in localStorage per l'API key; mai in `sc_state`, mai nel cloud.

## Moduli della plancia

1. **Oggi** — sonno, HRV, FC a riposo, readiness/forma, Body Battery (Garmin MCP), carico della settimana, sessione di oggi, budget calorie/macro, idratazione, peso, nota "come mi sento".
2. **Allenamento** — settimana/mese/anno, carico e ore per sport, attività con intervalli e stream, calendario pianificato, libreria workout, piani, soglie e zone, best efforts, forza con serie/ripetizioni, disponibilità settimanale, test submax.
3. **Nutrizione e diete** — diario pasti, obiettivi kcal/macro, piani dieta (mantenimento, cut, massa, vegetariano, ecc.) con fasi, carboidrati periodizzati in base al carico pianificato (es. giorno più carbo prima di una seduta dura), idratazione, aderenza, andamento settimanale; per l'uscita: carbo/ora, acqua, recupero.
4. **Corpo** — peso, composizione corporea, circonferenze, tendenze, note.
5. **Coach** — domanda libera, check-in, revisione settimana, piani proposti (approvazione prima di scrivere sul calendario), salvataggio regole in Supabase.
6. **Integrazioni** — stato connessioni, ultima sincronizzazione, log dei sync, errori (Sentry), preferenze.

## Automazioni

- Cron notturno (Supabase pg_cron/Edge Function o GitHub Actions): sync Intervals.icu REST → Supabase; ricalcolo `daily_summary`; refresh cache allenamenti e wellness.
- Domenica sera: recap settimanale via Resend (carico, sonno, aderenza dieta, peso, cosa cambia la settimana dopo).
- Giorno prima di una seduta dura: target carboidrati più alto in plancia; il coach lo imposta in Nutrition MCP su richiesta.
- Readiness bassa: alert e proposta di alleggerire la seduta di oggi.
- Interpretazione degli allenamenti: i piani nascono come bozza, l'utente approva, poi vanno sul calendario Intervals.icu (e quindi su Garmin/Wahoo/Zwift).

## Roadmap a fette verticali

0. **Fondamenta** — Next.js su Render (free), schema Supabase (free) con RLS, impostazioni con API key Intervals.icu, primo sync notturno wellness/attività/calendario, Sentry (free).
1. **Oggi + Allenamento** — check-in, fitness/form, carico per sport, settimana, elenco attività, calendario.
2. **Nutrizione e diete** — diario e obiettivi (Nutrition MCP), piani dieta con fasi, peso/composizione, carboidrati periodizzati.
3. **Automazioni** — recap domenicale Resend, target del giorno, alert readiness, webhook Intervals.icu.
4. **Coach e Garmin** — regole in Supabase, piani settimana scrivibili sul calendario Intervals.icu via REST, Garmin MCP (missingmcp, già connesso) per Body Battery/readiness/sonno/forza, libreria workout.
5. **Extra** — manutenzione bici/gear, corsi, forza avanzata.

## Stato della prima build

- Plancia completa: Oggi, Allenamento, Nutrizione, Corpo, Coach, Integrazioni; grafici di carico, fitness/forma, peso, macro e barre settimanali.
- Sync Intervals.icu via REST con API key personale: wellness, attività e calendario; auto-sync oltre 4 ore; demo e export JSON.
- Integrazioni: Garmin MCP (missingmcp) collegato e funzionante in FreeMilk; Intervals.icu MCP Connector gated e non usato; Nutrition MCP usato dal coach in chat.
- Cloud: Supabase in modalità capability (workspace key); la migrazione `supabase/migrations/0001_sc_state.sql` non è stata applicata automaticamente, quindi per ora il cloud può restare spento e la plancia salva in locale.
- Da fare: cron notturno automatico, push dei piani workout su Intervals.icu, collegamento diretto del server a Nutrition MCP se servirà.
- Piano dei gap, benchmark con le migliori piattaforme e prossime fette: [docs/PIANO-GAP.md](docs/PIANO-GAP.md).
- Ricerca sulle opzioni MCP/integrazioni gratuite (Wellness Project, AI + Vitals, MissingMCP WHOOP, Open Food Facts, Open-Meteo, Delx, Open Wearables): [docs/MCP-FREE-OPZIONI.md](docs/MCP-FREE-OPZIONI.md).

## Decisioni aperte

- **Costo**: zero — API key Intervals.icu, Garmin MCP (missingmcp, già connesso), Nutrition MCP, Supabase/Render/Resend/Sentry free. L'Intervals MCP Connector resta gated; non si attiva il Supporter.
- **Fonte del cibo**: Nutrition MCP (già collegato) — una sola; Garmin food log solo opzionale se già usato.
- **Diete**: quali tipi e regole (cut/mantenimento/massa, vincoli alimentari, giorno lungo/riposo) — da definire con l'utente.
- **Cron gratuito**: Supabase pg_cron + Edge Function oppure GitHub Actions (se il repo è pubblico, gratis) — da scegliere in base a dove metti i segreti.
