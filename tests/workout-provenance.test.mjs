import test from 'node:test';
import assert from 'node:assert/strict';
import { workoutProvenance } from '../web/src/workout-provenance.mjs';

test('identifies measured workouts and keeps the stored session date', () => {
  assert.deepEqual(workoutProvenance({ sourceActivityId: 'activity-42', measuredAt: '2026-03-10' }), {
    kind: 'measured',
    date: '2026-03-10'
  });
  assert.deepEqual(workoutProvenance({ sourceActivityId: 'activity-42', measuredAt: '2026-03-10T08:15:00Z' }), {
    kind: 'measured',
    date: '2026-03-10'
  });
});

test('does not claim measured provenance when session metadata is absent', () => {
  assert.deepEqual(workoutProvenance({ name: 'Tempo' }), { kind: 'unknown', date: null });
  assert.deepEqual(workoutProvenance({ measuredAt: '2026-03-10' }), { kind: 'unknown', date: null });
});

test('keeps measured provenance but omits an invalid or missing date', () => {
  assert.deepEqual(workoutProvenance({ sourceActivityId: 'activity-42' }), { kind: 'measured', date: null });
  assert.deepEqual(workoutProvenance({ sourceActivityId: 'activity-42', measuredAt: '2026-02-31' }), { kind: 'measured', date: null });
});
