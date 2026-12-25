/**
 * Validazione dello stato inviato dal client (PUT /api/state).
 * - Rifiuta non-oggetti e array.
 * - Valida i tipi dei campi top-level noti e applica cap generosi sugli array
 *   (rifiuto esplicito, mai troncamento silenzioso).
 * - I campi server-owned (intervals.*, trainingAlerts, syncMeta, preferences.mcpTokenVersion)
 *   non sono sovrascrivibili dal client: vengono preservati quelli correnti,
 *   così il client esistente che rimanda l'intero stato continua a funzionare.
 * - Le chiavi sconosciute (legacy) vengono preservate per non perdere dati.
 */

import { normalizeWeeklySessionGoal } from './week-insights.mjs';

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

const OBJECT_FIELDS = ['profile', 'diet', 'nutrition', 'body', 'preferences', 'availability', 'coach'];
const ARRAY_CAPS = {
  workouts: 200,
  analyses: 200,
  gear: 200,
  strength: 1000,
  races: 200,
  focuses: 100,
  recipes: 500,
  savedMeals: 500,
  foods: 1000,
  checkins: 1000,
  records: 500
};
const MAX_NUTRITION_DAYS = 1500;
const MAX_MEALS_PER_DAY = 50;
const MAX_MEASUREMENTS = 2000;
const MAX_RULES_CHARS = 20000;
const MAX_MONTH_NOTES = 600;
const MAX_MONTH_NOTE_CHARS = 2000;
const MAX_DAY_NOTES = 1000;
const MAX_DAY_NOTE_CHARS = 500;

function fail(error) {
  return { ok: false, error };
}

function isValidDayNoteDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/**
 * @param input stato proposto dal client
 * @param current stato corrente sul server (per i campi server-owned)
 * @returns {{ok:true, state:object} | {ok:false, error:string}}
 */
