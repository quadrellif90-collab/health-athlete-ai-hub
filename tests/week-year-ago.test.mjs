import test from 'node:test';
import assert from 'node:assert/strict';
import { yearAgoStart, weekYearAgoComparison } from '../web/src/week-year-ago.mjs';

test('year-ago period starts one year earlier and clamps the leap day', () => {
  assert.equal(yearAgoStart('2025-05-05'), '2024-05-05');
  assert.equal(yearAgoStart('2026-01-05'), '2025-01-05');
  assert.equal(yearAgoStart('2024-02-29'), '2023-02-28');
  assert.equal(yearAgoStart('2025-03-03'), '2024-03-03');
  assert.equal(yearAgoStart(''), '');
  assert.equal(yearAgoStart('2025-02-30'), '');
  assert.equal(yearAgoStart(null), '');
});

test('year-ago comparison gives the earlier loads and the change against the selected period', () => {
  const selected = { from: '2025-05-05', plannedLoad: 300, actualLoad: 280 };
  const yearAgo = { from: '2024-05-05', comparison: { plannedLoad: 200, actualLoad: 250 } };

  assert.deepEqual(weekYearAgoComparison(selected, yearAgo), {
    available: true,
    plannedLoad: 200,
    actualLoad: 250,
    plannedDelta: 100,
    actualDelta: 30,
    plannedPercent: 50,
    actualPercent: 12
  });
});

test('year-ago comparison is unavailable when the earlier period has no load data', () => {
  const selected = { from: '2025-05-05', plannedLoad: 300, actualLoad: 280 };
  const empty = {
    available: false,
    plannedLoad: null,
    actualLoad: null,
    plannedDelta: null,
    actualDelta: null,
    plannedPercent: null,
    actualPercent: null
  };

  assert.deepEqual(weekYearAgoComparison(selected, null), empty);
  assert.deepEqual(weekYearAgoComparison(selected, { comparison: null }), empty);
  assert.deepEqual(weekYearAgoComparison(selected, { comparison: { plannedLoad: '', actualLoad: undefined } }), empty);
});

test('year-ago comparison keeps zero-load periods and omits percentages against a zero base', () => {
  const selected = { from: '2025-05-05', plannedLoad: 300, actualLoad: 280 };
  const zero = weekYearAgoComparison(selected, { comparison: { plannedLoad: 0, actualLoad: 100 } });

  assert.equal(zero.available, true);
  assert.equal(zero.plannedLoad, 0);
  assert.equal(zero.plannedDelta, 300);
  assert.equal(zero.plannedPercent, null);
  assert.equal(zero.actualDelta, 180);
  assert.equal(zero.actualPercent, 180);
});
