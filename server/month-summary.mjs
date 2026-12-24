// Riepilogo mensile dell'allenamento: riusa la stessa logica settimanale
// (confronto piano/fatto, recupero, aderenza alimentare) su un mese di
// calendario. Solo dati registrati; valori mancanti restano null, mai stimati.

import { weekPlanVsActual } from './planning.mjs';
import { recoverySummary, completedSessions, sportLabel, weekSportLoad } from './week-insights.mjs';
import { adherenceRange } from './fueling.mjs';

const pad = (value) => String(value).padStart(2, '0');
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const addDays = (date, days) => {
  const [year, month, day] = date.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day));
  next.setUTCDate(next.getUTCDate() + days);
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
};
const validDate = (date) => {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
};
const countList = (value) => (Array.isArray(value) ? value.length : 0);

/** Intervallo del mese AAAA-MM; null se formato o mese non sono validi. */
export function monthRange(month) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, m] = month.split('-').map(Number);
  if (year < 2000 || year > 2200) return null;
  const days = new Date(Date.UTC(year, m, 0)).getUTCDate();
  return { month, from: `${month}-01`, to: `${month}-${pad(days)}`, days };
}

/** Chiave AAAA-MM del mese precedente; null se il mese non è valido o esce dall'intervallo. */
export function previousMonth(month) {
  const range = monthRange(month);
  if (!range) return null;
  const [year, m] = range.month.split('-').map(Number);
  const prev = new Date(Date.UTC(year, m - 2, 1));
  const key = `${prev.getUTCFullYear()}-${pad(prev.getUTCMonth() + 1)}`;
  return monthRange(key) ? key : null;
}

/** Periodi di sette giorni dall'inizio del mese, con l'ultimo tagliato a fine mese. */
export function monthWeekSegments(from, to) {
  const segments = [];
  if (!validDate(from) || !validDate(to) || from > to) return segments;
  for (let cursor = from; cursor <= to && segments.length < 6; cursor = addDays(cursor, 7)) {
    const candidate = addDays(cursor, 6);
    segments.push({ from: cursor, to: candidate <= to ? candidate : to });
  }
  return segments;
}

/** Peso registrato nel mese: misure manuali e wellness (a parità di data vince la misura). */
export function monthWeightSummary(state, from, to) {
  const byDate = new Map();
  for (const row of Array.isArray(state?.intervals?.wellness) ? state.intervals.wellness : []) {
    const date = validDate(row?.date) ? row.date : null;
    const kg = num(row?.weightKg);
    if (date && date >= from && date <= to && kg !== null && kg > 0) byDate.set(date, { date, kg, source: 'wellness' });
  }
  for (const row of Array.isArray(state?.body?.measurements) ? state.body.measurements : []) {
    const date = validDate(row?.date) ? row.date : null;
    const kg = num(row?.weightKg);
    if (date && date >= from && date <= to && kg !== null && kg > 0) byDate.set(date, { date, kg, source: 'misura' });
  }
  const rows = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const points = rows.map((row) => ({ date: row.date, kg: Math.round(row.kg * 10) / 10, source: row.source }));
  if (!rows.length) return { latest: null, averageKg: null, days: 0, points: [] };
  const latest = rows[rows.length - 1];
  return {
    latest: { date: latest.date, kg: Math.round(latest.kg * 10) / 10, source: latest.source },
    averageKg: Math.round((rows.reduce((sum, row) => sum + row.kg, 0) / rows.length) * 10) / 10,
    days: rows.length,
    points
  };
}

function monthNoteEntry(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const text = typeof value.text === 'string' ? value.text.trim() : '';
  if (!text || text.length > 2000) return null;
  const savedAt = typeof value.savedAt === 'string' && !Number.isNaN(Date.parse(value.savedAt)) ? value.savedAt : null;
  return { text, savedAt };
}

function monthNotes(activities, weekNotes, analysisNotes, from, to) {
  const notes = [];
  for (const [period, text] of Object.entries(weekNotes && typeof weekNotes === 'object' ? weekNotes : {})) {
    if (typeof text !== 'string' || !text.trim()) continue;
    const date = validDate(String(period)) ? String(period) : null;
    if (date && date >= from && date <= to) notes.push({ kind: 'week', date, text: text.trim() });
  }
  for (const activity of activities) {
    const text = typeof analysisNotes?.[activity?.id] === 'string' ? analysisNotes[activity.id].trim() : '';
    if (text) notes.push({ kind: 'analysis', date: activity.date, name: activity.name || 'Attività', text });
  }
  return notes.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
}

