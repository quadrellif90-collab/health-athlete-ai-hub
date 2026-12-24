import test from 'node:test';
import assert from 'node:assert/strict';
import { monthRange, previousMonth, monthWeekSegments, monthWeightSummary, buildMonthSummary } from '../server/month-summary.mjs';

const state = {
  profile: { timezone: 'UTC' },
  diet: { proteinPerKg: 2 },
  intervals: {
    events: [
      { id: 'e1', date: '2026-12-02', name: 'Soglia', load: 100, movingMin: 60, sportGroup: 'Bici' },
      { id: 'e2', date: '2026-12-05', name: 'Lungo', load: 120, movingMin: 120, sportGroup: 'Bici' },
      { id: 'e3', date: '2026-12-09', name: 'Forza', load: 50, movingMin: 45 },
      { id: 'e4', date: '2026-11-30', name: 'Fuori mese', load: 80, movingMin: 60 }
    ],
    activities: [
      { id: 'a1', date: '2026-12-02', name: 'Soglia', load: 95, movingMin: 55, sportGroup: 'Bici' },
      { id: 'a2', date: '2026-12-05', name: 'Lungo', load: 130, movingMin: 125, sportGroup: 'Bici' },
      { id: 'a3', date: '2026-12-12', name: 'Ripetute', load: 110, movingMin: 50, sportGroup: 'Corsa' },
      { id: 'a4', date: '2026-12-18', name: 'Recupero', load: 40, movingMin: 40, sportGroup: 'Bici' },
      { id: 'a5', date: '2026-12-20', name: 'Extra', load: 70, movingMin: 70 },
      { id: 'a6', date: '2026-12-22', name: 'Ultra', load: 160, movingMin: 180, sportGroup: 'Bici' },
      { id: 'a7', date: '2026-12-24', name: 'Fuori oggi', load: 90, movingMin: 60, sportGroup: 'Bici' },
      { id: 'a8', date: '2026-11-29', name: 'Novembre', load: 200, movingMin: 200, sportGroup: 'Bici' }
    ],
    wellness: [
      { date: '2026-12-01', sleepHours: 7.5, hrv: 50, weightKg: 75, source: 'intervals' },
      { date: '2026-12-02', sleepHours: 6.5, hrv: 44, weightKg: 74.8, source: 'intervals' },
      { date: '2026-12-03', sleepHours: 7, hrv: 48, weightKg: 74.6, source: 'intervals' },
      { date: '2026-11-30', sleepHours: 9, hrv: 99, weightKg: 80, source: 'intervals' }
    ]
  },
  body: { measurements: [{ date: '2026-12-01', weightKg: 74.9 }, { date: '2026-12-15', weightKg: 74.2 }] },
  nutrition: {
    '2026-12-01': { meals: [{ kcal: 2200, protein: 150 }], waterMl: 2000 },
    '2026-12-02': { meals: [{ kcal: 1800, protein: 100 }], waterMl: 1500 },
    '2026-12-21': { meals: [{ kcal: 9999, protein: 999 }], waterMl: 9999 }
  },
  analyses: []
};

test('intervallo mese valido, anno bisestile e periodi di sette giorni', () => {
  assert.deepEqual(monthRange('2024-02'), { month: '2024-02', from: '2024-02-01', to: '2024-02-29', days: 29 });
  assert.deepEqual(monthRange('2026-02'), { month: '2026-02', from: '2026-02-01', to: '2026-02-28', days: 28 });
  assert.equal(monthRange('2026-13'), null);
  assert.equal(monthRange('2026-1'), null);
  assert.equal(monthRange(null), null);
  assert.equal(previousMonth('2026-12'), '2026-11');
  assert.equal(previousMonth('2026-01'), '2025-12');
  assert.equal(previousMonth('2026-03'), '2026-02');
  assert.equal(previousMonth('2000-01'), null);
  assert.equal(previousMonth('2026-13'), null);
  assert.equal(previousMonth(null), null);
  assert.deepEqual(monthWeekSegments('2026-12-01', '2026-12-31'), [
    { from: '2026-12-01', to: '2026-12-07' },
    { from: '2026-12-08', to: '2026-12-14' },
    { from: '2026-12-15', to: '2026-12-21' },
    { from: '2026-12-22', to: '2026-12-28' },
    { from: '2026-12-29', to: '2026-12-31' }
  ]);
});

