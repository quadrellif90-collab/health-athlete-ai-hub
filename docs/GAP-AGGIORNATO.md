# Health Athlete AI Hub — dove siamo (aggiornato)

Confronto con il top del mercato e con **The Athlete's FoodCoach** (riferimento diretto sul lato nutrizione).
Vincolo: tutto free.

## Confronto con The Athlete's FoodCoach

| Funzione FoodCoach | Noi | Nota |
|---|---|---|
| Piano pasti giornaliero che si adatta ad allenamento e obiettivi | Sì: `buildMealPlan` + `dailyPlan` da carico, obiettivo, fase e diario | Stima dichiarata, non piano certificato |
| Ricalcolo dei pasti rimanenti su ciò che hai già mangiato | Sì: `remaining` + pasti non registrati riscalati | Test in `tests/fueling.test.mjs` |
| Database cibo ampio (3M+ qualità verificata) | Parziale: Open Food Facts + libreria interna | Nessuna chiave, nessun costo |
| 1500+ ricette | No | P2 |
| Carb loading e strategia giorno gara | Sì: `raceStrategy` (carico 48 h, colazione, gare, recupero) | |
| Fueling attorno all'allenamento (prima/durante/dopo) | Sì: `aroundTraining` (g/h, ml/h, sodio, gel) | |
| Focus plan e sfide con medaglie | Sì: `FOCUS_PLANS` + `focusProgress` (4 piani, passi spuntabili) | Nessun sistema di medaglie |
| FoodCoach AI 24/7 | Sì: coach locale senza chiave o BYOK | Nessun umano certificato |
| Sync con Strava, Garmin, Wahoo, TrainingPeaks, Join | Intervals.icu (che a sua volta riceve da Garmin/Wahoo/Zwift) | Sync diretto solo Intervals |
| Log pasti con scala automatica | Sì: porzioni in grammi, micro scalati | |
| Supporto più sport | Sì: bici, corsa, nuoto, forza, cammino | |
| Piano per coach certificato | Parziale: coach umano con consenso e scope | Nessuna certificazione |

## Confronto con il top (TrainingPeaks, Intervals, MacroFactor, Runalyze, WHOOP/Oura, WKO5)

| Area | Noi |
|---|---|
| Carico e forma | CTL/ATL/forma da Intervals, carico per sport, barre 7 giorni |
| Wellness | sonno, HRV, FC a riposo, readiness (Intervals o stima) |
| Recupero | baseline HRV 28 g + z-score, sonno medio 7 g, trend peso EMA |
| Nutrizione | diario, porzioni in grammi, micro, target legato al carico |
| Spesa energetica | stima TDEE da assunzioni + variazione peso (14 g), check-in ±300 kcal |
| Obiettivo e macro | goal (performance/mantenimento/cut/massa), g/kg proteine e grassi, acqua, fase |
| Cibo | Open Food Facts + libreria interna come fallback |
| Coach | chat locale o BYOK, coach umano con consenso, squadre, regole strutturate |
| Piano contro fatto | **Fatto**: settimana con stato fatto/parziale/mancato/oltre, deriva aerobica |
| Builder allenamenti | **Fatto**: passi, ripetute, target %FTP/LTHR/passo/RPE, carico stimato, libreria, push approvato |
| Analisi potenza/passo | **Fatto**: best effort, curva potenza, CP/W′, decoupling, efficienza |
| VO2max e previsioni | **Fatto**: stima da W/kg o da passo (Daniels), previsioni Riegel |
| Forza | **Fatto**: serie, ripetizioni, carico, RPE, volume, progressione, e1RM |
| Gear e manutenzione | **Fatto**: km da attività (anche `gear` di Intervals), tagliandi, usura |
| Meteo | **Fatto**: widget in Oggi con geolocalizzazione, pioggia/vento |
| Calendario editabile | **Fatto**: crea/elimina eventi, gare A/B/C, malattia/infortunio/ferie, disponibilità |
| Coach strutturato | **Fatto**: 6 regole, proposta settimana → anteprima → approvazione → push |
| Provenienza dei dati | Etichette per fonte (Intervals, stream, stima, libreria interna, manuale) |
| MCP | 8 strumenti read-only: oggi, settimana, attività, pasti, piano, piano settimanale, analisi, forza |
| Qualità | `npm test` (node:test) su analisi, fueling, planning, forza e flusso; CI; Sentry via `/api/client-error`; PWA manifest/icona/service worker |

## Cosa manca ancora (P2)

- ricette e piani alimentari pronti, diete salvate e condivisibili;
- import FIT/GPX/TCX e CSV cibo; backup/ripristino; notifiche push; passcode; offline dei dati;
- storico pianificato a lungo termine (periodizzazione) e taper automatico su gara A;
- lettura dei set di forza da Garmin MCP (oggi solo log manuale).

## Cosa non fare (confermato)

- Niente social, segmenti o club; niente abbonamenti o database cibo a pagamento; niente credenziali Garmin salvate; niente consigli medici; niente doppia fonte cibo (una sola per i grafici).
