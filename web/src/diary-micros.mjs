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
  if (value === null || value === undefined || value === '') return null;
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