test('riepilogo mensile: carico e sessioni con la stessa logica settimanale', () => {
  const out = buildMonthSummary({
    state,
    month: '2026-12',
    today: '2026-12-20',
    weekNotes: { '2026-12-07': 'Settimana solida', '2026-11-30': 'Novembre' },
    analysisNotes: { a1: 'Nota analisi', a8: 'Fuori mese' }
  });
  assert.equal(out.month, '2026-12');
  assert.deepEqual([out.from, out.to], ['2026-12-01', '2026-12-31']);
  assert.deepEqual(out.summary, {
    plannedLoad: 270,
    actualLoad: 695,
    compliance: 2.6,
    plannedSessions: 3,
    completedSessions: 7
  });
  assert.equal(out.weeks.length, 5);
  assert.equal(out.weeks.reduce((sum, w) => sum + w.actualLoad, 0), 695);
  assert.equal(out.weeks.reduce((sum, w) => sum + w.plannedLoad, 0), 270);
  assert.equal(out.weeks[0].plannedLoad, 220);
  assert.equal(out.weeks[0].actualLoad, 225);
  assert.equal(out.weeks[4].from, '2026-12-29');
  assert.equal(out.weeks[4].to, '2026-12-31');
  assert.equal(out.weeks[4].plannedLoad, 0);
  assert.equal(out.weeks[4].compliance, null);
});

test('recupero, peso, nutrizione, sedute più dure e note del mese', () => {
  const out = buildMonthSummary({
    state,
    month: '2026-12',
    today: '2026-12-20',
    weekNotes: { '2026-12-07': 'Settimana solida', '2026-11-30': 'Novembre' },
    analysisNotes: { a1: 'Nota analisi', a8: 'Fuori mese' }
  });
  assert.equal(out.recovery.sleepHours.average, 7);
  assert.equal(out.recovery.sleepHours.days, 3);
  assert.deepEqual(out.recovery.sleepHours.sources, ['intervals']);
  assert.equal(out.recovery.hrv.average, 47.3);
  assert.equal(out.recovery.hrv.days, 3);
  assert.deepEqual(out.weight.latest, { date: '2026-12-15', kg: 74.2, source: 'misura' });
  assert.equal(out.weight.averageKg, 74.6);
  assert.equal(out.weight.days, 4);
  assert.deepEqual(out.weight.points, [
    { date: '2026-12-01', kg: 74.9, source: 'misura' },
    { date: '2026-12-02', kg: 74.8, source: 'wellness' },
    { date: '2026-12-03', kg: 74.6, source: 'wellness' },
    { date: '2026-12-15', kg: 74.2, source: 'misura' }
  ]);
  assert.equal(out.nutrition.of, 20, 'mese corrente: solo giorni fino a oggi');
  assert.equal(out.nutrition.loggedDays, 2);
  assert.equal(out.nutrition.avgKcal, 2000);
  assert.equal(out.nutrition.proteinTarget, 148);
  assert.equal(out.nutrition.proteinDaysHit, 1);
  assert.equal(out.nutrition.avgWaterMl, 1750);
  assert.deepEqual(out.hardest.map((s) => s.name), ['Ultra', 'Lungo', 'Ripetute', 'Soglia', 'Fuori oggi']);
  assert.deepEqual(out.hardest[0], { id: 'a6', date: '2026-12-22', name: 'Ultra', sport: 'Bici', load: 160, movingMin: 180 });
  assert.deepEqual(out.notes.map((n) => [n.kind, n.date, n.text]), [
    ['analysis', '2026-12-02', 'Nota analisi'],
    ['week', '2026-12-07', 'Settimana solida']
  ]);
});

test('mese passato: aderenza su tutto il mese e pesi solo del periodo', () => {
  const out = buildMonthSummary({ state, month: '2026-11', today: '2026-12-20' });
  assert.equal(out.summary.plannedLoad, 80);
  assert.equal(out.summary.actualLoad, 200);
  assert.equal(out.weight.latest.date, '2026-11-30');
  assert.equal(out.weight.averageKg, 80);
  assert.equal(out.nutrition.of, 30);
  assert.equal(out.nutrition.loggedDays, 0);
  assert.equal(out.nutrition.avgKcal, null);
  assert.deepEqual(out.hardest.map((s) => s.name), ['Novembre']);
  assert.deepEqual(out.notes, []);
});

