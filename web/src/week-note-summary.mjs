/** Note salvate nei periodi rivisti e la più recente precedente a quello selezionato. */
export function weekNoteSummary(periods, currentPeriod) {
  const list = (Array.isArray(periods) ? periods : [])
    .filter((period) => period && typeof period.from === 'string' && period.from)
    .map((period) => ({ from: period.from, note: typeof period.note === 'string' ? period.note.trim() : '' }));
  const withNote = list.filter((period) => period.note);
  const earlier = withNote
    .filter((period) => period.from < String(currentPeriod || ''))
    .sort((a, b) => (a.from < b.from ? 1 : -1));

  return {
    count: withNote.length,
    periods: list.length,
    jumpTo: earlier.length ? earlier[0].from : null
  };
}
