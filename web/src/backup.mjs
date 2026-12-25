// Backup JSON: lettura e validazione lato client con le stesse regole di
// server/state-schema.mjs (tenere i due file allineati; test in tests/backup.test.mjs).
// I campi server-owned (intervals, trainingAlerts, syncMeta, preferences.mcpTokenVersion)
// non vengono presi dal backup: restano quelli correnti.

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
const MAX_BACKUP_NOTE_ENTRIES = 1000;
const MAX_BACKUP_NOTE_CHARS = 2000;
const MAX_BACKUP_ACTIVITY_ID_CHARS = 120;
const BACKUP_WEEK_TAGS = ['race', 'recovery'];
const WEEKLY_SESSION_GOAL_MAX = 21;
const STATE_KEYS = ['profile', 'diet', 'rules', 'nutrition', 'body', 'foods', 'recipes', 'savedMeals', 'checkins', 'preferences', 'workouts', 'analyses', 'gear', 'strength', 'races', 'focuses', 'availability', 'coach', 'records', 'intervals'];
const WRAPPER_KEYS = ['exportedAt', 'user', 'connections', 'aiProviders', 'links', 'teams', 'analysisNotes', 'weekNotes', 'weekTags'];

function normalizeWeeklySessionGoal(value) {
  if (value === null || value === undefined || value === '') return null;
  const goal = Number(value);
  if (!Number.isInteger(goal) || goal < 1 || goal > WEEKLY_SESSION_GOAL_MAX) return null;
  return goal;
}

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
 * Contenuto del file scelto → { ok, state, backup } oppure { ok:false, error }.
 * Accetta l'export completo (con `state`) e anche un semplice stato salvato.
 */
export function parseBackupJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(String(text ?? ''));
  } catch {
    return fail('File non valido: il contenuto non è un JSON leggibile.');
  }
  if (!isPlainObject(parsed)) return fail('File non valido: atteso un oggetto JSON.');
  if ('state' in parsed) {
    if (!isPlainObject(parsed.state)) return fail('File non valido: il campo state del backup non è un oggetto.');
    return { ok: true, state: parsed.state, backup: parsed };
  }
  if (WRAPPER_KEYS.some((key) => key in parsed)) return fail('File non valido: il backup non contiene lo stato.');
  if (STATE_KEYS.some((key) => key in parsed)) return { ok: true, state: parsed, backup: null };
  return fail('File non valido: non sembra un backup di Health Athlete AI Hub.');
}

/**
 * Stesse regole di validateClientState (server/state-schema.mjs): tipi, limiti
 * degli elenchi, date del diario e campi server-owned preservati dallo stato corrente.
 * @returns {{ok:true, state:object} | {ok:false, error:string}}
 */
