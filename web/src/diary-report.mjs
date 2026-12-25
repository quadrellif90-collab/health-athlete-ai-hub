// CSV del diario alimentare: tutte le voci registrate, ordinate per data,
// con escaping e protezione dalle formule come gli altri report.

const COLUMNS = ['date', 'meal', 'name', 'grams', 'kcal', 'protein_g', 'carbs_g', 'fat_g'];

function numberOrNull(value) {
  return value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
}

function csvCell(value) {
  if (value == null) return '""';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '""';
  const text = String(value);
  const safe = /^[\s]*[=+@-]/u.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function csvRow(values) {
  return values.map(csvCell).join(',');
}

/** Tutti gli alimenti registrati nel diario, una voce per riga, ordinati per data. */
export function diaryRows(state) {
  const nutrition = state && typeof state === 'object' && state.nutrition && typeof state.nutrition === 'object' && !Array.isArray(state.nutrition)
    ? state.nutrition
    : {};
  const rows = [];
  for (const date of Object.keys(nutrition).sort()) {
    const day = nutrition[date];
    const meals = day && typeof day === 'object' && Array.isArray(day.meals) ? day.meals : [];
    for (const meal of meals) {
      if (!meal || typeof meal !== 'object' || Array.isArray(meal)) continue;
      rows.push({
        date,
        meal: meal.meal == null ? '' : String(meal.meal),
        name: meal.name == null ? '' : String(meal.name),
        grams: numberOrNull(meal.grams),
        kcal: numberOrNull(meal.kcal),
        protein: numberOrNull(meal.protein),
        carbs: numberOrNull(meal.carbs),
        fat: numberOrNull(meal.fat)
      });
    }
  }
  return rows;
}

/** CSV del diario alimentare completo, con intestazione; vuoto se non ci sono pasti. */
export function diaryCsv(state) {
  const lines = [COLUMNS.join(',')];
  for (const row of diaryRows(state)) {
    lines.push(csvRow([row.date, row.meal, row.name, row.grams, row.kcal, row.protein, row.carbs, row.fat]));
  }
  return lines.join('\n');
}
