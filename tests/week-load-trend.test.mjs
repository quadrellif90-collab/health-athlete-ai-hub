import test from 'node:test';
import assert from 'node:assert/strict';
import { weekLoadTrend } from '../web/src/week-load-trend.mjs';

test('load trend keeps four chronological periods and marks the selected week', () => {
  const trend = weekLoadTrend([
    { from: '2024-01-01', to: '2024-01-07', comparison: { plannedLoad: 120, actualLoad: 110 } },
    { from: '2024-01-08', to: '2024-01-14', comparison: { plannedLoad: 180, actualLoad: 150 } },
    { from: '2024-01-15', to: '2024-01-21', comparison: { plannedLoad: 210, actualLoad: 205 } },
    { from: '2024-01-22', to: '2024-01-28', comparison: { plannedLoad: 260, actualLoad: 240 } }
  ]);

  assert.deepEqual(trend.periods.map((period) => [period.from, period.plannedLoad, period.actualLoad, period.selected]), [
    ['2024-01-01', 120, 110, false],
    ['2024-01-08', 180, 150, false],
    ['2024-01-15', 210, 205, false],
    ['2024-01-22', 260, 240, true]
  ]);
  assert.equal(trend.maxLoad, 260);
  assert.equal(trend.hasData, true);
});

test('load trend reports no data when load totals are unavailable', () => {
  const trend = weekLoadTrend([
    { from: '2024-01-01', to: '2024-01-07', comparison: null },
    { from: '2024-01-08', to: '2024-01-14', comparison: { plannedLoad: null, actualLoad: undefined } }
  ]);

  assert.deepEqual(trend.periods.map((period) => period.plannedLoad), [null, null]);
  assert.deepEqual(trend.periods.map((period) => period.actualLoad), [null, null]);
  assert.equal(trend.maxLoad, 0);
  assert.equal(trend.hasData, false);
});

test('load trend keeps unavailable periods as empty columns and trims to the last four', () => {
  const trend = weekLoadTrend([
    { from: '2023-12-25', comparison: { plannedLoad: 999, actualLoad: 999 } },
    { from: '2024-01-01', comparison: { plannedLoad: 90, actualLoad: 80 } },
    { from: '2024-01-08', comparison: null },
    { from: '2024-01-15', comparison: { plannedLoad: 140, actualLoad: 120 } },
    { from: '2024-01-22', comparison: { plannedLoad: 160, actualLoad: 150 } }
  ]);

  assert.deepEqual(trend.periods.map((period) => period.from), ['2024-01-01', '2024-01-08', '2024-01-15', '2024-01-22']);
  assert.equal(trend.periods[1].plannedLoad, null);
  assert.equal(trend.maxLoad, 160);
  assert.equal(trend.hasData, true);
});

test('load trend treats a zero-load week as recorded data rather than a gap', () => {
  const trend = weekLoadTrend([{ from: '2024-01-22', comparison: { plannedLoad: 0, actualLoad: 0 } }]);

  assert.deepEqual(trend.periods, [{
    key: '2024-01-22',
    from: '2024-01-22',
    to: '',
    plannedLoad: 0,
    actualLoad: 0,
    plannedSessions: null,
    completedSessions: null,
    tag: '',
    selected: true
  }]);
  assert.equal(trend.hasData, true);
  assert.equal(trend.maxLoad, 0);
});

test('load trend carries a valid week tag and ignores unknown ones', () => {
  const trend = weekLoadTrend([
    { from: '2024-01-15', comparison: null, tag: 'race' },
    { from: '2024-01-22', comparison: null, tag: 'taper' }
  ]);

  assert.deepEqual(trend.periods.map((period) => period.tag), ['race', '']);
});

test('load trend compares the selected week with the average of the three preceding periods', () => {
  const trend = weekLoadTrend([
    { from: '2024-01-01', comparison: { plannedLoad: 100, actualLoad: 90 } },
    { from: '2024-01-08', comparison: { plannedLoad: 200, actualLoad: 190 } },
    { from: '2024-01-15', comparison: { plannedLoad: 150, actualLoad: 140 } },
    { from: '2024-01-22', comparison: { plannedLoad: 300, actualLoad: 280 } }
  ]);

  assert.deepEqual(trend.average, {
    available: true,
    periods: 3,
    plannedLoad: 150,
    actualLoad: 140,
    plannedDelta: 150,
    actualDelta: 140,
    plannedPercent: 100,
    actualPercent: 100
  });
});

test('load trend marks the average comparison unavailable when no earlier period has load', () => {
  const trend = weekLoadTrend([{ from: '2024-01-22', comparison: { plannedLoad: 200, actualLoad: 180 } }]);

  assert.equal(trend.average.available, false);
  assert.equal(trend.average.periods, 0);
  assert.equal(trend.average.plannedLoad, null);
  assert.equal(trend.average.actualDelta, null);
  assert.equal(trend.average.actualPercent, null);
});

test('load trend averages only the earlier periods that carry load', () => {
  const trend = weekLoadTrend([
    { from: '2024-01-08', comparison: null },
    { from: '2024-01-15', comparison: { plannedLoad: 200, actualLoad: 180 } },
    { from: '2024-01-22', comparison: { plannedLoad: 260, actualLoad: 240 } }
  ]);

  assert.equal(trend.average.available, true);
  assert.equal(trend.average.periods, 1);
  assert.equal(trend.average.plannedLoad, 200);
  assert.equal(trend.average.actualDelta, 60);
  assert.equal(trend.average.actualPercent, 33.33333333333333);
});

test('load trend keeps the absolute change but omits the percentage when the average is zero', () => {
  const trend = weekLoadTrend([
    { from: '2024-01-15', comparison: { plannedLoad: 0, actualLoad: 0 } },
    { from: '2024-01-22', comparison: { plannedLoad: 100, actualLoad: 50 } }
  ]);

  assert.equal(trend.average.plannedDelta, 100);
  assert.equal(trend.average.plannedPercent, null);
  assert.equal(trend.average.actualDelta, 50);
  assert.equal(trend.average.actualPercent, null);
});

test('load trend carries planned and completed session counts from the week summaries', () => {
  const trend = weekLoadTrend([
    {
      from: '2024-01-15',
      comparison: {
        rows: [
          { planned: { name: 'Soglia' }, actual: { name: 'Soglia' } },
          { planned: { name: 'Lungo' }, actual: null }
        ],
        unplanned: [{ id: 'giro' }]
      }
    },
    {
      from: '2024-01-22',
      comparison: { rows: [{ planned: { name: 'Recupero' }, actual: { name: 'Recupero' } }], unplanned: [] }
    }
  ]);

  assert.deepEqual(trend.periods.map((period) => [period.plannedSessions, period.completedSessions]), [[2, 2], [1, 1]]);
  assert.equal(trend.maxSessions, 2);
  assert.equal(trend.hasSessions, true);
});

test('load trend distinguishes explicit zero sessions from unavailable session data', () => {
  const trend = weekLoadTrend([
    { from: '2024-01-15', comparison: { rows: [], unplanned: [] } },
    { from: '2024-01-22', comparison: null }
  ]);

  assert.deepEqual(trend.periods.map((period) => period.plannedSessions), [0, null]);
  assert.deepEqual(trend.periods.map((period) => period.completedSessions), [0, null]);
  assert.equal(trend.maxSessions, 0);
  assert.equal(trend.hasSessions, false);
  assert.equal(trend.hasSessionData, true);
  assert.equal(trend.hasSessionGaps, true);
});
