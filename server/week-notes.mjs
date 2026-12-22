export const MAX_WEEK_NOTE_LENGTH = 2000;

/** Data di inizio di un periodo di sette giorni, nella forma YYYY-MM-DD. */
export function normalizeWeekPeriodStart(value) {
  if (typeof value !== 'string') return null;
  const period = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(period)) return null;
  const date = new Date(`${period}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== period) return null;
  return period;
}

export function normalizeWeekNote(value) {
  if (typeof value !== 'string') return null;
  const note = value.trim();
  return note.length > 0 && note.length <= MAX_WEEK_NOTE_LENGTH ? note : null;
}
