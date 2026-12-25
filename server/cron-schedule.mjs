import { dayInTimezone, hourInTimezone, isoDayInTimezone, DEFAULT_TIMEZONE } from './timezone.mjs';

/**
 * Finestra notturna: il servizio Render Free può svegliarsi tardi (ping GitHub
 * in ritardo o servizio spento alle 03:00), quindi il job resta dovuto per
 * l'intera giornata finché non è stato eseguito. Una volta per giornata
 * locale; la chiave è la data civile nel fuso del server.
 */
export function nightlyDueKey(now = new Date(), timezone = DEFAULT_TIMEZONE) {
  if (hourInTimezone(now, timezone) < 3) return '';
  return dayInTimezone(now, timezone);
}

/** Data della domenica del ciclo settimanale corrente (lun–sab = domenica scorsa). */
export function weeklyCycleKey(now = new Date(), timezone = DEFAULT_TIMEZONE) {
  const day = dayInTimezone(now, timezone);
  const dow = new Date(`${day}T12:00:00.000Z`).getUTCDay();
  return isoDayInTimezone(dow === 0 ? 0 : -dow, timezone, now);
}

/**
 * Recap settimanale: domenica dalle 18:00 locali. Se il servizio era spento o
 * il cron GitHub è in ritardo, recupera lunedì mattina (fino alle 12:00).
 * La chiave è sempre la data della domenica, così non parte due volte.
 */
export function weeklyDueKey(now = new Date(), timezone = DEFAULT_TIMEZONE) {
  const day = dayInTimezone(now, timezone);
  const hour = hourInTimezone(now, timezone);
  const dow = new Date(`${day}T12:00:00.000Z`).getUTCDay();
  if ((dow === 0 && hour >= 18) || (dow === 1 && hour < 12)) return weeklyCycleKey(now, timezone);
  return '';
}

/** Chiave AAAA-MM del mese precedente alla data locale (mese appena concluso il giorno 1). */
export function monthlyCycleKey(now = new Date(), timezone = DEFAULT_TIMEZONE) {
  const day = dayInTimezone(now, timezone);
  const [year, month] = day.split('-').map(Number);
  const prev = new Date(Date.UTC(year, month - 2, 1));
  return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Recap mensile: il primo del mese dalle 03:00 locali, quando il cron
 * notturno sveglia il servizio; se salta, recupera il giorno 2 fino alle 12:00.
 * La chiave è il mese precedente (AAAA-MM), così non parte due volte.
 */
export function monthlyDueKey(now = new Date(), timezone = DEFAULT_TIMEZONE) {
  const day = dayInTimezone(now, timezone);
  const hour = hourInTimezone(now, timezone);
  const dayOfMonth = Number(day.slice(8, 10));
  if ((dayOfMonth === 1 && hour >= 3) || (dayOfMonth === 2 && hour < 12)) return monthlyCycleKey(now, timezone);
  return '';
}

/** Chiave oraria AAAA-MM-GG-HH nel fuso indicato per il controllo del promemoria diario. */
export function diaryCheckKey(now = new Date(), timezone = DEFAULT_TIMEZONE) {
  return `${dayInTimezone(now, timezone)}-${String(hourInTimezone(now, timezone)).padStart(2, '0')}`;
}

/** Job dovuti adesso, confrontati con i segni in memoria dell'istanza. */
export function dueCronJobs({ now = new Date(), timezone = DEFAULT_TIMEZONE, marks = {} } = {}) {
  const jobs = [];
  const nightly = nightlyDueKey(now, timezone);
  if (nightly && marks.nightly !== nightly) jobs.push({ job: 'nightly', key: nightly });
  const weekly = weeklyDueKey(now, timezone);
  if (weekly && marks.weekly !== weekly) jobs.push({ job: 'weekly', key: weekly });
  const monthly = monthlyDueKey(now, timezone);
  if (monthly && marks.monthly !== monthly) jobs.push({ job: 'monthly', key: monthly });
  const diary = diaryCheckKey(now, timezone);
  if (marks.diary !== diary) jobs.push({ job: 'diary', key: diary });
  return jobs;
}
