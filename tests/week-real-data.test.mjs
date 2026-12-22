import test from 'node:test';
import assert from 'node:assert/strict';
import { weekPlanVsActual, checkWeek } from '../server/planning.mjs';
import { weekSportLoad, sessionGoalProgress, recoverySummary } from '../server/week-insights.mjs';

// Regressione screenshot Filippo 2026-12-22: settimana corrente con eventi
// Weekly TARGET futuri (4 e 11 gen) e righe sporche da dati reali Intervals
// deve rispondere, mai "Errore interno del server".
test('settimana corrente con TARGET futuri e righe null non esplode', () => {
  const events = [
    { date: '2026-12-23', category: 'WORKOUT', name: 'Z2', load: 45, movingMin: 90, sportGroup: 'Bici' },
    { date: '2027-01-04', category: 'TARGET', name: 'Weekly TARGET', load: null, sportGroup: null, type: null },
    { date: '2027-01-11', category: 'TARGET', name: 'Weekly TARGET', load: 'x' },
    null,
    { date: null, name: 'senza data' }
  ];
  const activities = [null, { id: 'a1', date: '2026-12-22', load: 50, sportGroup: 'Bici' }];
  const comparison = weekPlanVsActual(events, activities, [null], '2026-12-21', '2026-12-27');
  assert.equal(comparison.rows.length, 1);
  assert.equal(comparison.plannedLoad, 45);
  assert.ok(Array.isArray(weekSportLoad(comparison)));
  assert.ok(sessionGoalProgress(comparison, 4));
  assert.ok(recoverySummary([null, { date: '2026-12-22', sleepHours: 7.5, hrv: 60 }], '2026-12-21', '2026-12-27'));
  const check = checkWeek({ events, activities, wellness: [null], weightKg: null, proteinPerKg: null });
  assert.ok(Array.isArray(check.findings));
});

test('settimana senza intervals (stato vuoto) resta calcolabile', () => {
  const comparison = weekPlanVsActual(undefined, undefined, undefined, '2026-12-21', '2026-12-27');
  assert.deepEqual(comparison.rows, []);
  assert.equal(comparison.plannedLoad, 0);
});