export function validateClientState(input, current) {
  if (!isPlainObject(input)) return fail('Stato non valido: atteso un oggetto.');
  const cur = isPlainObject(current) ? current : {};
  const out = { ...input };

  for (const field of OBJECT_FIELDS) {
    if (out[field] !== undefined && !isPlainObject(out[field])) {
      return fail(`Stato non valido: ${field} deve essere un oggetto.`);
    }
  }
  if (out.rules !== undefined && typeof out.rules !== 'string') {
    return fail('Stato non valido: rules deve essere testo.');
  }
  if (typeof out.rules === 'string' && out.rules.length > MAX_RULES_CHARS) {
    return fail('Stato non valido: rules troppo lungo.');
  }
  if (out.weather !== undefined && out.weather !== null && !isPlainObject(out.weather)) {
    return fail('Stato non valido: weather deve essere un oggetto o null.');
  }

  for (const [field, cap] of Object.entries(ARRAY_CAPS)) {
    if (out[field] === undefined) continue;
    if (!Array.isArray(out[field])) return fail(`Stato non valido: ${field} deve essere un elenco.`);
    if (out[field].length > cap) return fail(`Stato non valido: ${field} supera il limite di ${cap} voci.`);
    if (out[field].some((item) => !isPlainObject(item))) {
      return fail(`Stato non valido: ${field} deve contenere solo oggetti.`);
    }
  }

  if (out.body !== undefined && out.body.measurements !== undefined) {
    if (!Array.isArray(out.body.measurements)) return fail('Stato non valido: body.measurements deve essere un elenco.');
    if (out.body.measurements.length > MAX_MEASUREMENTS) {
      return fail(`Stato non valido: body.measurements supera il limite di ${MAX_MEASUREMENTS} voci.`);
    }
    if (out.body.measurements.some((item) => !isPlainObject(item))) {
      return fail('Stato non valido: body.measurements deve contenere solo oggetti.');
    }
  }

  if (out.nutrition !== undefined) {
    const days = Object.entries(out.nutrition);
    if (days.length > MAX_NUTRITION_DAYS) {
      return fail(`Stato non valido: nutrition supera il limite di ${MAX_NUTRITION_DAYS} giorni.`);
    }
    for (const [date, day] of days) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail('Stato non valido: nutrition deve usare date AAAA-MM-GG.');
      if (!isPlainObject(day)) return fail('Stato non valido: ogni giorno di nutrition deve essere un oggetto.');
      if (day.meals !== undefined) {
        if (!Array.isArray(day.meals)) return fail('Stato non valido: meals deve essere un elenco.');
        if (day.meals.length > MAX_MEALS_PER_DAY) {
          return fail(`Stato non valido: troppi pasti in un giorno (limite ${MAX_MEALS_PER_DAY}).`);
        }
        if (day.meals.some((item) => !isPlainObject(item))) {
          return fail('Stato non valido: meals deve contenere solo oggetti.');
        }
      }
    }
  }

  if (out.coach !== undefined) {
    if (out.coach.proposals !== undefined && !Array.isArray(out.coach.proposals)) {
      return fail('Stato non valido: coach.proposals deve essere un elenco.');
    }
    if (Array.isArray(out.coach.proposals) && out.coach.proposals.length > 100) {
      return fail('Stato non valido: coach.proposals supera il limite di 100 voci.');
    }
    if (out.coach.customRules !== undefined && !Array.isArray(out.coach.customRules)) {
      return fail('Stato non valido: coach.customRules deve essere un elenco.');
    }
  }

  if (out.monthNotes !== undefined) {
    if (!isPlainObject(out.monthNotes)) return fail('Stato non valido: monthNotes deve essere un oggetto.');
    const notes = Object.entries(out.monthNotes);
    if (notes.length > MAX_MONTH_NOTES) {
      return fail(`Stato non valido: monthNotes supera il limite di ${MAX_MONTH_NOTES} mesi.`);
    }
    for (const [month, entry] of notes) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fail('Stato non valido: monthNotes deve usare mesi AAAA-MM.');
      if (!isPlainObject(entry)) return fail('Stato non valido: ogni nota mensile deve essere un oggetto.');
      if (typeof entry.text !== 'string' || entry.text.trim().length < 1 || entry.text.trim().length > MAX_MONTH_NOTE_CHARS) {
        return fail(`Stato non valido: la nota del mese deve contenere da 1 a ${MAX_MONTH_NOTE_CHARS} caratteri.`);
      }
      if (typeof entry.savedAt !== 'string' || Number.isNaN(Date.parse(entry.savedAt))) {
        return fail('Stato non valido: savedAt della nota mensile non valido.');
      }
    }
  }

  if (out.dayNotes !== undefined) {
    if (!isPlainObject(out.dayNotes)) return fail('Stato non valido: dayNotes deve essere un oggetto.');
    const notes = Object.entries(out.dayNotes);
    if (notes.length > MAX_DAY_NOTES) {
      return fail(`Stato non valido: dayNotes supera il limite di ${MAX_DAY_NOTES} giorni.`);
    }
    for (const [date, entry] of notes) {
      if (!isValidDayNoteDate(date)) return fail('Stato non valido: dayNotes deve usare date AAAA-MM-GG.');
      if (!isPlainObject(entry)) return fail('Stato non valido: ogni nota giornaliera deve essere un oggetto.');
      if (typeof entry.text !== 'string' || entry.text.trim().length < 1 || entry.text.trim().length > MAX_DAY_NOTE_CHARS) {
        return fail(`Stato non valido: la nota giornaliera deve contenere da 1 a ${MAX_DAY_NOTE_CHARS} caratteri.`);
      }
      if (typeof entry.savedAt !== 'string' || Number.isNaN(Date.parse(entry.savedAt))) {
        return fail('Stato non valido: savedAt della nota giornaliera non valido.');
      }
    }
  }

  if (out.preferences?.weeklySessionGoal !== undefined
    && out.preferences.weeklySessionGoal !== null
    && normalizeWeeklySessionGoal(out.preferences.weeklySessionGoal) === null) {
    return fail('Stato non valido: preferences.weeklySessionGoal deve essere un intero da 1 a 21 o null.');
  }

  // Campi server-owned: il client li rimanda perché salva l'intero stato,
  // ma il valore che conta è sempre quello corrente sul server.
  out.intervals = cur.intervals;
  out.trainingAlerts = cur.trainingAlerts;
  out.syncMeta = cur.syncMeta;
  if (isPlainObject(out.preferences) || isPlainObject(cur.preferences)) {
    out.preferences = { ...(out.preferences || {}) };
    if (cur.preferences && cur.preferences.mcpTokenVersion !== undefined) {
      out.preferences.mcpTokenVersion = cur.preferences.mcpTokenVersion;
    } else {
      delete out.preferences.mcpTokenVersion;
    }
    // I consensi push, recap mensile e promemoria diario sono nuovi: un client
    // rimasto indietro che non li manda non deve spegnere quelli già attivi sul server.
    const incomingAlerts = out.preferences.trainingAlerts && typeof out.preferences.trainingAlerts === 'object'
      ? out.preferences.trainingAlerts : {};
    const preservedAlerts = {};
    for (const key of ['push', 'monthlyRecap', 'diaryReminder']) {
      if (typeof incomingAlerts[key] !== 'boolean' && cur.preferences?.trainingAlerts?.[key] === true) preservedAlerts[key] = true;
    }
    if (Object.keys(preservedAlerts).length) {
      out.preferences.trainingAlerts = { ...incomingAlerts, ...preservedAlerts };
    }
  }

  return { ok: true, state: out };
}
