export const WEEK_TAGS = ['race', 'recovery'];

/** Etichetta di un periodo: settimana di gara o di scarico. */
export function normalizeWeekTag(value) {
  if (typeof value !== 'string') return null;
  const tag = value.trim();
  return WEEK_TAGS.includes(tag) ? tag : null;
}
