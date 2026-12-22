# Siviglino Cycling — gap, integrazioni e prossime fette

Aggiornato: 16 dicembre 2026. Vincolo: tutto free.

## Dove siamo

La plancia ha già: Oggi, Allenamento, Nutrizione, Corpo, Coach, Integrazioni; sync Intervals.icu REST (wellness, attività, calendario), fitness/form, carico per sport, barre settimanali, diario pasti, obiettivi kcal/macro legati al carico, diete base, peso e misure, regole del coach, demo, export JSON, cloud opzionale con workspace key.

Gap principale: i dati sono ancora molto "di giornata"; mancano il livello nutrizione serio, il builder dei workout, il confronto piano/fatto, il recupero approfondito e l'affidabilità del sync automatico. Le migliori piattaforme del genere sono più forti su database cibo (MacroFactor), builder/piani/confronto (TrainingPeaks), VO2max/race prediction (Runalyze), recupero (Garmin/Whoop/HRV4Training), analisi profonda (WKO5). Le prendiamo come riferimento, non da copiare.

## Benchmark: cosa fanno meglio

| Piattaforma | Cosa fa meglio | Cosa prendiamo | Cosa non prendiamo |
|---|---|---|---|
| TrainingPeaks | Workout builder a intervalli, target %FTP/LTHR/passo/RPE, TSS/IF stimati, calendario, librerie, piani, piano/fatto, PMC (CTL/ATL/TSB/ramp), coach/atleta | Builder strutturato, librerie e piani, calendario editabile, piano/fatto, push su Intervals.icu (e quindi Garmin/Wahoo/Zwift/HUAWEI) | Coach Edition a pagamento, social |
| Intervals.icu | Fitness/form, wellness, best efforts, power curve, calendario, piani, regole di coaching, API/MCP | Resta la spina dorsale: REST con API key personale e webhook. MCP ufficiale solo se un giorno c'è Supporter | Connettore MCP ufficiale gated (non ci serve), Supporter a pagamento |
| MacroFactor | 1,36 milioni di alimenti verificati, scansione barcode, spesa energetica adattiva da peso + diario, check-in settimanale, target dinamici | Spesa energetica adattiva, check-in settimanale, barcode/ricerca cibo | Database proprietario e abbonamento; usiamo Open Food Facts |
| Cronometer / MyFitnessPal | Database cibo enorme, barcode, micronutrienti, ricette | Micronutrienti (fibre, zuccheri, grassi saturi, sodio, caffeina), ricette, porzioni | Premium a pagamento; database chiuso |
| Runalyze | Effective VO2max da passo/FC, race prediction 3 km–ultra, carico e statistiche per corsa/bici/nuoto | Effective VO2max per la corsa, previsioni gara dai best efforts, statistiche per sport | Modello completo Runalyze; stimiamo, dichiarando "stima" |
| Garmin Connect | Sonno (fasi), Body Battery, training readiness, training status, race prediction, HRV | Via missingmcp Garmin in chat; activity e wellness base via Intervals.icu | Salvare credenziali Garmin; accesso non ufficiale come base |
| Whoop / Oura / HRV4Training | Readiness, HRV, sonno, check-in mattutino, recovery | Check-in mattutino nostro, baseline HRV/FC, readiness | Hardware/abbonamenti; Oura/Polar arrivano da Intervals.icu dove possible |
| WKO5 | Modellazione potenza-durata, intervalli individuali, fenotipo | Best efforts, power curve e curva potenza-durata da Intervals | Modello WKO5 completo: non nella prima passata |

## Gap prioritari

### P0 — chiudere adesso (senza questi la plancia non è affidabile)

