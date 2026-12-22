const pad = (value) => String(value).padStart(2, '0');

export const WEEK_ALIGNMENTS = ['start', 'monday'];

export function weekAlignment(value) {
  return value === 'monday' ? 'monday' : 'start';
}

/** Lunedì della settimana che contiene la data indicata. */
export function mondayOf(date) {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  const weekday = parsed.getUTCDay();
  parsed.setUTCDate(parsed.getUTCDate() + (weekday === 0 ? -6 : 1 - weekday));
  return `${parsed.getUTCFullYear()}-${pad(parsed.getUTCMonth() + 1)}-${pad(parsed.getUTCDate())}`;
}

/** Inizio del periodo da mostrare nei grafici: lunedì oppure il giorno del periodo selezionato. */
export function alignedWeekStart(date, alignment) {
  return weekAlignment(alignment) === 'monday' ? mondayOf(date) : date;
}
