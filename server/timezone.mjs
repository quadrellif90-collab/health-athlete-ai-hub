/**
 * Timezone atleta (P1-05): "oggi" lato server nel fuso del profilo,
 * con fallback dichiarato Europe/Rome (comportamento storico su Render).
 * Solo nomi IANA validi secondo Intl; niente offset inventati.
 */

export const DEFAULT_TIMEZONE = 'Europe/Rome';

export function validTimezone(value) {
  const tz = String(value || '').trim();
  if (!tz || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat('it-IT', { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

/** Fuso effettivo: profilo se valido, altrimenti default dichiarato. */
export function resolveTimezone(profile) {
  return validTimezone(profile?.timezone) || DEFAULT_TIMEZONE;
}

/** Data ISO (AAAA-MM-GG) di un istante nel fuso indicato. */
export function dayInTimezone(date = new Date(), timezone = DEFAULT_TIMEZONE) {
  const tz = validTimezone(timezone) || DEFAULT_TIMEZONE;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(date));
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Oggi ± offset giorni nel fuso indicato (aritmetica su data civile). */
export function isoDayInTimezone(offset = 0, timezone = DEFAULT_TIMEZONE, now = new Date()) {
  const today = dayInTimezone(now, timezone);
  const parsed = new Date(`${today}T12:00:00.000Z`);
  parsed.setUTCDate(parsed.getUTCDate() + Math.round(Number(offset) || 0));
  return parsed.toISOString().slice(0, 10);
}

/** Ora locale 0-23 nel fuso indicato (per finestre cron). */
export function hourInTimezone(date = new Date(), timezone = DEFAULT_TIMEZONE) {
  const tz = validTimezone(timezone) || DEFAULT_TIMEZONE;
  const hour = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, hour: '2-digit', hourCycle: 'h23'
  }).format(new Date(date));
  return Number(hour) % 24;
}
