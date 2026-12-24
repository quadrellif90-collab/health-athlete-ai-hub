/**
 * Testi puri estratti da server.mjs (P2-01): stato filtrato per scope coach,
 * recap settimanale e email di avviso. Nessun I/O, testati in tests/recap.test.mjs.
 */
import { resolveTimezone, isoDayInTimezone } from './timezone.mjs';

/** Sottoinsieme dello stato visibile al coach secondo gli scope consentiti. */
export function filteredState(state, scopes) {
  const out = {};
  if (scopes.includes('wellness')) {
    out.profile = { sex: state.profile?.sex || null, birthYear: state.profile?.birthYear || null, heightCm: state.profile?.heightCm || null, weightKg: state.profile?.weightKg || null };
    out.intervals = { fetchedAt: state.intervals?.fetchedAt || null, wellness: state.intervals?.wellness || [] };
    out.body = state.body || { measurements: [] };
  }
  if (scopes.includes('activities') || scopes.includes('plans')) {
    out.intervals = { ...(out.intervals || {}), activities: state.intervals?.activities || [], events: state.intervals?.events || [] };
  }
  if (scopes.includes('notes') || scopes.includes('plans')) out.rules = state.rules || '';
  if (scopes.includes('nutrition')) {
    out.nutrition = state.nutrition || {};
    out.diet = state.diet || {};
  }
  return out;
}

/** Testo recap ultimi 7 giorni nel fuso dell'atleta; valori assenti omessi. */
export function weekRecapText(state, name, now = new Date()) {
  const timezone = resolveTimezone(state?.profile);
  const days = Array.from({ length: 7 }, (_, i) => isoDayInTimezone(i - 6, timezone, now));
  const w = Array.isArray(state?.intervals?.wellness) ? state.intervals.wellness : [];
  const acts = Array.isArray(state?.intervals?.activities) ? state.intervals.activities : [];
  const weekActs = acts.filter((a) => days.includes(String(a.date)));
  const load = weekActs.reduce((s, a) => s + (Number(a.load) || 0), 0);
  const minutes = weekActs.reduce((s, a) => s + (Number(a.movingMin) || 0), 0);
  const sleep = w.filter((x) => days.includes(String(x.date))).map((x) => Number(x.sleepHours)).filter((v) => Number.isFinite(v) && v > 0);
  const sleepAvg = sleep.length ? (sleep.reduce((s, v) => s + v, 0) / sleep.length).toFixed(1) : null;
  const last = w.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).pop() || {};
  return [
    `Ciao ${name || 'Atleta'},`,
    '',
    `Settimana ${days[0]} → ${days[6]}:`,
    `- Attività: ${weekActs.length} (${Math.round(minutes)} min), carico ${Math.round(load)}`,
    sleepAvg ? `- Sonno medio: ${sleepAvg} h` : '',
    last.ctl != null && last.atl != null && Number.isFinite(Number(last.ctl)) && Number.isFinite(Number(last.atl)) ? `- Fitness ${Math.round(Number(last.ctl))} · Fatica ${Math.round(Number(last.atl))}` : '',
    '',
    'Apri Health Athlete AI Hub per il dettaglio. I numeri Intervals restano Intervals; le stime sono marcate come tali.'
  ].filter((x) => x !== '').join('\n');
}

/** Oggetto e testo email per avviso seduta dura / readiness bassa. */
export function trainingAlertEmail(profile, candidate) {
  const name = profile.displayName || 'Atleta';
  if (candidate.type === 'hard-workout') {
    const lines = candidate.workouts.map((event) => `- ${event.startTime ? `${event.startTime} · ` : ''}${event.name || 'Seduta'} · carico ${Math.round(Number(event.load))}`);
    return {
      subject: `Allenamento intenso domani · ${candidate.date}`,
      text: [`Ciao ${name},`, '', `Domani (${candidate.date}) hai in programma una o più sedute dure:`, ...lines, '', 'Promemoria informativo: adatta il piano alle tue sensazioni e al recupero.'].join('\n')
    };
  }
  const source = candidate.readiness.source === 'intervals' ? 'Intervals' : 'stima locale';
  return {
    subject: `Readiness bassa · ${candidate.date}`,
    text: [`Ciao ${name},`, '', `L’ultimo readiness disponibile è ${candidate.readiness.score}/100 (${source}, dato del ${candidate.readiness.date}), sotto la soglia di 55.`, 'Valuta come ti senti prima di allenarti. Questo avviso è informativo e non costituisce un parere medico.'].join('\n')
  };
}

/** Email breve di prova degli avvisi: nessun dato sensibile, nessuna modifica ai consensi. */
export function trainingAlertTestEmail(profile) {
  const rawName = profile?.displayName ?? profile?.name;
  const name = String(rawName || 'Atleta').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Atleta';
  return {
    subject: 'Health Athlete AI Hub — email di prova degli avvisi',
    text: [
      `Ciao ${name},`,
      '',
      'questa è un’email di prova degli avvisi di Health Athlete AI Hub.',
      'Se la ricevi, l’invio email è configurato correttamente: recap settimanale, recap mensile e avvisi di allenamento arrivano solo per gli opt-in attivi in Integrazioni.',
      '',
      'Questa prova non modifica i consensi né lo stato degli ultimi recap.'
    ].join('\n')
  };
}
