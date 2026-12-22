import test from 'node:test';
import assert from 'node:assert/strict';
import { WEEK_ALIGNMENTS, alignedWeekStart, mondayOf, weekAlignment } from '../web/src/week-alignment.mjs';

test('week alignment accepts only the two known options', () => {
  assert.deepEqual(WEEK_ALIGNMENTS, ['start', 'monday']);
  assert.equal(weekAlignment('monday'), 'monday');
  assert.equal(weekAlignment('start'), 'start');
  assert.equal(weekAlignment(''), 'start');
  assert.equal(weekAlignment(null), 'start');
  assert.equal(weekAlignment('sunday'), 'start');
});

test('monday alignment moves a period back to the monday of its week', () => {
  assert.equal(mondayOf('2026-05-06'), '2026-05-04');
  assert.equal(mondayOf('2026-05-04'), '2026-05-04');
  assert.equal(mondayOf('2026-05-10'), '2026-05-04');
  assert.equal(mondayOf('2026-05-09'), '2026-05-04');
});

test('monday alignment crosses month and year boundaries', () => {
  assert.equal(mondayOf('2027-01-01'), '2026-12-28');
  assert.equal(mondayOf('2026-03-01'), '2026-02-23');
});

test('the period keeps its own start unless monday alignment is chosen', () => {
  assert.equal(alignedWeekStart('2026-05-06', 'start'), '2026-05-06');
  assert.equal(alignedWeekStart('2026-05-06', 'monday'), '2026-05-04');
  assert.equal(alignedWeekStart('2026-05-06', ''), '2026-05-06');
  assert.equal(alignedWeekStart('', 'monday'), '');
});