test('mese vuoto: valori assenti restano null o non disponibili, niente stime', () => {
  const out = buildMonthSummary({ state: {}, month: '2026-11', today: '2026-12-24' });
  assert.deepEqual(out.summary, { plannedLoad: 0, actualLoad: 0, compliance: null, plannedSessions: 0, completedSessions: 0 });
  assert.equal(out.recovery.sleepHours.average, null);
  assert.equal(out.recovery.hrv.average, null);
  assert.deepEqual(out.weight, { latest: null, averageKg: null, days: 0, points: [] });
  assert.equal(out.nutrition.loggedDays, 0);
  assert.equal(out.nutrition.avgKcal, null);
  assert.equal(out.nutrition.proteinDaysHit, null);
  assert.deepEqual(out.hardest, []);
  assert.deepEqual(out.notes, []);
  assert.equal(buildMonthSummary({ state: {}, month: 'bad', today: '2026-12-24' }), null);
  assert.equal(buildMonthSummary({ state: {}, month: '2026-11', today: '2026-12-24' }).monthNote, null);
  assert.deepEqual(monthWeightSummary({}, '2026-12-01', '2026-12-31'), { latest: null, averageKg: null, days: 0, points: [] });
});

test('carico del mese per sport: stessa logica settimanale, Altro e carichi mancanti', () => {
  const sportState = {
    intervals: {
      events: [
        { id: 'e1', date: '2026-12-02', name: 'Soglia', sportGroup: 'Bici', load: 100, movingMin: 60 },
        { id: 'e2', date: '2026-12-04', name: 'Corsa', sportGroup: 'Corsa', load: 50, movingMin: 30 }
      ],
      activities: [
        { id: 'a1', date: '2026-12-02', name: 'Soglia', sportGroup: 'Bici', load: 90, movingMin: 60 },
        { id: 'a2', date: '2026-12-06', name: 'Extra', load: 30, movingMin: 30 },
        { id: 'a3', date: '2026-12-07', name: 'Senza carico', load: null, movingMin: 20 },
        { id: 'a4', date: '2026-11-30', name: 'Fuori mese', sportGroup: 'Bici', load: 200, movingMin: 60 }
      ]
    }
  };
  const out = buildMonthSummary({ state: sportState, month: '2026-12', today: '2026-12-20' });
  assert.deepEqual(out.sportLoad, [
    { sport: 'Bici', plannedSessions: 1, completedSessions: 1, plannedLoad: 100, actualLoad: 90, plannedMissing: 0, actualMissing: 0 },
    { sport: 'Corsa', plannedSessions: 1, completedSessions: 0, plannedLoad: 50, actualLoad: 0, plannedMissing: 0, actualMissing: 0 },
    { sport: 'Altro', plannedSessions: 0, completedSessions: 2, plannedLoad: 0, actualLoad: null, plannedMissing: 0, actualMissing: 1 }
  ]);
  const empty = buildMonthSummary({ state: { intervals: { events: [], activities: [] } }, month: '2026-12', today: '2026-12-20' });
  assert.deepEqual(empty.sportLoad, []);
});

test('nota del mese: legata alla chiave AAAA-MM, testo normalizzato e data salvata', () => {
  const withNotes = {
    ...state,
    monthNotes: {
      '2026-12': { text: '  Mese solido  ', savedAt: '2026-12-24T09:30:00.000Z' },
      '2026-11': { text: 'Novembre ok', savedAt: '2026-12-01T08:00:00.000Z' },
      '2026-10': { text: '   ', savedAt: '2026-11-01T08:00:00.000Z' },
      '2026-09': { text: 'Senza data', savedAt: 'non-data' }
    }
  };
  const dec = buildMonthSummary({ state: withNotes, month: '2026-12', today: '2026-12-20' });
  assert.deepEqual(dec.monthNote, { text: 'Mese solido', savedAt: '2026-12-24T09:30:00.000Z' });
  const nov = buildMonthSummary({ state: withNotes, month: '2026-11', today: '2026-12-20' });
  assert.deepEqual(nov.monthNote, { text: 'Novembre ok', savedAt: '2026-12-01T08:00:00.000Z' });
  assert.equal(buildMonthSummary({ state: withNotes, month: '2026-10', today: '2026-12-20' }).monthNote, null);
  assert.deepEqual(buildMonthSummary({ state: withNotes, month: '2026-09', today: '2026-12-20' }).monthNote, { text: 'Senza data', savedAt: null });
  assert.equal(buildMonthSummary({ state, month: '2026-12', today: '2026-12-20' }).monthNote, null);
});
