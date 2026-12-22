import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeWeek, weekComparisonChanges, weekComparisonLoadChart } from '../web/src/week-comparison.mjs';

test('week summary counts planned sessions, recorded completions, and unplanned activities', () => {
  const summary = summarizeWeek({ comparison: {
    rows: [
      { planned: { name: 'Intervals' }, actual: { name: 'Intervals' } },
      { planned: { name: 'Endurance' }, actual: null }
    ],
    unplanned: [{ id: 'ride-2' }, { id: 'run-3' }],
    plannedLoad: 200,
    actualLoad: 155,
    compliance: 0.775
  } });

  assert.deepEqual(summary, {
    plannedSessions: 2,
    completedSessions: 3,
    plannedLoad: 200,
    actualLoad: 155,
    compliance: 0.775
  });
});

test('week summary keeps every metric unavailable when comparison data is missing', () => {
  assert.deepEqual(summarizeWeek(null), {
    plannedSessions: null,
    completedSessions: null,
    plannedLoad: null,
    actualLoad: null,
    compliance: null
  });
});

test('week summary reports zero sessions only when session arrays are explicitly empty', () => {
  assert.deepEqual(summarizeWeek({ comparison: { rows: [], unplanned: [], plannedLoad: null, actualLoad: null } }), {
    plannedSessions: 0,
    completedSessions: 0,
    plannedLoad: null,
    actualLoad: null,
    compliance: null
  });
});

test('week summary does not infer completed sessions when unplanned activities are unavailable', () => {
  assert.deepEqual(summarizeWeek({ comparison: { rows: [{ planned: { name: 'Intervals' }, actual: { name: 'Intervals' } }] } }), {
    plannedSessions: 1,
    completedSessions: null,
    plannedLoad: null,
    actualLoad: null,
    compliance: null
  });
});



test('week comparison changes are selected period minus comparison period', () => {
  assert.deepEqual(weekComparisonChanges(
    { plannedSessions: 3, completedSessions: 4, plannedLoad: 150, actualLoad: 120, compliance: 0.8 },
    { plannedSessions: 2, completedSessions: 5, plannedLoad: 100, actualLoad: 160, compliance: 0.4 }
  ), {
    plannedSessions: { delta: 1, percentChange: 50 },
    completedSessions: { delta: -1, percentChange: -20 },
    plannedLoad: { delta: 50, percentChange: 50 },
    actualLoad: { delta: -40, percentChange: -25 },
    compliance: { delta: 0.4, percentChange: 100 }
  });
});

test('week comparison changes preserve metrics that are unavailable in either period', () => {
  assert.deepEqual(weekComparisonChanges(
    { plannedSessions: 2, completedSessions: null, plannedLoad: 'not measured', actualLoad: 50, compliance: null },
    { plannedSessions: null, completedSessions: 1, plannedLoad: 100, actualLoad: 40, compliance: 0.5 }
  ), {
    plannedSessions: { delta: null, percentChange: null },
    completedSessions: { delta: null, percentChange: null },
    plannedLoad: { delta: null, percentChange: null },
    actualLoad: { delta: 10, percentChange: 25 },
    compliance: { delta: null, percentChange: null }
  });
});

test('week comparison changes omit relative percentages for zero comparison values', () => {
  assert.deepEqual(weekComparisonChanges(
    { plannedSessions: 2, completedSessions: 0, plannedLoad: 120, actualLoad: 0, compliance: 0.5 },
    { plannedSessions: 0, completedSessions: 0, plannedLoad: 0, actualLoad: 0, compliance: 0 }
  ), {
    plannedSessions: { delta: 2, percentChange: null },
    completedSessions: { delta: 0, percentChange: null },
    plannedLoad: { delta: 120, percentChange: null },
    actualLoad: { delta: 0, percentChange: null },
    compliance: { delta: 0.5, percentChange: null }
  });
});



test('week comparison load chart uses only the two period load summaries and preserves unavailable values', () => {
  assert.deepEqual(weekComparisonLoadChart([
    { key: 'selected', title: 'Periodo selezionato', summary: { plannedLoad: 200, actualLoad: 125 } },
    { key: 'compare', title: 'Periodo a confronto', summary: { plannedLoad: null, actualLoad: '75' } }
  ]), {
    periods: [
      { key: 'selected', title: 'Periodo selezionato', plannedLoad: 200, actualLoad: 125 },
      { key: 'compare', title: 'Periodo a confronto', plannedLoad: null, actualLoad: 75 }
    ],
    maxLoad: 200,
    hasData: true
  });
});

test('week comparison load chart reports unavailable when all four loads are missing', () => {
  assert.deepEqual(weekComparisonLoadChart([
    { key: 'selected', title: 'Periodo selezionato', summary: { plannedLoad: null, actualLoad: null } },
    { key: 'compare', title: 'Periodo a confronto', summary: {} }
  ]), {
    periods: [
      { key: 'selected', title: 'Periodo selezionato', plannedLoad: null, actualLoad: null },
      { key: 'compare', title: 'Periodo a confronto', plannedLoad: null, actualLoad: null }
    ],
    maxLoad: 0,
    hasData: false
  });
});
