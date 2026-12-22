import { summarizeWeek } from './week-comparison.mjs';
import { weekTag } from './week-tags.mjs';

/** Carico pianificato e svolto per il periodo selezionato e i tre precedenti. */
function loadValue(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function weekLoadTrend(weeks) {
  const list = (Array.isArray(weeks) ? weeks : []).slice(-4);
  const periods = list.map((week, index) => {
    const summary = summarizeWeek(week);
    return {
      key: week?.from || `periodo-${index}`,
      from: week?.from || '',
      to: week?.to || '',
      plannedLoad: loadValue(week?.comparison?.plannedLoad),
      actualLoad: loadValue(week?.comparison?.actualLoad),
      plannedSessions: summary.plannedSessions,
      completedSessions: summary.completedSessions,
      tag: weekTag(week?.tag),
      selected: index === list.length - 1
    };
  });
  const values = periods
    .flatMap((period) => [period.plannedLoad, period.actualLoad])
    .filter((value) => value !== null);
  const selected = periods.length ? periods[periods.length - 1] : null;
  const earlier = periods.slice(0, -1);
  const sessionCounts = periods.flatMap((period) => [period.plannedSessions, period.completedSessions]);
  const availableSessionCounts = sessionCounts.filter((count) => count !== null);

  return {
    periods,
    maxLoad: values.length ? Math.max(...values) : 0,
    hasData: values.length > 0,
    maxSessions: availableSessionCounts.length ? Math.max(...availableSessionCounts) : 0,
    hasSessions: sessionCounts.some((count) => count > 0),
    hasSessionData: sessionCounts.some((count) => count !== null),
    hasSessionGaps: sessionCounts.some((count) => count === null),
    average: weekAverageComparison(selected, earlier)
  };
}

/** Carico del periodo selezionato contro la media dei tre periodi precedenti. */
function weekAverageComparison(selected, earlier) {
  const previous = earlier.filter((period) => period.plannedLoad !== null || period.actualLoad !== null);
  const plannedAverage = average(previous.map((period) => period.plannedLoad));
  const actualAverage = average(previous.map((period) => period.actualLoad));
  const planned = selected?.plannedLoad ?? null;
  const actual = selected?.actualLoad ?? null;
  return {
    available: previous.length > 0,
    periods: previous.length,
    plannedLoad: plannedAverage,
    actualLoad: actualAverage,
    plannedDelta: difference(planned, plannedAverage),
    actualDelta: difference(actual, actualAverage),
    plannedPercent: percentChange(planned, plannedAverage),
    actualPercent: percentChange(actual, actualAverage)
  };
}

function average(values) {
  const usable = values.filter((value) => value !== null);
  if (!usable.length) return null;
  return usable.reduce((total, value) => total + value, 0) / usable.length;
}

function difference(value, base) {
  if (value === null || base === null) return null;
  return value - base;
}

function percentChange(value, base) {
  const delta = difference(value, base);
  return delta === null || base === 0 ? null : (delta / base) * 100;
}
