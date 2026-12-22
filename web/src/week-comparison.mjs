export function summarizeWeek(week) {
  const comparison = week?.comparison || {};
  const rows = Array.isArray(comparison.rows) ? comparison.rows : null;
  const unplanned = Array.isArray(comparison.unplanned) ? comparison.unplanned : null;

  return {
    plannedSessions: rows ? rows.filter((row) => row?.planned).length : null,
    completedSessions: rows && unplanned
      ? rows.filter((row) => row?.actual).length + unplanned.length
      : null,
    plannedLoad: comparison.plannedLoad ?? null,
    actualLoad: comparison.actualLoad ?? null,
    compliance: comparison.compliance == null || !Number.isFinite(Number(comparison.compliance))
      ? null
      : Number(comparison.compliance)
  };
}



const SUMMARY_METRICS = ['plannedSessions', 'completedSessions', 'plannedLoad', 'actualLoad', 'compliance'];

function numericValue(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function weekComparisonChanges(selected, comparison) {
  return Object.fromEntries(SUMMARY_METRICS.map((metric) => {
    const selectedValue = numericValue(selected?.[metric]);
    const comparisonValue = numericValue(comparison?.[metric]);
    if (selectedValue === null || comparisonValue === null) {
      return [metric, { delta: null, percentChange: null }];
    }

    const delta = selectedValue - comparisonValue;
    return [metric, {
      delta,
      percentChange: comparisonValue === 0 ? null : (delta / comparisonValue) * 100
    }];
  }));
}



export function weekComparisonLoadChart(periods) {
  const values = (Array.isArray(periods) ? periods : []).map((period, index) => ({
    key: period?.key || `periodo-${index}`,
    title: period?.title || `Periodo ${index + 1}`,
    plannedLoad: numericValue(period?.summary?.plannedLoad),
    actualLoad: numericValue(period?.summary?.actualLoad)
  }));
  const loads = values
    .flatMap((period) => [period.plannedLoad, period.actualLoad])
    .filter((load) => load !== null);

  return {
    periods: values,
    maxLoad: loads.length ? Math.max(...loads) : 0,
    hasData: loads.length > 0
  };
}
