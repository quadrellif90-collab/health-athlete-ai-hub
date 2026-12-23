# Siviglino Cycling — opzioni MCP e integrazioni gratuite

Ricerca del 16 dicembre 2026. Obiettivo: tutto free, collegabile a FreeMilk via MCP remoto, plugin o integrazione, senza abbonamenti obbligatori.

> **Aggiornamento successivo (2026-12-22, versione 1.2.0).** Questa ricerca è lo
> stato delle cose a dicembre; due premesse sono cambiate e vanno lette così:
> l'app **non gira più su FreeMilk** (produzione su Render,
> https://health-athlete-ai-hub.onrender.com, preview FreeMilk de-pubblicato) e il
> server **sa collegare server MCP con OAuth 2.1** (discovery RFC 9728/8414,
> registrazione dinamica, PKCE, refresh, token cifrato lato server) oltre che con
> token. Quindi le righe «non aggiungibile in FreeMilk» o «serve un client MCP con
> OAuth» descrivono il limite di allora, non quello attuale: oggi un server MCP
> remoto con OAuth si collega da Integrazioni → Server MCP. Restano validi i
> limiti dei singoli fornitori (piani, tetti di membri, servizi di terzi).

## Verdetto in una riga

La migliore opzione gratuita trovata è **Wellness Project MCP**: un server MCP remoto ospitato, OAuth, con piano Free Basic, 85 tool, 15 widget e 21 fonti salute/wearable (Apple Health via app iPhone, Garmin, WHOOP in rollout, Oura, Fitbit, Withings, Polar, Hevy, Cronometer, Intervals.icu...). Limite: 3 domande di analisi al giorno nel piano free; logging illimitato. Segue **AI + Vitals MCP** (gratis in beta, 1 tool, Apple Health/Oura, baseline 7 giorni contro 4 settimane). Per il resto: Open Food Facts e Open-Meteo si chiamano gratis dal nostro server, senza MCP.

## Server MCP remoti gratuiti o freemium

