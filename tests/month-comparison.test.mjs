import test from 'node:test';
import assert from 'node:assert/strict';
import { monthComparison } from '../web/src/month-comparison.mjs';

const current = {
  month: '2026-12',
  summary: { actualLoad: 1529, completedSessions: 13, compliance: 0.75 },
  recovery: { sleepHours: { average: 7.4, days: 24 }, hrv: { average: 59.3, days: 22 } },
  weight: { averageKg: 74.6, latest: { kg: 74.2 }, days: 4 },
  nutrition: { loggedDays: 18, of: 24 }
};

const previous = {
  month: '2026-11',
  summary: { actualLoad: 1037, completedSessions: 6, compliance: 0.5 },
  recovery: { sleepHours: { average: 6.9, days: 10 }, hrv: { average: 55, days: 9 } },
  weight: { averageKg: 75.2, latest: { kg: 75 }, days: 6 },
  nutrition: { loggedDays: 12, of: 30 }
};

test('confronto mese: differenze assolute e percentuali su tutti i valori presenti', () => {
  const out = monthComparison(current, previous);
  assert.equal(out.available, true);
  const byKey = Object.fromEntries(out.rows.map((row) => [row.key, row]));
  assert.deepEqual(Object.keys(byKey), ['actualLoad', 'completedSessions', 'compliance', 'sleepHours', 'hrv', 'weightKg', 'diaryDays']);
  assert.equal(byKey.actualLoad.currentValue, 1529);
  assert.equal(byKey.actualLoad.previousValue, 1037);
  assert.equal(byKey.actualLoad.delta, 492);
  assert.ok(Math.abs(byKey.actualLoad.percentChange - (492 / 1037) * 100) < 1e-9);
  assert.equal(byKey.completedSessions.delta, 7);
  assert.equal(byKey.compliance.currentValue, 75);
  assert.equal(byKey.compliance.previousValue, 50);
  assert.equal(byKey.compliance.delta, 25);
  assert.equal(byKey.compliance.percentChange, 50);
  assert.ok(Math.abs(byKey.sleepHours.delta - 0.5) < 1e-9);
  assert.ok(Math.abs(byKey.hrv.delta - 4.3) < 1e-9);
  assert.ok(Math.abs(byKey.weightKg.delta - -0.6) < 1e-9);
  assert.equal(byKey.diaryDays.delta, 6);
  assert.equal(byKey.diaryDays.percentChange, 50);
});

test('confronto mese: valori mancanti in un mese restano non disponibili, niente stime', () => {
  const partial = {
    ...current,
    recovery: { sleepHours: { average: null, days: 0 }, hrv: { average: 59.3, days: 22 } },
    weight: { averageKg: null, latest: null, days: 0 },
    nutrition: { loggedDays: 0, of: 0 }
  };
  const out = monthComparison(partial, previous);
  const byKey = Object.fromEntries(out.rows.map((row) => [row.key, row]));
  assert.equal(byKey.sleepHours.currentValue, null);
  assert.equal(byKey.sleepHours.previousValue, 6.9);
  assert.equal(byKey.sleepHours.delta, null);
  assert.equal(byKey.sleepHours.percentChange, null);
  assert.equal(byKey.weightKg.currentValue, null);
  assert.equal(byKey.weightKg.delta, null);
  assert.equal(byKey.diaryDays.currentValue, null);
  assert.equal(byKey.diaryDays.delta, null);
  assert.ok(Math.abs(byKey.hrv.delta - 4.3) < 1e-9);
});

test('confronto mese: mese precedente assente o precedente a zero', () => {
  const none = monthComparison(current, null);
  assert.equal(none.available, false);
  assert.ok(none.rows.every((row) => row.previousValue === null && row.delta === null && row.percentChange === null));
  const zeroPrevious = {
    ...previous,
    summary: { actualLoad: 0, completedSessions: 0, compliance: 0 }
  };
  const out = monthComparison(current, zeroPrevious);
  const load = out.rows.find((row) => row.key === 'actualLoad');
  assert.equal(load.delta, 1529);
  assert.equal(load.percentChange, null);
});
