/**
 * Raggruppa i pasti di oggi per pasto con subtotali di calorie e macro.
 * Modulo puro, testato in tests/diary-groups.test.mjs.
 */

export const MEAL_ORDER = ['colazione', 'spuntino', 'pranzo', 'merenda', 'cena'];
export const MEAL_LABELS = {
  colazione: 'Colazione',
  spuntino: 'Spuntino',
  pranzo: 'Pranzo',
  merenda: 'Merenda',
  cena: 'Cena'
};

function number(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function totalsOf(items) {
  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  for (const item of items) {
    kcal += number(item?.kcal);
    protein += number(item?.protein);
    carbs += number(item?.carbs);
    fat += number(item?.fat);
  }
  return { kcal: Math.round(kcal), protein: Math.round(protein), carbs: Math.round(carbs), fat: Math.round(fat) };
}

/** Etichetta italiana del pasto; valori sconosciuti restano visibili con iniziale maiuscola. */
export function mealLabel(value) {
  const key = String(value ?? '').trim().toLowerCase();
  if (MEAL_LABELS[key]) return MEAL_LABELS[key];
  if (!key) return 'Altro';
  return `${key.charAt(0).toUpperCase()}${key.slice(1)}`;
}

/** Gruppi dei pasti presenti (nell’ordine colazione, spuntino, pranzo, merenda, cena) e totale del giorno. */
export function groupDayMeals(meals) {
  const items = Array.isArray(meals) ? meals.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) : [];
  const byMeal = new Map();
  for (const item of items) {
    const key = typeof item.meal === 'string' ? item.meal.trim().toLowerCase() : '';
    if (!byMeal.has(key)) byMeal.set(key, []);
    byMeal.get(key).push(item);
  }
  const keys = [
    ...MEAL_ORDER.filter((key) => byMeal.has(key)),
    ...[...byMeal.keys()].filter((key) => !MEAL_ORDER.includes(key))
  ];
  const groups = keys.map((key) => {
    const groupItems = byMeal.get(key) || [];
    return {
      meal: key,
      label: mealLabel(key),
      items: groupItems,
      totals: totalsOf(groupItems),
      count: groupItems.length
    };
  });
  return { groups, totals: totalsOf(items) };
}
