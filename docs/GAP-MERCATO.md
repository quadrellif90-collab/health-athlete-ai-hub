# Health Athlete AI Hub — gap rispetto al top del mercato

Aggiornato: 16 dicembre 2026. Confronto: TrainingPeaks, Intervals.icu, MacroFactor, Runalyze, Garmin Connect, WHOOP/Oura/HRV4Training, WKO5. Vincolo: tutto free.

## Dove siamo

| Area | Noi | Top del mercato |
|---|---|---|
| Carico e forma | CTL/ATL/forma da Intervals, carico per sport, barre 7 giorni | Intervals/TrainingPeaks (PMC) |
| Wellness | sonno, HRV, FC a riposo, readiness (Intervals o stima) | WHOOP/Oura/HRV4Training |
| Recupero | baseline HRV 28 g + z-score, sonno medio 7 g, trend peso EMA | WHOOP/Oura/HRV4Training |
| Nutrizione | diario, portioni in grammi, micro (fibre, zuccheri, sodio, grassi saturi, caffeina), target legato al carico | MacroFactor/Cronometer |
| Spesa energetica | stima TDEE da assunzioni + variazione peso (14 g) e check-in ±300 kcal | MacroFactor (adattiva, 1,36M alimenti) |
| Obiettivo e macro | goal (performance/mantenimento/cut/massa), g/kg proteine e grassi, acqua | MacroFactor/TrainingPeaks |
| Cibo | Open Food Facts (ricerca + barcode), nessuna chiave | Database proprietari |
| Coach | chat locale o BYOK, coach umano con consenso, squadre | TrainingPeaks (piani e revisione) |
| MCP | endpoint `/mcp` read-only (oggi, settimana, attività, pasti, piano) | — (poco diffuso) |
| Automazioni | sync notturno, recap domenicale via Resend, `/api/cron` | MacroFactor/TrainingPeaks |
| Dati | solo riepilogo attività da Intervals REST | stream/laps/intervalli |

## Gap rimanenti, per valore

### P1 — i buchi veri (prossima passata)

1. **Piano contro fatto.** Serve scaricare stream, lap e intervalli da Intervals REST e confrontare i passi pianificati con l'attività: fatto/mancato/parziale, FC, potenza/passo, deriva FC, decoupling, efficienza. Oggi le attività sono solo riepilogo (durata, km, carico, FC media, potenza media).
2. **Builder allenamenti + push sul calendario.** Intervalli a tempo/distanza, ripetute, riscaldamento/defaticamento, target %FTP/LTHR/passo/RPE, carico stimato; libreria e piani; approvazione prima di scrivere; `POST /athlete/{id}/events` su Intervals.icu (quindi Garmin/Wahoo/Zwift/HUAWEI). Oggi gli eventi si leggono soltanto.
3. **Analisi potenza/passo/FC.** Best efforts, power curve, potenza dopo X kJ (durability), W′/critical power, GAP pace, SWOLF, decoupling. Richiede stream (ora c'è solo `avgPower`).
4. **Effective VO2max e race prediction.** Stima da passo/FC o best efforts, previsioni 3 km–ultra (Riegel), etichetta «stima» e intervallo.
5. **Forza.** Serie, ripetizioni, carico, RPE, volume e progressione; libreria esercizi; lettura set Garmin dal MCP in chat; log manuale.
6. **Gear e manutenzione.** Km per bici/scarpe dalle attività; catena, gomme, tubeless, pastiglie; promemoria.
7. **Meteo e acclimatazione.** `/api/weather` esiste (Open-Meteo, senza chiave): manca il widget in Oggi e il collegamento a uscite e gare; piano intorno a pioggia/caldo.
8. **Diete e aderenza.** Fasi e piani dieta, giorni high-carb legati al carico, aderenza settimanale, filtri (vegetariano, vegano, senza glutine).
9. **Calendario editabile.** Spostare/copiare settimane, malattia/infortunio/ferie come eventi, gare A/B/C e taper, disponibilità settimanale.
10. **Coach strutturato.** Regole strutturate (giorno lungo, mai due giorni duri, ramp massimo, sonno minimo, proteine minime), proposta settimana → anteprima → approvazione → push.
11. **Provenienza dei dati.** Etichettare ogni numero (Intervals, Garmin MCP, stima, manuale): già fatto per readiness e stime, da estendere a tutti i grafici.
12. **Qualità.** Test `node:test` per calcoli e normalizzazione; CI; Sentry (DSN in env + endpoint errori client); PWA manifest/icona/offline; revisione accessibilità.

### P2 — piattaforma

- Import FIT/GPX/TCX e CSV cibo; backup/ripristino; notifiche push; passcode; offline.

## Cosa non fare (confermato)

- Niente social, segmenti o club; niente abbonamenti o database cibo a pagamento; niente credenziali Garmin salvate; niente consigli medici; niente doppia fonte cibo (una sola per i grafici).
