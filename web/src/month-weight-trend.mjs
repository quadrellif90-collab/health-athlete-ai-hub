// Andamento del peso del mese: prepara le barre del grafico dai soli punti
// registrati (misure manuali e wellness già unite dal server, misura prioritaria
// a parità di data). Nessuna stima dei giorni mancanti; test in
// tests/month-weight-trend.test.mjs.

const num = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};
const round1 = (value) => Math.round(value * 10) / 10;

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
}

function daysInMonth(month) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(month || ''));
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]), 0)).getUTCDate();
}

function monthOf(date) {
  return date.slice(0, 7);
}

/**
 * Punti del peso del mese pronti per il grafico: barre solo per i giorni con
 * una rilevazione, altezza normalizzata tra il minimo e il massimo registrati
 * (20–100%). null se il mese non è valido o non ci sono rilevazioni.
 */
export function monthWeightTrend(weight, month) {
  const monthDays = daysInMonth(month);
  if (!monthDays) return null;
  const byDate = new Map();
  for (const point of Array.isArray(weight?.points) ? weight.points : []) {
    const date = validDate(point?.date);
    const kg = num(point?.kg);
    if (!date || monthOf(date) !== month || kg === null || kg <= 0) continue;
    const source = point?.source === 'misura' ? 'misura' : 'wellness';
    if (byDate.get(date)?.source === 'misura' && source !== 'misura') continue;
    byDate.set(date, { date, kg: round1(kg), source });
  }
  const points = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (!points.length) return { available: false, points: [], averageKg: null, days: 0, minKg: null, maxKg: null, daysInMonth: monthDays };
  const minKg = Math.min(...points.map((point) => point.kg));
  const maxKg = Math.max(...points.map((point) => point.kg));
  const span = maxKg - minKg;
  const chartPoints = points.map((point) => ({
    ...point,
    day: Number(point.date.slice(8, 10)),
    heightPercent: span <= 0 ? 60 : Math.round(20 + ((point.kg - minKg) / span) * 80)
  }));
  const averageKg = num(weight?.averageKg) ?? round1(points.reduce((sum, point) => sum + point.kg, 0) / points.length);
  const days = num(weight?.days) ?? points.length;
  return {
    available: true,
    points: chartPoints,
    averageKg,
    days: Math.round(days),
    minKg,
    maxKg,
    daysInMonth: monthDays
  };
}

/** Etichetta italiana breve di una data AAAA-MM-GG per l'asse del grafico. */
export function monthWeightDayLabel(date) {
  const valid = validDate(date);
  if (!valid) return '';
  const [, month, day] = valid.split('-');
  const months = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  return `${Number(day)} ${months[Number(month) - 1] || month}`;
}
