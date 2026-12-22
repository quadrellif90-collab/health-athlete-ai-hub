import test from 'node:test';
import assert from 'node:assert/strict';
import { weekNoteSummary } from '../web/src/week-note-summary.mjs';

const periods = [
  { from: '2026-04-13', note: '' },
  { from: '2026-04-20', note: 'Settimana di scarico' },
  { from: '2026-04-27', note: 'Gara di domenica' },
  { from: '2026-05-04', note: 'Buone gambe' }
];

test('note summary counts the reviewed periods with a note and points at the nearest earlier one', () => {
  assert.deepEqual(weekNoteSummary(periods, '2026-05-04'), { count: 3, periods: 4, jumpTo: '2026-04-27' });
});

test('note summary reports no jump when no earlier period has a note', () => {
  assert.deepEqual(weekNoteSummary([{ from: '2026-04-27', note: '' }, { from: '2026-05-04', note: 'Solo questa' }], '2026-05-04'), {
    count: 1,
    periods: 2,
    jumpTo: null
  });
});

test('note summary counts nothing when no reviewed period has a note', () => {
  assert.deepEqual(weekNoteSummary(periods.map((period) => ({ ...period, note: '   ' })), '2026-05-04'), { count: 0, periods: 4, jumpTo: null });
  assert.deepEqual(weekNoteSummary(null, '2026-05-04'), { count: 0, periods: 0, jumpTo: null });
});

test('note summary ignores entries without a period start and never jumps forward', () => {
  assert.deepEqual(weekNoteSummary([{ from: '', note: 'Senza data' }, { from: '2026-05-11', note: 'Futura' }, { from: '2026-05-04', note: 'Corrente' }], '2026-05-04'), {
    count: 2,
    periods: 2,
    jumpTo: null
  });
});
