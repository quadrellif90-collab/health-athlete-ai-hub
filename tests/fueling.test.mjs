import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMealPlan, aroundTraining, dailyPlan, raceStrategy, adherence, focusProgress, FOCUS_PLANS, FOODS, nutritionInsights } from '../server/fueling.mjs';

test('la libreria alimenti ha i macro coerenti con le calorie', () => {
  for (const f of FOODS) {
    const kcal = f.p * 4 + f.c * 4 + f.f * 9;
    assert.ok(Math.abs(kcal - f.kcal) < 60, `${f.name}: ${f.kcal} kcal dichiarate vs ${Math.round(kcal)} calcolate`);
  }
});



test('aroundTraining scala i carboidrati con la durata', () => {
  const short = aroundTraining({ durationMin: 40, load: 20, weightKg: 75 });
  const long = aroundTraining({ durationMin: 240, load: 150, weightKg: 75 });
  assert.equal(short.during.carbsPerHour, 0);
  assert.equal(long.during.carbsPerHour, 90);
  assert.ok(long.gels > short.gels);
  assert.match(long.pre.when, /2-3 h/);
});

test('dailyPlan ricalcola i pasti rimasti e applica obiettivo e fase', () => {
  const base = dailyPlan({ targets: { kcal: 2800, protein: 140, carbs: 380, fat: 85 }, weightKg: 75, load: 20, intake: { kcal: 0, protein: 0, carbs: 0, fat: 0, meals: 0 }, goal: 'performance' });
  assert.equal(base.meals.length, 5);
  assert.equal(base.consumed.kcal, 0);
  assert.ok(base.notes.includes('Nessun pasto registrato: il piano usa i macro interi.'));
  const eaten = dailyPlan({ targets: { kcal: 2800, protein: 140, carbs: 380, fat: 85 }, weightKg: 75, load: 20, intake: { kcal: 1200, protein: 60, carbs: 150, fat: 40, meals: 2 }, goal: 'performance' });
  assert.equal(eaten.meals.length, 3);
  assert.ok(!eaten.notes.includes('Nessun pasto registrato: il piano usa i macro interi.'));
  assert.ok(eaten.remaining.kcal < 1700);
  const cut = dailyPlan({ targets: { kcal: 2800, protein: 140, carbs: 380, fat: 85 }, weightKg: 75, load: 0, intake: { kcal: 0, protein: 0, carbs: 0, fat: 0, meals: 0 }, goal: 'cut' });
  assert.ok(cut.daily.kcal < base.daily.kcal);
  const load = dailyPlan({ targets: { kcal: 2800, protein: 140, carbs: 380, fat: 85 }, weightKg: 75, load: 0, intake: { kcal: 0, protein: 0, carbs: 0, fat: 0, meals: 0 }, phase: 'load' });
  assert.ok(load.daily.carbs >= 675);
});

test('dailyPlan include il fueling della seduta in calendario', () => {
  const plan = dailyPlan({ targets: { kcal: 3000, protein: 150, carbs: 420, fat: 90 }, weightKg: 75, load: 90, events: [{ movingMin: 180, load: 110, startTime: '08:00' }], intake: { kcal: 0, protein: 0, carbs: 0, fat: 0, meals: 0 } });
  assert.equal(plan.training.during.carbsPerHour, 90);
  assert.equal(plan.training.startTime, '08:00');
});

test('raceStrategy produce carico, gara e recupero', () => {
  const s = raceStrategy({ raceDate: '2026-06-14', distanceKm: 120, weightKg: 75, startTime: '08:00' });
  assert.equal(s.loadDays.length, 2);
  assert.ok(s.loadDays[1].carbs > s.loadDays[0].carbs);
  assert.ok(s.during.totalCarbs > 100);
  assert.ok(s.during.gels >= 4);
  assert.match(s.source, /stima/);
});

test('adherence conta giorni registrati e media', () => {
  const today = new Date();
  const key = today.toISOString().slice(0, 10);
  const state = { nutrition: { [key]: { meals: [{ kcal: 500, protein: 40 }], waterMl: 2000 } }, profile: { weightKg: 75 }, diet: { proteinPerKg: 2 } };
  const a = adherence(state, 7);
  assert.equal(a.of, 7);
  assert.equal(a.loggedDays, 1);
  assert.equal(a.avgKcal, 500);
  assert.equal(a.proteinTarget, 150);
  assert.equal(a.proteinDaysHit, 0);
});

test('focusProgress trova il prossimo passo', () => {
  const plan = FOCUS_PLANS[0];
  const p = focusProgress(plan, [plan.steps[0].id]);
  assert.equal(p.completed, 1);
  assert.equal(p.next.id, plan.steps[1].id);
  const done = focusProgress(plan, plan.steps.map((s) => s.id));
  assert.equal(done.next, null);
});

test('nutritionInsights segnala i buchi del diario', () => {
  const out = nutritionInsights({ plan: null, adherence: { loggedDays: 2, of: 7, proteinTarget: 150, proteinDaysHit: 1 }, goal: 'cut', weightTrendKg: -0.9 });
  assert.ok(out.some((x) => x.includes('servono 4 giorni')));
  assert.ok(out.some((x) => x.includes('Calo oltre')));
});

test('senza peso noto niente piano/strategia inventati', () => {
  assert.equal(aroundTraining({ durationMin: 120, load: 90, weightKg: null }), null);
  assert.equal(dailyPlan({ targets: { available: false, kcal: null }, weightKg: null }), null);
  assert.equal(raceStrategy({ raceDate: '2026-06-14', distanceKm: 120, weightKg: null }), null);
});
