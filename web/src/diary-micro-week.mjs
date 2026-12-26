// Andamento settimanale di fibre, zuccheri e sodio dal diario: totali giornalieri
// degli ultimi 7 giorni dai soli pasti registrati, «non disponibile» dove mancano
// i valori, barre normalizzate per nutriente e nessuna stima.
// Modulo puro, testato in tests/diary-micro-week.test.mjs.

import { DIARY_MICRO_FIELDS, diaryMicroTotals } from './diary-micros.mjs';

export const DIARY_MICRO_WEEK_DAYS = 7;

function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function addDaysIso(value, offset) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + offset);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function mealsOf(source, date) {
  const day = source[date];
  if (!day || typeof day !== 'object' || Array.isArray(day) || !Array.isArray(day.meals)) return [];
  return day.meals.filter((item) => item && typeof item === 'object' && !Array.isArray(item));
}

/**
 * Serie degli ultimi 7 giorni con, per ogni nutriente, il totale giornaliero
 * calcolato da `diaryMicroTotals` (solo valori salvati) e l'altezza della barra
 * normalizzata sul massimo del nutriente. Giorni senza pasti o senza valori
 * restano «non disponibile» con barra a zero.
 */
export function diaryMicroWeek(nutrition, today) {
  if (!isIsoDate(today)) return null;
  const source = nutrition && typeof nutrition === 'object' && !Array.isArray(nutrition) ? nutrition : {};
  const days = [];
  for (let offset = DIARY_MICRO_WEEK_DAYS - 1; offset >= 0; offset--) {
    const date = addDaysIso(today, -offset);
    const meals = mealsOf(source, date);
    days.push({ date, logged: meals.length > 0, totals: diaryMicroTotals(meals) });
  }
  const nutrients = DIARY_MICRO_FIELDS.map((field, index) => {
    const entries = days.map((day) => {
      const row = day.totals[index];
      return {
        date: day.date,
        available: row.available,
        total: row.total,
        text: row.text,
        heightPercent: 0
      };
    });
    const positive = entries.filter((entry) => entry.available && entry.total > 0).map((entry) => entry.total);
    const max = positive.length ? Math.max(...positive) : null;
    const scaleMax = Math.max(1, max ?? 0) * 1.05;
    for (const entry of entries) {
      if (!entry.available || !(entry.total > 0)) {
        entry.heightPercent = 0;
        continue;
      }
      entry.heightPercent = Math.min(100, Math.max(4, Math.round((entry.total / scaleMax) * 100)));
    }
    return {
      key: field.key,
      label: field.label,
      daysWithData: entries.filter((entry) => entry.available).length,
      days: entries
    };
  });
  return {
    daysWithData: days.filter((day) => day.logged).length,
    nutrients
  };
}