1. **Cloud e sync affidabili.** Tabelle Nhost presenti, ma le tabelle applicative non sono esposte nel GraphQL API: metadata e permessi Hasura da applicare/verificare; riconciliare la migration history live con la migrazione versionata; `sync_runs` con stato, durata, errori, range; primo sync 90 giorni wellness/60 attività, poi incrementale 7 giorni; dedup per id; rate limit e backoff; retry; normalizzare il confine giorno UTC (peso/pressione HUAWEI prima delle 08:00 finisce sul giorno prima); snapshot settimanale di backup; import JSON oltre all'export; "cancella tutti i dati".
2. **Cron e notifiche.** Cron notturno gratuito in-process (03–05) e `POST /api/cron` con header `x-cron-key` contenente il segreto dedicato `CRON_SECRET` (mai nella URL); recap settimanale domenica sera via Resend (free tier); promemoria del giorno prima delle sedute dure; alert readiness bassa; log dei run; niente abbonamenti.
3. **Database cibo e barcode.** Proxy server su Open Food Facts (API gratuita, senza chiave): ricerca per nome, lookup per barcode, valori per 100 g, Nutri-Score, NOVA, micronutrienti; porzioni e unità; cibi personalizzati; ricette; pasti salvati. Input barcode manuale sempre; fotocamera dove il browser supporta `BarcodeDetector`, altrimenti niente promesse.
4. **Spesa energetica adattiva e check-in.** Trend peso EWMA (7/14 giorni) + media diario 14 giorni; stima TDEE = media assunzioni + variazione peso × 7700 kcal / giorni; check-in settimanale (domenica) che corregge il target di ±100–200 kcal con guardrail; fallback BMR/passi/formula se cibo incompleto; etichetta sempre "stima" e intervallo di confidenza, mai spacciata per Macrofactor.
5. **Builder allenamenti e calendario.** Intervalli a tempo/distanza, ripetute, riscaldamento/defaticamento, target %FTP, LTHR, passo o RPE, carico/intensità stimati; libreria, piani, fasi; approvazione prima di scrivere; push su calendario Intervals.icu via REST (sincronizza Garmin/Wahoo/Zwift/HUAWEI); correzioni, riprese, note e disponibilità settimanale.
6. **Piano contro fatto.** Scaricare stream, intervalli e lap da Intervals REST (non solo MCP); confrontare i passi pianificati con l'attività; mostrare fatto/mancato/parziale, FC, potenza/passo, deriva FC, decoupling, efficienza; non è disponibile step-by-step via MCP: lo facciamo noi con i dati REST.
7. **Recupero e salute.** Grafici sonno (ore, qualità, punteggio), HRV (baseline 7/28/42 giorni, z-score), FC a riposo, readiness (Intervals o stima), check-in soggettivo (fatica, indolenzimento, stress, umore) scritto su Intervals REST e in locale; malattia/infortunio/ferie come eventi calendario; Body Battery e training readiness Garmin via missingmcp in chat (in app solo se esponiamo un client MCP con OAuth).
8. **Qualità e sicurezza.** Test con `node:test` per calcoli e normalizzazione; CI GitHub Actions; Sentry (DSN in env, endpoint server per errori client); passcode opzionale; PWA manifest/icona/offline; revisione accessibilità; privacy e dati esportabili; non salvare mai l'API key in `user_state`.
9. **Chiavi per il cron.** Il sync notturno usa le connessioni Intervals.icu cifrate sul server (`integration_connections`); `RESEND_API_KEY` è opzionale per il recap. In produzione la cifratura usa `TOKEN_ENCRYPTION_KEY` esplicita; i cifrati legacy derivati dalla URL DB sono letti solo per la transizione. La plancia usa lo stesso sync anche a mano. Una sola fonte.

### P1 — colmare i gap di profondità (parità con le migliori)

10. **Analisi potenza/passo/FC.** Best efforts, power curve, potenza dopo X kJ (durability), deriva FC, decoupling, efficiency factor, GAP pace, SWOLF; soglie e zone; personal records. Dati da Intervals REST; grafici nostri.
11. **Effective VO2max e race prediction.** Stima VO2max corsa da passo/FC; previsioni gara 3 km–ultra da best efforts con Riegel; modello critico/W′ per la bici; etichetta "stima" e intervallo.
12. **Forza.** Serie, ripetizioni, carico, RPE; volume e progressione; libreria esercizi; lettura dei set Garmin dal MCP in chat; log manuale in plancia.
13. **Manutenzione gear e bici.** Km per bici/scarpe da attività; catena, gomme, tubeless, pastiglie; promemoria manutenzione; per bici.
14. **Meteo.** Open-Meteo gratuito per giorno/seduta/gara; acclimatazione al caldo; idratazione e sodio; piano intorno al meteo.
15. **Diete e aderenza.** Tipi cut/mantenimento/massa/performance; fasi; giorni refeed o high-carb legati al carico; filtri (vegetariano, vegano, senza glutine, ecc.); piani pasto; aderenza settimanale; fibre/zuccheri/sodio/grassi saturi/caffeina; acqua e sodio durante le uscite.
16. **Calendario e piani.** Sposta/copia settimane, target settimanali, disponibilità, malattia/infortunio/ferie, gare A/B/C, taper; anteprima + approvazione; commenti del coach; note.
17. **Coach.** Regole strutturate (giorno lungo, mai due giorni duri, ramp massimo, sonno minimo, proteine minime, disponibilità), budget e guardrail; proposta settimana → anteprima → approvazione → push; revisione domenicale; chat FreeMilk come coach; niente API AI a pagamento.
18. **Provenienza dei dati.** Etichetta ogni numero: Intervals.icu, Garmin MCP, stima, manuale; stream mancanti; dedup; confine giorno HUAWEI; mai ricalcolare i numeri di Intervals come se fossero nostri.