| Opzione | Prezzo | URL / trasporto | Auth | Cosa dà | Verdetto |
|---|---|---|---|---|---|
| **Wellness Project** | Free Basic; Pro 9,99 $/mese | `https://wellnessproject.ai/api/mcp`, MCP remoto | OAuth 2.1 con registrazione dinamica | 85 tool, 15 widget; logging workout/pasti/sonno/corpo; 8 coach; fonti: Apple Health, Health Connect, Fitbit, Oura, Withings, Polar, WHOOP, Wahoo, Hevy, Liftosaur, Lyfta, Gravl, Cronometer, Wyze, Suunto, Garmin Connect, COROS, Intervals.icu, Zepp/Amazfit, MacrosFirst; export/delete | **Migliore free**; aggiungibile subito; il prompt di aggiunta è scaduto, riprova da Integrazioni |
| **AI + Vitals** | Gratis durante la beta | `https://aiplusvitals.com/mcp`, MCP remoto | OAuth | 1 tool `get_health_data`: ultimi 7 giorni contro 4 settimane; fino a 90 giorni di righe; sonno, HRV, FC riposo, readiness, attività, ora di letto; Apple Health via app iPhone o Oura; sola lettura | **Ottimo secondo**, semplice; beta gratuita, il prezzo può cambiare |
| **WHOOP via MissingMCP** | Gratis | `https://missingmcp.com/whoop/mcp`, MCP remoto | OAuth WHOOP ufficiale (v2) | 8 tool: profilo, corpo, cicli, recovery, sonno, workout; sola lettura; nessuna password | **Gratis ma pieno**: tetto 100 utenti WHOOP, nuovi accessi fermi; da riprovare |
| **Garmin via MissingMCP** | Gratis | `https://missingmcp.com/garmin/mcp` | Login Garmin (OAuth-like) | 159 tool: attività, sonno, HRV, Body Battery, readiness, training status/load, VO2max, race prediction, forza, diario Garmin, peso, gear, corsi, calendario | **Già aggiunto e funzionante**; non ufficiale |
| **Health OS** | Prezzo non mostrato nella scheda | `https://os.health-os.app/mcp`, MCP remoto | Google sign-in | Oura + RescueTime + voci manuali; esperimenti N-of-1; scritture annullabili; dati su Google Cloud EU | Da verificare il prezzo; non dichiarato free |
| **ghurt** | Freemium: 30 domande/mese gratis; da 10 $/mese | MCP remoto | Garmin (password usata una volta), WHOOP/Oura OAuth | Garmin/Oura/WHOOP; sonno, HRV, recupero, carico; circa 10 tool | Non è "tutto free"; solo 30 domande/mese |
| **mcp.ai WHOOP** | 4,90 $/mese dopo 24 h o 10 chiamate | `https://api.mcp.ai/p_whoop` | OAuth WHOOP ufficiale | 7 tool: recovery, sleep, cycles, workouts, body, profile | A pagamento; salta |
| **Memory.fit Oura** | 9 $/mese dopo 7 giorni | MCP remoto | OAuth | Oura: sonno, readiness, resilienza | A pagamento; salta |
| **athletedata** | 9 $/mese o 69 $/anno dopo 7 giorni | `https://mcp.athletedata.health/mcp` | OAuth | Garmin, Apple Health, WHOOP, Hevy e altri | A pagamento; salta |
| **Strava MCP ufficiale** | Richiede abbonamento Strava | MCP remoto Strava | OAuth Strava | Sola lettura, solo abbonati | Non free; API Strava dal 2026 richiede abbonamento e vieta intermediari |
| **Intervals.icu MCP ufficiale** | Supporter 4 $/mese | `https://mcp.intervals.icu/mcp` | OAuth | 43 + 23 tool | Gated sul piano free; non serve: usiamo REST gratis con API key |
| **Runalyze MCP** | Probabile Supporter | Personale/MCP | OAuth/token | VO2max effettivo, previsioni gara, carico | Da verificare; la lettura dati richiede almeno Supporter |

## Server MCP locali, open source e gratuiti

| Opzione | Prezzo | Dove gira | Auth | Cosa dà | Verdetto |
|---|---|---|---|---|---|
| **Delx Wellness** | MIT, gratis | Locale (computer); 15 server | OAuth locale, token sul computer | WHOOP, Oura, Garmin, Strava, Fitbit, Withings, Apple Health, recupero, nutrizione, sonno | Free, ma non è remoto; non aggiungibile in FreeMilk senza self-host |
| **Open Wearables** | Free Core, open source | Self-hosted, MCP server | OAuth verso i fornitori | Apple Health, Health Connect, Garmin, Oura, Whoop, Polar, schema unico | Nessun endpoint remoto gratuito; si può mettere su Render (self-host) |
| **Rajskij/oura-mcp** | MIT, gratis | Docker/Node, locale o self-host | OAuth Oura; serve abbonamento Oura attivo (API 403 senza) | 10 tool: sonno, readiness, attività, stress, vitals, workout, tag, frequenza, profilo | Free software; richiede Oura attivo e self-host |
| **Google Health MCP / Google Health Fitbit MCP** | MIT, gratis; client OAuth Google free | Locale (npx) | Google OAuth | 8 o 5 tool: riepiloghi giornalieri/settimanali, punti dati, rollup; Fitbit/Pixel Watch | Free, ma locale; Google Health API v4 |
| **Ouramcp** | MIT, gratis | Locale | Oura OAuth | 8 tool: readiness, sonno, attività, frequenza, workout; demo sintetica | Free, ma locale e serve Oura |
| **Open Food Facts MCP** | Gratis, senza chiave API | Locale | Nessuna | 3M+ prodotti; ricerca, barcode, Nutri-Score, NOVA, ingredienti, contributi | Non serve MCP: il nostro server chiama l'API Open Food Facts gratis |
| **Open-Meteo MCP** | Gratis, senza chiave | Locale | Nessuna | Meteo, previsioni, qualità dell'aria | Non serve MCP: il nostro server chiama Open-Meteo gratis |
| **MCP.so collezione free** | Gratis | MCP remoti senza login | Nessuna | 44 server free, 8 endpoint remoti no-login; es. meteo demo `https://demo-weather.sidetrip.ai/mcp` | Utile per meteo/demo; da verificare |

