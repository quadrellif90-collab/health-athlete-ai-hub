import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkout, workoutLibrary, toIntervalsEvent } from '../server/planning.mjs';
import { dailyPlan, buildMealPlan } from '../server/fueling.mjs';

// Verifica end-to-end dei percorsi che l'utente usa davvero:
// crea seduta → anteprima evento Intervals → piano pasti della giornata.

const profile = { ftp: 280, hrMax: 190, lthr: 170, weightKg: 75, thresholdPaceSecPerKm: 270 };

test('seduta salvata in libreria è pronta per Intervals', () => {
  const lib = workoutLibrary(profile);
  const w = lib.find((x) => x.id === 'threshold-3x10');
  assert.ok(w);
  const ev = toIntervalsEvent(w, '2026-04-06', { startTime: '18:30' });
  assert.equal(ev.start_date_local, '2026-04-06T18:30:00');
  assert.ok(ev.description.includes('Soglia'));
  assert.ok(ev.description.includes('3x 10m'));
  assert.equal(ev.icu_training_load, w.load);
  assert.ok(ev.external_id.length <= 120);
});
test('una seduta costruita a mano produce testo macchina e carico', () => {
  const w = buildWorkout({
    name: 'Sprint',
    type: 'Ride',
    steps: [
      { kind: 'warmup', durationMin: 20, target: { kind: 'power', from: 50, to: 70 } },
      { kind: 'work', durationMin: 0.5, repeat: 8, target: { kind: 'power', from: 150, to: 160 } },
      { kind: 'recovery', durationMin: 2, repeat: 7, target: { kind: 'power', from: 40, to: 50 } },
      { kind: 'cooldown', durationMin: 10, target: { kind: 'power', from: 45, to: 55 } }
    ]
  }, profile);
  assert.ok(w.description.includes('8x 0.5m'));
  assert.ok(w.load > 30, `carico sprint ${w.load}`);
  assert.ok(w.intensity > 0.5 && w.intensity < 1.2);
});

test('piano pasti resta vicino ai target dichiarati', () => {
  const meals = buildMealPlan({ kcal: 3200, protein: 150, carbs: 450, fat: 95 });
  const totals = meals.reduce((acc, m) => ({ kcal: acc.kcal + m.kcal, p: acc.p + m.protein, c: acc.c + m.carbs, f: acc.f + m.fat }), { kcal: 0, p: 0, c: 0, f: 0 });
  assert.ok(Math.abs(totals.p - 150) < 40, `proteine ${totals.p}`);
  assert.ok(Math.abs(totals.c - 450) < 90, `carboidrati ${totals.c}`);
  assert.ok(Math.abs(totals.f - 95) < 30, `grassi ${totals.f}`);
  assert.ok(Math.abs(totals.kcal - 3200) < 500, `kcal ${totals.kcal}`);
});

test('piano della giornata con seduta in calendario include il fueling', () => {
  const plan = dailyPlan({
    targets: { kcal: 3100, protein: 150, carbs: 430, fat: 95 },
    weightKg: 75, load: 120, goal: 'performance',
    events: [{ name: 'Lungo', movingMin: 240, load: 140, startTime: '07:30' }],
    intake: { kcal: 600, protein: 30, carbs: 80, fat: 15, meals: 1 }
  });
  assert.equal(plan.date, null);
  assert.equal(plan.training.startTime, '07:30');
  assert.equal(plan.training.during.carbsPerHour, 90);
  assert.ok(plan.training.gels >= 10);
  assert.equal(plan.consumed.kcal, 600);
  assert.ok(plan.remaining.kcal > 2000);
  assert.equal(plan.notes.length > 0, true);
});
