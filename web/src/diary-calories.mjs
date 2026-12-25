// Calorie degli ultimi 14 giorni dal diario: barre solo per i giorni con pasti
// registrati, nessuno zero inventato; target opzionale per la linea.
// Modulo puro, testato in tests/diary-calories.test.mjs.

export const DIARY_CALORIES_DAYS = 14;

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

function toNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/**
 * Serie degli ultimi 14 giorni con totale calorie per i soli giorni registrati,
 * altezze normalizzate e percentuale della linea target quando disponibile.
 */
export function diaryCalorieChart(nutrition, today, options = {}) {
  if (!isIsoDate(today)) return null;
  const source = nutrition && typeof nutrition === 'object' && !Array.isArray(nutrition) ? nutrition : {};
  const targetRaw = toNumber(options?.targetKcal);
  const targetKcal = targetRaw !== null && targetRaw > 0 ? Math.round(targetRaw) : null;
  const days = [];
  for (let offset = DIARY_CALORIES_DAYS - 1; offset >= 0; offset--) {
    const date = addDaysIso(today, -offset);
    const day = source[date];
    const meals = day && typeof day === 'object' && Array.isArray(day.meals)
      ? day.meals.filter((item) => item && typeof item === 'object' && !Array.isArray(item))
      : [];
    if (!meals.length) {
      days.push({ date, logged: false, kcal: null, count: 0, heightPercent: 0 });
      continue;
    }
    let total = 0;
    for (const meal of meals) {
      const kcal = toNumber(meal.kcal);
      if (kcal !== null) total += kcal;
    }
    days.push({ date, logged: true, kcal: Math.round(total), count: meals.length, heightPercent: 0 });
  }
  const loggedDays = days.filter((day) => day.logged);
  const maxKcal = loggedDays.length ? Math.max(...loggedDays.map((day) => day.kcal)) : null;
  const scaleMax = Math.max(1, maxKcal ?? 0, targetKcal ?? 0) * 1.05;
  for (const day of days) {
    if (!day.logged || day.kcal <= 0) {
      day.heightPercent = 0;
      continue;
    }
    day.heightPercent = Math.min(100, Math.max(4, Math.round((day.kcal / scaleMax) * 100)));
  }
  const targetPercent = targetKcal !== null
    ? Math.min(100, Math.max(0, Math.round((targetKcal / scaleMax) * 100)))
    : null;
  return {
    days,
    daysWithData: loggedDays.length,
    maxKcal,
    targetKcal,
    targetPercent
  };
}