## API gratuite che il nostro server può chiamare direttamente

| Fonte | Costo | Auth | Cosa dà | Uso in Siviglino |
|---|---|---|---|---|
| **Intervals.icu REST** | Gratis | API key personale o OAuth | Attività, wellness, calendario, best efforts, power curve, soglie | Spina dorsale già attiva |
| **Open Food Facts** | Gratis | Nessuna | Cibo, barcode, per 100 g, Nutri-Score, NOVA, micro | Ricerca cibo e barcode, senza MCP |
| **Open-Meteo** | Gratis non commerciale | Nessuna | Meteo, pioggia, vento, temperatura, qualità aria | Meteo di uscite e gare |
| **USDA FoodData Central** | Gratis con API key | API key free | Alimenti USA, micronutrienti | Seconda fonte cibo |
| **Oura API v2** | App OAuth gratis; serve abbonamento Oura attivo | OAuth | Sonno, readiness, attività, FC, workout, SpO2 | Solo se hai Oura; alternativa locale o Wellness Project |
| **WHOOP API v2** | App sviluppatore gratis; serve abbonamento WHOOP | OAuth | Recovery, sleep, strain, workout | Alternativa a MissingMCP WHOOP |
| **Withings API** | App sviluppatore gratis | OAuth | Peso, composizione corporea, sonno, pressione, attività | Peso e pressione diretti |
| **Polar AccessLink** | Gratis | OAuth | Esercizio, sonno, attività giornaliera | Alternativa via Intervals |
| **Fitbit Web API** | Gratis | OAuth | Sonno, attività, frequenza, peso | Alternativa via Google Health v4 |
| **Garmin Developer Program** | Personal gratis, read-only | API key personale | Attività e riepiloghi salute di base; niente readiness/status/race prediction | Non condivisibile con servizio hosted; meglio Garmin → Intervals |
| **Strava API** | Richiede abbonamento Strava | OAuth | Attività | Non free; dati limitati via Intervals |
| **Runalyze API** | Probabile Supporter | Token personale | Attività, VO2max effettivo, previsioni | Non free |
| **Apple Health / Health Connect** | Nessuna API web | — | — | Nessuna API web: Wellness Project, AI + Vitals o Health Sync; Health Connect è solo Android |

## Cosa aggiungere adesso e cosa no

**Aggiungerei subito, gratis:**
- **Wellness Project MCP** (`https://wellnessproject.ai/api/mcp`): è l'unico server remoto free che copre Apple Health, Garmin, Oura, WHOOP, Fitbit, Withings, Polar, Hevy, Cronometer, Intervals.icu; 85 tool. Da Integrazioni: Aggiungi MCP Server, incolla l'URL, accedi/ autorizza; se il prompt scade, riprova.
- **AI + Vitals MCP** (`https://aiplusvitals.com/mcp`): gratis in beta, un solo tool, utile per il check-in recupero; OAuth.
- **Open Food Facts + Open-Meteo** nel server: nessuna chiave, nessun MCP, nessun costo; chiudono database cibo, barcode, meteo e qualità dell'aria.
- **MissingMCP WHOOP**: gratis, ma 100 posti pieni; riprova quando si libera.
- **MissingMCP Garmin**: già aggiunto e funzionante.