### P2 — piattaforma e scala (dopo)

- Auth/passcode e RLS testata; Vault per i segreti; backup e ripristino; PWA push; offline; import FIT/GPX/TCX e CSV cibo.
- PWA e non app nativa: l'App Store costa 99 $/anno e viola il vincolo "free".
- Grafico multi-dispositivo con merge; notifiche push; health check; monitoraggio; documentazione.
- Garmin OAuth MCP client solo come optional, senza credenziali Garmin salvate.

## Roadmap a fette

- **Fetta 1 — Cloud affidabile.** Applicare e verificare migrazione e metadata Nhost, `sync_runs`, sync incrementale, cron, recap email e test normalizzazione. Fatto quando: dopo 3 giorni di sync il cloud è aggiornato, nessun duplicato, il peso HUAWEI del giorno prima è normalizzato, l'API key non è nel cloud.
- **Fetta 2 — Cibo.** Open Food Facts (ricerca + barcode), porzioni, micro, ricette, cibi personalizzati. Fatto quando: barcode → pasto → macro e micro in diario; pasto salvato tra i preferiti; ricetta riusabile.
- **Fetta 3 — Spesa adattiva.** Trend peso + diario + check-in settimanale. Fatto quando: con 14 giorni di dati mostra TDEE stimato, range e correzione settimanale; senza dati torna alla formula.
- **Fetta 4 — Builder.** Builder strutturato, libreria, piani, push su Intervals.icu. Fatto quando: 3 × 10′ a soglia creata, caricata sul calendario e visibile su Garmin/Wahoo/Zwift; piano approvato e scritto.
- **Fetta 5 — Piano/fatto.** Stream e intervalli da REST, confronto. Fatto quando: attività con piano mostra passi fatti/mancati, deriva FC, decoupling e note.
- **Fetta 6 — Recupero.** Check-in, HRV/FC baseline, sonno, readiness, malattia. Fatto quando: check-in del mattino aggiorna wellness; grafici 7/28/42 giorni; evento malattia cambia il piano.
- **Fetta 7 — Profondità.** Power curve/best efforts/durability, effective VO2max, race prediction, gear, meteo, forza. Fatto quando: ogni grafico cita la fonte e le stime sono etichettate.
- **Fetta 8 — Rifinitura.** PWA/icona/offline, passcode, Sentry, import/export, accessibilità, CI, docs.

## Cosa non fare

- Niente social, segmenti Strava o club: non è il prodotto.
- Niente abbonamenti, AI API a pagamento, Apple Developer 99 $/anno, database cibo a pagamento.
- Niente credenziali Garmin salvate; niente accesso non ufficiale come unica base.
- Niente macro "verificate" spacciate per tali: Open Food Facts è crowd-sourced, dichiarare la fonte.
- Niente consigli medici o dietetici clinici: solo stime e suggerimenti, con numeri e fonti.
- Niente doppia fonte cibo: Nutrition MCP in chat e diario della plancia; una sola fonte per i grafici.

## Decisioni

- **Cron**: sync notturno in-process (03–05) e `POST /api/cron` con header `x-cron-key` contenente il valore di `CRON_SECRET` (mai nella URL, solo POST); il recap settimanale parte la domenica sera se `RESEND_API_KEY` è impostata.
- **API key Intervals**: salvata cifrata in `integration_connections` dall'utente (Integrazioni); mai nel browser né in `user_state`; il cron la decifra sul server.
- **Cibo**: Open Food Facts + cibi personalizzati; Nutrition MCP e Garmin food log restano in chat, senza doppio conteggio.
- **Garmin**: missingmcp in chat come optional; niente credenziali Garmin in app; Body Battery/readiness Garmin in app solo con client MCP OAuth in futuro.
- **Hosting**: Render free per la web app; PWA, niente app nativa.

## Fonti

- MacroFactor: https://macrofactor.com , https://help.macrofactorapp.com
- TrainingPeaks: https://www.trainingpeaks.com
- Runalyze: https://runalyze.com
- Open Food Facts: https://world.openfoodfacts.org , https://openfoodfacts.github.io
- Intervals.icu API e connettore: https://www.intervals.icu/features/open-api/ , https://www.intervals.icu/connector/tools/
- Garmin via missingmcp: https://missingmcp.com/garmin
- Intervals.icu HUAWEI: https://www.intervals.icu/integrations/huawei/
