/**
 * Nota giornaliera di Oggi: testo breve legato alla data locale e all'account,
 * separato dai dati misurati. Modulo puro, testato in tests/day-note.test.mjs.
 */

export const DAY_NOTE_MAX_CHARS = 500;

export function isDayNoteDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function normalizeDayNoteText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/** Messaggio di errore italiano per il testo della nota, oppure stringa vuota se valido. */
export function dayNoteTextError(value) {
  const text = normalizeDayNoteText(value);
  if (!text) return 'La nota di oggi non può essere vuota.';
  if (text.length > DAY_NOTE_MAX_CHARS) return `La nota di oggi supera i ${DAY_NOTE_MAX_CHARS} caratteri.`;
  return '';
}

/** Nota salvata per la data indicata, oppure null se manca o non è valida. */
export function dayNoteForDate(state, date) {
  if (!isDayNoteDate(date)) return null;
  const notes = state && typeof state === 'object' && state.dayNotes && typeof state.dayNotes === 'object' && !Array.isArray(state.dayNotes)
    ? state.dayNotes
    : {};
  const entry = notes[date];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;
  const text = normalizeDayNoteText(entry.text);
  if (!text) return null;
  const savedAt = typeof entry.savedAt === 'string' && !Number.isNaN(Date.parse(entry.savedAt)) ? entry.savedAt : '';
  return { text, savedAt };
}

/** Copia dello stato con la sola nota del giorno aggiornata; non muta l'originale. */
export function withDayNote(state, date, text, savedAt) {
  const base = state && typeof state === 'object' && !Array.isArray(state) ? state : {};
  const existing = base.dayNotes && typeof base.dayNotes === 'object' && !Array.isArray(base.dayNotes)
    ? base.dayNotes
    : {};
  const clean = normalizeDayNoteText(text);
  if (!isDayNoteDate(date) || !clean || clean.length > DAY_NOTE_MAX_CHARS || typeof savedAt !== 'string' || Number.isNaN(Date.parse(savedAt))) {
    return { ...base, dayNotes: { ...existing } };
  }
  return {
    ...base,
    dayNotes: {
      ...existing,
      [date]: { text: clean, savedAt }
    }
  };
}

/** Etichetta italiana della data di salvataggio, oppure stringa vuota se non valida. */
export function dayNoteSavedLabel(savedAt) {
  if (typeof savedAt !== 'string' || !savedAt) return '';
  const date = new Date(savedAt);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
  } catch { return ''; }
}
