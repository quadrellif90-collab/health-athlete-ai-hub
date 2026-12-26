/**
 * Micronutrienti di una voce del diario: fibre, zuccheri e sodio già salvati
 * (grammi, come la ricerca alimenti) e testo «non disponibile» se mancano.
 * Modulo puro, testato in tests/diary-micros.test.mjs.
 */

export const DIARY_MICRO_FIELDS = Object.freeze([
  Object.freeze({ key: 'fiber', label: 'Fibre', digits: 1 }),
  Object.freeze({ key: 'sugar', label: 'Zuccheri', digits: 1 }),
  Object.freeze({ key: 'sodium', label: 'Sodio', digits: 2 })
]);

export const DIARY_MICRO_MISSING = 'non disponibile';

function savedNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Testo italiano del valore in grammi (massimo `digits` decimali) o «non disponibile». */
export function formatDiaryMicro(value, digits = 1) {
  const n = savedNumber(value);
  if (n === null) return DIARY_MICRO_MISSING;
  const max = Number.isInteger(digits) ? Math.max(0, Math.min(3, digits)) : 1;
  const text = new Intl.NumberFormat('it-IT', { maximumFractionDigits: max }).format(n);
  return `${text} g`;
}

function roundTo(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** Righe fibre, zuccheri e sodio di un alimento del diario; l'input non viene modificato. */
export function diaryMicroRows(meal) {
  const source = meal && typeof meal === 'object' && !Array.isArray(meal) ? meal : {};
  return DIARY_MICRO_FIELDS.map((field) => ({
    key: field.key,
    label: field.label,
    available: savedNumber(source[field.key]) !== null,
    text: formatDiaryMicro(source[field.key], field.digits)
  }));
}

/**
 * Totali giornalieri di fibre, zuccheri e sodio dai soli valori salvati:
 * somma i valori presenti e lascia «non disponibile» un nutriente che nessun
 * pasto riporta. L'input non viene modificato.
 */
export function diaryMicroTotals(meals) {
  const items = Array.isArray(meals) ? meals.filter((meal) => meal && typeof meal === 'object' && !Array.isArray(meal)) : [];
  return DIARY_MICRO_FIELDS.map((field) => {
    let total = 0;
    let count = 0;
    for (const meal of items) {
      const value = savedNumber(meal[field.key]);
      if (value === null) continue;
      total += value;
      count += 1;
    }
    const available = count > 0;
    const rounded = available ? roundTo(total, field.digits) : null;
    return {
      key: field.key,
      label: field.label,
      available,
      total: rounded,
      text: available ? formatDiaryMicro(rounded, field.digits) : DIARY_MICRO_MISSING
    };
  });
}
