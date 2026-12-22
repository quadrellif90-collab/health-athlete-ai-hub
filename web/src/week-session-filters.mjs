function sportLabels(item) {
  return [...new Set([item?.sportGroup, item?.type]
    .filter((value) => typeof value === 'string' && value.trim())
    .map((value) => {
      const sport = value.trim();
      const normalized = sport.toLowerCase();
      if (/swim|nuoto/.test(normalized)) return 'Nuoto';
      if (/run|jog|corsa/.test(normalized)) return 'Corsa';
      if (/ride|cycl|bike|bici|gravel|mountain/.test(normalized)) return 'Bici';
      if (/weight|strength|workout|fitness|forza/.test(normalized)) return 'Forza';
      if (/walk|hike|cammino/.test(normalized)) return 'Cammino';
      return sport;
    }))];
}

export function weekSportOptions(week) {
  const comparison = week?.comparison || {};
  const rows = Array.isArray(comparison.rows) ? comparison.rows : [];
  const unplanned = Array.isArray(comparison.unplanned) ? comparison.unplanned : [];
  const sports = rows.flatMap((row) => [
    ...sportLabels(row?.planned),
    ...sportLabels(row?.actual)
  ]).concat(unplanned.flatMap(sportLabels));
  return [...new Set(sports)].sort((a, b) => a.localeCompare(b, 'it'));
}

export function filterWeekSessions(week, category = 'all', sport = '') {
  const comparison = week?.comparison || {};
  const rows = Array.isArray(comparison.rows) ? comparison.rows : [];
  const unplanned = Array.isArray(comparison.unplanned) ? comparison.unplanned : [];
  const matchesSport = (items) => !sport || items.some((item) => sportLabels(item).includes(sport));
  const visibleRows = rows.filter((row) => {
    if (!row?.planned || category === 'unplanned') return false;
    if (category === 'completed' && !row.actual) return false;
    if (category === 'missed' && row.actual && row.status !== 'missed') return false;
    return matchesSport([row.planned, row.actual]);
  });
  const visibleUnplanned = category === 'all' || category === 'completed' || category === 'unplanned'
    ? unplanned.filter((activity) => matchesSport([activity]))
    : [];
  return { rows: visibleRows, unplanned: visibleUnplanned };
}