export function validateBackupState(input, current) {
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

  // I campi server-owned restano quelli correnti, mai quelli del backup.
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

/** Conteggi mostrati nel riepilogo prima della conferma. */
export function backupSummary(state, backup = null) {
  const s = isPlainObject(state) ? state : {};
  const b = isPlainObject(backup) ? backup : {};
  const profile = isPlainObject(s.profile) ? s.profile : {};
  const intervals = isPlainObject(s.intervals) ? s.intervals : {};
  const countList = (value) => Array.isArray(value) ? value.length : 0;
  const countMap = (value) => isPlainObject(value) ? Object.keys(value).length : 0;
  return {
    profile: String(profile.name || '').trim() || 'Senza nome',
    activities: countList(intervals.activities),
    analyses: countList(s.analyses),
    plan: countList(s.workouts),
    events: countList(intervals.events),
    notes: countMap(b.analysisNotes) + countMap(b.weekNotes),
    tags: countMap(b.weekTags)
  };
}

function normalizeBackupActivityId(value) {
  if (typeof value !== 'string') return null;
  const activityId = value.trim();
  if (!activityId || activityId.length > MAX_BACKUP_ACTIVITY_ID_CHARS || /[\u0000-\u001f\u007f]/.test(activityId)) return null;
  return activityId;
}

function normalizeBackupNote(value) {
  if (typeof value !== 'string') return null;
  const note = value.trim();
  return note.length > 0 && note.length <= MAX_BACKUP_NOTE_CHARS ? note : null;
}

function normalizeBackupPeriod(value) {
  if (typeof value !== 'string') return null;
  const period = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(period)) return null;
  const date = new Date(`${period}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== period) return null;
  return period;
}

function normalizeBackupTag(value) {
  if (typeof value !== 'string') return null;
  const tag = value.trim();
  return BACKUP_WEEK_TAGS.includes(tag) ? tag : null;
}

function normalizeBackupNotesMap(value, rules) {
  if (!isPlainObject(value)) return fail(`Backup non valido: ${rules.field} deve essere un oggetto.`);
  const entries = Object.entries(value);
  if (entries.length > MAX_BACKUP_NOTE_ENTRIES) {
    return fail(`Backup non valido: troppe voci in ${rules.field} (massimo ${MAX_BACKUP_NOTE_ENTRIES}).`);
  }
  const out = {};
  for (const [key, raw] of entries) {
    const normalizedKey = rules.key(key);
    if (!normalizedKey) return fail(rules.keyError);
    const normalizedValue = rules.value(raw);
    if (!normalizedValue) return fail(rules.valueError);
    out[normalizedKey] = normalizedValue;
  }
  return { ok: true, entries: Object.entries(out) };
}

/**
 * Note di analisi, note settimanali ed etichette settimana presenti nel backup:
 * restituisce solo le categorie con voci, normalizzate come le salva il server.
 */
export function validateBackupNotes(backup) {
  const counts = { analysisNotes: 0, weekNotes: 0, weekTags: 0, total: 0 };
  if (backup === null || backup === undefined) return { ok: true, notes: null, counts };
  if (!isPlainObject(backup)) return fail('Backup non valido: note ed etichette devono essere in un oggetto.');
  const payload = {};
  let hasCategories = false;
  if ('analysisNotes' in backup) {
    hasCategories = true;
    const parsed = normalizeBackupNotesMap(backup.analysisNotes, {
      field: 'analysisNotes',
      key: normalizeBackupActivityId,
      keyError: 'Backup non valido: identificativo attività della nota non valido.',
      value: normalizeBackupNote,
      valueError: `Backup non valido: la nota di analisi deve contenere da 1 a ${MAX_BACKUP_NOTE_CHARS} caratteri.`
    });
    if (!parsed.ok) return parsed;
    counts.analysisNotes = parsed.entries.length;
    payload.analysisNotes = Object.fromEntries(parsed.entries);
  }
  if ('weekNotes' in backup) {
    hasCategories = true;
    const parsed = normalizeBackupNotesMap(backup.weekNotes, {
      field: 'weekNotes',
      key: normalizeBackupPeriod,
      keyError: 'Backup non valido: data della nota settimanale non valida (AAAA-MM-GG).',
      value: normalizeBackupNote,
      valueError: `Backup non valido: la nota settimanale deve contenere da 1 a ${MAX_BACKUP_NOTE_CHARS} caratteri.`
    });
    if (!parsed.ok) return parsed;
    counts.weekNotes = parsed.entries.length;
    payload.weekNotes = Object.fromEntries(parsed.entries);
  }
  if ('weekTags' in backup) {
    hasCategories = true;
    const parsed = normalizeBackupNotesMap(backup.weekTags, {
      field: 'weekTags',
      key: normalizeBackupPeriod,
      keyError: 'Backup non valido: data dell’etichetta settimanale non valida (AAAA-MM-GG).',
      value: normalizeBackupTag,
      valueError: 'Backup non valido: etichetta settimanale non valida (usa gara o scarico).'
    });
    if (!parsed.ok) return parsed;
    counts.weekTags = parsed.entries.length;
    payload.weekTags = Object.fromEntries(parsed.entries);
  }
  counts.total = counts.analysisNotes + counts.weekNotes + counts.weekTags;
  return { ok: true, notes: hasCategories ? payload : null, counts };
}