function hardestSessions(activities) {
  return activities
    .map((activity) => ({ activity, load: num(activity?.load) }))
    .filter((row) => row.load !== null && row.load > 0)
    .sort((a, b) => b.load - a.load || String(b.activity.date).localeCompare(String(a.activity.date)))
    .slice(0, 5)
    .map(({ activity, load }) => ({
      id: activity.id ?? null,
      date: activity.date,
      name: activity.name || 'Attività',
      sport: sportLabel(activity),
      load,
      movingMin: num(activity.movingMin)
    }));
}

/**
 * Riepilogo del mese: carico pianificato/svolto e sessioni con la stessa
 * logica del confronto settimanale, carico per sport, recupero, peso,
 * aderenza alimentare, sedute più dure e note salvate nel mese.
 */
export function buildMonthSummary({ state, month, today, weekNotes = {}, analysisNotes = {} } = {}) {
  const range = monthRange(month);
  if (!range) return null;
  const st = state && typeof state === 'object' ? state : {};
  const activities = Array.isArray(st.intervals?.activities) ? st.intervals.activities : [];
  const events = Array.isArray(st.intervals?.events) ? st.intervals.events : [];
  const analyses = Array.isArray(st.analyses) ? st.analyses : [];
  const wellness = Array.isArray(st.intervals?.wellness) ? st.intervals.wellness : [];
  const day = validDate(today) ? today : range.to;
  const comparison = weekPlanVsActual(events, activities, analyses, range.from, range.to);
  const weeks = monthWeekSegments(range.from, range.to).map((segment, index) => {
    const segmentComparison = weekPlanVsActual(events, activities, analyses, segment.from, segment.to);
    return {
      index: index + 1,
      from: segment.from,
      to: segment.to,
      plannedLoad: segmentComparison.plannedLoad ?? null,
      actualLoad: segmentComparison.actualLoad ?? null,
      compliance: segmentComparison.compliance ?? null,
      plannedSessions: countList(segmentComparison.rows),
      completedSessions: completedSessions(segmentComparison)
    };
  });
  const recovery = recoverySummary(wellness, range.from, range.to);
  const weight = monthWeightSummary(st, range.from, range.to);
  const nutritionEnd = day < range.from ? null : (day < range.to ? day : range.to);
  const nutritionRaw = nutritionEnd ? adherenceRange(st, range.from, nutritionEnd, day) : null;
  const nutrition = nutritionRaw ? {
    loggedDays: nutritionRaw.loggedDays,
    of: nutritionRaw.of,
    avgKcal: nutritionRaw.avgKcal,
    proteinTarget: nutritionRaw.proteinTarget,
    proteinDaysHit: nutritionRaw.proteinDaysHit,
    avgWaterMl: nutritionRaw.avgWaterMl,
    source: nutritionRaw.source
  } : {
    loggedDays: 0, of: 0, avgKcal: null, proteinTarget: null, proteinDaysHit: null, avgWaterMl: null, source: 'diario utente'
  };
  const monthActivities = activities.filter((activity) => validDate(activity?.date) && activity.date >= range.from && activity.date <= range.to);
  const savedMonthNotes = st.monthNotes && typeof st.monthNotes === 'object' && !Array.isArray(st.monthNotes) ? st.monthNotes : {};
  return {
    month: range.month,
    from: range.from,
    to: range.to,
    today: day,
    summary: {
      plannedLoad: comparison.plannedLoad ?? null,
      actualLoad: comparison.actualLoad ?? null,
      compliance: comparison.compliance ?? null,
      plannedSessions: countList(comparison.rows),
      completedSessions: completedSessions(comparison)
    },
    weeks,
    sportLoad: weekSportLoad(comparison) || [],
    recovery,
    weight,
    nutrition,
    hardest: hardestSessions(monthActivities),
    notes: monthNotes(monthActivities, weekNotes, analysisNotes, range.from, range.to),
    monthNote: monthNoteEntry(savedMonthNotes[range.month])
  };
}
