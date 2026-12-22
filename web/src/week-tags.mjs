export const WEEK_TAGS = ['race', 'recovery'];
export const WEEK_TAG_LABELS = { race: 'Gara', recovery: 'Scarico' };

/** Etichetta settimanale: solo i valori previsti, altrimenti nessuna etichetta. */
export function weekTag(value) {
  if (typeof value !== 'string') return '';
  const tag = value.trim();
  return WEEK_TAGS.includes(tag) ? tag : '';
}

export function weekTagLabel(value) {
  const tag = weekTag(value);
  return tag ? WEEK_TAG_LABELS[tag] : '';
}