**Non aggiungerei per il vincolo free:**
- Strava MCP (abbonamento e restrizioni), athletedata, mcp.ai WHOOP, Memory.fit Oura, ghurt oltre le 30 domande, Runalyze Supporter, WKO5, TrainingPeaks coach.
- Health OS: prezzo non dichiarato; verificare prima.
- Niente app nativa iOS: l'App Store costa 99 $/anno; PWA.

**Da self-hostare solo se serve davvero:**
- Open Wearables (Core free) su Render/Docker, oppure Delx Wellness/Google Health/Ouramcp/Rajskij in locale; sono free ma richiedono un computer o un server e OAuth interattivo; non sono aggiungibili come MCP remoto in FreeMilk.

## Attenzione: Wellness Project è anche un concorrente

Wellness Project fa logging, 8 coach, 21 fonti e analisi; gratis. Il nostro valore resta: builder allenamenti, piani e piano/fatto, carico Intervals, carboidrati legati al carico, plancia multi-sport, export e open source. Tradeoff:
- Se usiamo Wellness Project per il logging e i wearable, il diario nativo della plancia diventa la seconda fonte: scegliere una sola fonte per i grafici.
- Consiglio: Wellness Project come **ponte salute/wearable nella chat**; Siviglino come **plancia di pianificazione, dieta e analisi allenamento**; il server di Siviglino continua a leggere Intervals REST e a salvare in Supabase i propri piani/regole.
- Non rendere Wellness Project una dipendenza obbligatoria: può cambiare prezzo, limiti o fonti; l'app deve restare autonoma con Intervals + localStorage/Supabase + Open Food Facts/Open-Meteo.

## Priorità dei gap (aggiornata)

1. **P0 — cibo e barcode**: Open Food Facts diretto; porzioni, micro, ricette; chiude il gap MacroFactor/Cronometer senza abbonamento.
2. **P0 — cloud e cron**: tabelle Nhost presenti ma non esposte nel GraphQL API; metadata e permessi Hasura ancora da applicare/verificare; sync incrementale; cron (`POST /api/cron`); Resend; Sentry; test.
3. **P0 — spesa adattiva**: trend peso + diario + check-in settimanale; etichetta "stima".
4. **P0 — builder, piani e piano/fatto**: resta il gap principale con TrainingPeaks; push su Intervals; stream REST per il confronto.
5. **P1 — recupero**: Wellness Project/AI + Vitals/Garmin MCP per sonno, HRV, readiness, Body Battery; check-in manuale; malattia/infortunio.
6. **P1 — VO2max effettivo e race prediction**: calcolo nostro da passo/FC e best efforts; Runalyze non è free.
7. **P1 — meteo**: Open-Meteo diretto; qualità aria; piano intorno al meteo.
8. **P2 — self-host**: Open Wearables; Oura/WHOOP/Withings/Polar/Fitbit OAuth diretti se serve; non nella prima passata.

## Fonti

- Wellness Project: https://wellnessproject.ai/integrations/claude , https://wellnessproject.ai/pricing , https://github.com/turnnoblindeye/wellness-project-mcp
- AI + Vitals: https://ai-powered.com/mcp/ai-vitals
- Health OS: https://ai-powered.com/mcp/health-os
- WHOOP MissingMCP: https://missingmcp.com/whoop
- Garmin MissingMCP: https://missingmcp.com/garmin
- Delx Wellness: https://wellness.delx.ai , https://github.com/davidmosiah/delx-wellness
- Open Wearables: https://openwearables.io
- Oura MCP: https://github.com/Rajskij/oura-mcp
- Google Health/Fitbit MCP: https://ai-powered.com/mcp/google-health-mcp , https://ai-powered.com/mcp/google-health-fitbit-mcp
- Open Food Facts: https://world.openfoodfacts.org , https://openfoodfacts.github.io
- Open-Meteo: https://open-meteo.com
- MCP.so free: https://mcp.so/collections/free-mcp-servers
- Strava API 2026: https://www.strava.com , https://communityhub.strava.com
- Runalyze: https://runalyze.com/features/mcp
