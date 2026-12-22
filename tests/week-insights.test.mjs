import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sportLabel, weekSportLoad, completedSessions,
  normalizeWeeklySessionGoal, sessionGoalProgress, recoverySummary
} from '../server/week-insights.mjs';

test('sport label prefers sportGroup, maps known types, groups missing as Altro', () => {
  assert.equal(sportLabel({ sportGroup: 'Ciclismo', type: 'Ride' }), 'Ciclismo');
  assert.equal(sportLabel({ type: 'Ride' }), 'Bici');
  assert.equal(sportLabel({ type: 'TrailRun' }), 'Corsa');
  assert.equal(sportLabel({ type: 'WeightTraining' }), 'Forza');
  assert.equal(sportLabel({ type: 'Rowing' }), 'Rowing');
  assert.equal(sportLabel({}), 'Altro');
  assert.equal(sportLabel(null), 'Altro');
});

test('weekly sport load groups planned, matched actual and unplanned by sport', () => {
  const result = weekSportLoad({
    rows: [
      { planned: { type: 'Ride', load: 80 }, actual: { sportGroup: 'Bici', load: 75 } },
      { planned: { type: 'Ride', load: 110 }, actual: null },
      { planned: { type: 'Run', load: 40 }, actual: { type: 'Run', load: 42 } }
    ],
    unplanned: [{ type: 'Swim', load: 30 }, { name: 'Senza etichetta', load: 10 }]
  });
  assert.deepEqual(result, [
    { sport: 'Bici', plannedSessions: 2, completedSessions: 1, plannedLoad: 190, actualLoad: 75, plannedMissing: 0, actualMissing: 0 },
    { sport: 'Corsa', plannedSessions: 1, completedSessions: 1, plannedLoad: 40, actualLoad: 42, plannedMissing: 0, actualMissing: 0 },
    { sport: 'Nuoto', plannedSessions: 0, completedSessions: 1, plannedLoad: 0, actualLoad: 30, plannedMissing: 0, actualMissing: 0 },
    { sport: 'Altro', plannedSessions: 0, completedSessions: 1, plannedLoad: 0, actualLoad: 10, plannedMissing: 0, actualMissing: 0 }
  ]);
});

test('weekly sport load keeps a group total unavailable when any load is missing', () => {
  const [group] = weekSportLoad({
    rows: [
      { planned: { type: 'Ride', load: 80 }, actual: { type: 'Ride', load: null } },
      { planned: { type: 'Ride', load: null }, actual: { type: 'Ride', load: 50 } }
    ],
    unplanned: []
  });
  assert.equal(group.plannedLoad, null);
  assert.equal(group.actualLoad, null);
  assert.equal(group.plannedMissing, 1);
  assert.equal(group.actualMissing, 1);
});

test('weekly sport load is unavailable without comparison rows', () => {
  assert.equal(weekSportLoad(null), null);
  assert.deepEqual(weekSportLoad({ rows: [], unplanned: [] }), []);
});

test('session goal accepts only integers 1-21', () => {
  assert.equal(normalizeWeeklySessionGoal(5), 5);
  assert.equal(normalizeWeeklySessionGoal('4'), 4);
  assert.equal(normalizeWeeklySessionGoal(0), null);
  assert.equal(normalizeWeeklySessionGoal(22), null);
  assert.equal(normalizeWeeklySessionGoal(2.5), null);
  assert.equal(normalizeWeeklySessionGoal('molte'), null);
  assert.equal(normalizeWeeklySessionGoal(null), null);
});

test('session goal progress uses real completed sessions including unplanned', () => {
  const comparison = {
    rows: [{ planned: {}, actual: {} }, { planned: {}, actual: null }, { planned: {}, actual: {} }],
    unplanned: [{}]
  };
  assert.equal(completedSessions(comparison), 3);
  assert.deepEqual(sessionGoalProgress(comparison, 5),
    { goal: 5, completed: 3, remaining: 2, percent: 60, reached: false });
  assert.deepEqual(sessionGoalProgress(comparison, 3),
    { goal: 3, completed: 3, remaining: 0, percent: 100, reached: true });
  assert.equal(sessionGoalProgress(comparison, null), null);
  assert.deepEqual(sessionGoalProgress(null, 5),
    { goal: 5, completed: null, remaining: null, percent: null, reached: null });
});

test('recovery summary averages only recorded days and labels each source', () => {
  const result = recoverySummary([
    { date: '2026-12-14', sleepHours: 7, hrv: 60, source: 'intervals' },
    { date: '2026-12-15', sleepHours: 8, hrv: null, fieldsSource: { sleepHours: 'mcp:garmin' }, source: 'intervals' },
    { date: '2026-12-16', sleepHours: null, hrv: 70, source: 'intervals' },
    { date: '2026-12-21', sleepHours: 9, hrv: 90, source: 'intervals' }
  ], '2026-12-14', '2026-12-20');
  assert.deepEqual(result, {
    sleepHours: { average: 7.5, days: 2, sources: ['intervals', 'mcp:garmin'] },
    hrv: { average: 65, days: 2, sources: ['intervals'] }
  });
});

test('recovery summary keeps missing measures unavailable, never estimated', () => {
  assert.deepEqual(recoverySummary([], '2026-12-14', '2026-12-20'), {
    sleepHours: { average: null, days: 0, sources: [] },
    hrv: { average: null, days: 0, sources: [] }
  });
  const result = recoverySummary(
    [{ date: '2026-12-14', sleepHours: 0, hrv: -3 }], '2026-12-14', '2026-12-20');
  assert.equal(result.sleepHours.average, null);
  assert.equal(result.hrv.average, null);
});
