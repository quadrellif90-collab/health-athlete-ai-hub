const pad = (value) => String(value).padStart(2, '0');

/** Inizio del periodo di sette giorni che cade un anno prima, con il 29 febbraio riportato al 28. */
export function yearAgoStart(from) {
  if (typeof from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(from)) return '';
  const [year, month, day] = from.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
  const targetYear = year - 1;
  const lastDay = new Date(Date.UTC(targetYear, month, 0)).getUTCDate();
  const target = new Date(Date.UTC(targetYear, month - 1, Math.min(day, lastDay)));
  return `${target.getUTCFullYear()}-${pad(target.getUTCMonth() + 1)}-${pad(target.getUTCDate())}`;
}

function loadValue(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function difference(value, base) {
  if (value === null || base === null) return null;
  return value - base;
}

function percentChange(value, base) {
  const delta = difference(value, base);
  return delta === null || base === 0 ? null : (delta / base) * 100;
}

/** Carico del periodo selezionato contro lo stesso periodo di un anno prima. */
export function weekYearAgoComparison(selected, yearAgoWeek) {
  const planned = loadValue(selected?.plannedLoad);
  const actual = loadValue(selected?.actualLoad);
  const plannedLoad = loadValue(yearAgoWeek?.comparison?.plannedLoad);
  const actualLoad = loadValue(yearAgoWeek?.comparison?.actualLoad);
  return {
    available: plannedLoad !== null || actualLoad !== null,
    plannedLoad,
    actualLoad,
    plannedDelta: difference(planned, plannedLoad),
    actualDelta: difference(actual, actualLoad),
    plannedPercent: percentChange(planned, plannedLoad),
    actualPercent: percentChange(actual, actualLoad)
  };
}
