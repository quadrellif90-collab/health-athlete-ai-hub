import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSet, sessionVolume, strengthProgression, EXERCISES } from '../server/strength.mjs';

test('normalizeSet scarta le serie senza lavoro', () => {
  assert.equal(normalizeSet({ exercise: 'Squat' }), null);
  const s = normalizeSet({ exercise: 'Squat', sets: 4, reps: 6, loadKg: 80, rpe: 8 });
  assert.equal(s.exercise, 'Squat');
  assert.equal(s.sets, 4);
  assert.equal(s.reps, 6);
  assert.equal(s.loadKg, 80);
  const capped = normalizeSet({ exercise: 'Plank', seconds: 45, reps: null, sets: 99 });
  assert.equal(capped.sets, 20);
  assert.equal(capped.seconds, 45);
});

test('sessionVolume somma serie × ripetizioni × carico', () => {
  const v = sessionVolume([
    { exercise: 'Squat', sets: 4, reps: 6, loadKg: 80 },
    { exercise: 'Affondi', sets: 3, reps: 10, loadKg: 20 }
  ]);
  assert.equal(v.volume, 4 * 6 * 80 + 3 * 10 * 20);
  assert.equal(v.sets, 7);
  assert.equal(v.byExercise.length, 2);
  assert.equal(v.byExercise[0].bestLoad, 80);
});

test('strengthProgression aggrega per settimana e calcola e1RM', () => {
  const sessions = [
    { date: '2026-03-02', sets: [{ exercise: 'Squat', sets: 4, reps: 6, loadKg: 80 }] },
    { date: '2026-03-04', sets: [{ exercise: 'Squat', sets: 4, reps: 4, loadKg: 90 }] },
    { date: '2026-03-10', sets: [{ exercise: 'Squat', sets: 5, reps: 5, loadKg: 85 }] }
  ];
  const p = strengthProgression(sessions);
  assert.equal(p.weeks.length, 2);
  assert.equal(p.weeks[0].sessions, 2);
  const record = p.records.find((r) => r.exercise === 'Squat');
  assert.ok(record.e1rm > 100);
  assert.ok(p.trend !== null);
});

test('la libreria esercizi ha id e gruppo', () => {
  assert.ok(EXERCISES.length >= 10);
  for (const e of EXERCISES) {
    assert.ok(e.id && e.name && e.group);
  }
});
