// Promemoria serale del diario alimentare: parte solo se oggi, nel fuso
// dell’atleta, non è registrato nessun pasto. Nessun I/O, testato in
// tests/diary-reminder.test.mjs.
import { dayInTimezone, hourInTimezone, resolveTimezone } from './timezone.mjs';

export const DIARY_REMINDER_START_HOUR = 20;

/** Data civile AAAA-MM-GG del promemoria se è sera (dalle 20:00), altrimenti ''. */
export function diaryReminderPeriod(now = new Date(), timezone = null) {
  const tz = resolveTimezone({ timezone });
  if (hourInTimezone(now, tz) < DIARY_REMINDER_START_HOUR) return '';
  return dayInTimezone(now, tz);
}

/** Vero se il giorno ha almeno un pasto registrato valido. */
export function hasDiaryMeals(state, date) {
  const meals = state?.nutrition?.[date]?.meals;
  return Array.isArray(meals) && meals.some((meal) => meal && typeof meal === 'object' && !Array.isArray(meal));
}

/**
 * Controllo per utente: dovuto solo la sera (dalle 20:00 locali) e solo se
 * il diario del giorno è ancora vuoto.
 */
export function diaryReminderCheck(state, now = new Date()) {
  const timezone = resolveTimezone(state?.profile);
  const period = diaryReminderPeriod(now, timezone);
  if (!period) return { due: false, reason: 'fuori-finestra', period: '', timezone };
  if (hasDiaryMeals(state, period)) return { due: false, reason: 'diario-compilato', period, timezone };
  return { due: true, reason: null, period, timezone };
}

/**
 * Oggetto e testo email + payload push del promemoria serale. `period` è la
 * data civile AAAA-MM-GG nel fuso dell’atleta; null se non valida.
 */
export function diaryReminderContent(profile, period) {
  const date = String(period || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const rawName = profile?.displayName ?? profile?.name;
  const name = String(rawName || 'Atleta').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Atleta';
  const text = [
    `Ciao ${name},`,
    '',
    `oggi (${date}) non hai ancora registrato nessun pasto nel diario alimentare.`,
    'Apri Health Athlete AI Hub → Nutrizione → Diario per aggiungere colazione, pranzo, cena o spuntini.',
    '',
    'Ricevi questo promemoria perché hai attivato «Promemoria diario» in Integrazioni → Avvisi email allenamento.'
  ].join('\n');
  const pushText = 'Nessun pasto registrato oggi nel diario. Apri Nutrizione → Diario per aggiungerli.';
  return {
    period: date,
    subject: `Health Athlete AI Hub — promemoria diario · ${date}`,
    text,
    push: { kind: 'diary-reminder', title: 'Promemoria diario', text: pushText, url: '/' }
  };
}
