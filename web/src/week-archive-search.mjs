import { weekTag } from './week-tags.mjs';

export function filterWeekArchive(weeks, weekFilter = 'all', noteFilter = 'all', query = '', fromDate = '', toDate = '') {
  const searchTerm = typeof query === 'string' ? query.trim().toLowerCase() : '';
  const archiveWeeks = Array.isArray(weeks) ? weeks : [];
  const startDate = typeof fromDate === 'string' ? fromDate : '';
  const endDate = typeof toDate === 'string' ? toDate : '';
  const validRange = !startDate || !endDate || startDate <= endDate;

  return archiveWeeks.filter((week) => {
    const note = typeof week?.note === 'string' ? week.note : '';
    const periodStart = typeof week?.from === 'string' ? week.from : '';
    const periodEnd = typeof week?.to === 'string' ? week.to : periodStart;
    const dateMatches = !startDate && !endDate
      ? true
      : validRange && Boolean(periodStart && periodEnd)
        && (!startDate || periodEnd >= startDate)
        && (!endDate || periodStart <= endDate);

    return dateMatches
      && (weekFilter === 'all' || weekTag(week?.tag) === weekFilter)
      && (noteFilter === 'all' || Boolean(note.trim()))
      && (!searchTerm || note.toLowerCase().includes(searchTerm));
  });
}

export function retainVisibleArchiveSelections(selectedPeriods, visibleWeeks) {
  const selected = Array.isArray(selectedPeriods) ? selectedPeriods : [];
  const visible = new Set((Array.isArray(visibleWeeks) ? visibleWeeks : [])
    .map((week) => String(week?.from || '')));
  const retained = selected.filter((period) => visible.has(period));
  return retained.length === selected.length ? selected : retained;
}
