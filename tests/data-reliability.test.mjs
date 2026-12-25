import test from 'node:test';
import assert from 'node:assert/strict';
import { createUserLock } from '../server/user-lock.mjs';
import { validateClientState } from '../server/state-schema.mjs';
import { adaptiveTdee, bmrMifflin, nutritionTargets, resolveWeight } from '../server/nutrition-targets.mjs';
import { assessReadiness, trainingAlertCandidates } from '../server/training-alerts.mjs';
import { buildContext, localCoach } from '../server/llm.mjs';
import { syncIntervals } from '../server/providers.mjs';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('lock per-utente serializza le mutazioni dello stesso utente, non gli altri', async () => {
  const withUserLock = createUserLock();
  const order = [];
  const slow = withUserLock('u1', async () => { await delay(30); order.push('a'); });
  const queued = withUserLock('u1', async () => { order.push('b'); });
  const other = withUserLock('u2', async () => { order.push('c'); });
  await Promise.all([slow, queued, other]);
  assert.deepEqual(order, ['c', 'a', 'b'], 'u2 non aspetta u1; b aspetta a');
});

test('lock per-utente è rientrante per lo stesso utente (route -> sync)', async () => {
  const withUserLock = createUserLock();
  const out = await withUserLock('u1', () => withUserLock('u1', async () => 'ok'));
  assert.equal(out, 'ok');
});

test('lock per-utente rilascia anche in caso di errore', async () => {
  const withUserLock = createUserLock();
  await assert.rejects(() => withUserLock('u1', async () => { throw new Error('ko'); }), /ko/);
  assert.equal(await withUserLock('u1', async () => 'dopo'), 'dopo');
});

test('schema stato rifiuta array e tipi corrotti', () => {
  assert.equal(validateClientState([], {}).ok, false);
  assert.equal(validateClientState('x', {}).ok, false);
  assert.equal(validateClientState({ profile: 'abc' }, {}).ok, false);
  assert.equal(validateClientState({ nutrition: [] }, {}).ok, false);
  assert.equal(validateClientState({ workouts: {} }, {}).ok, false);
  assert.equal(validateClientState({ workouts: [1] }, {}).ok, false);
  assert.equal(validateClientState({ nutrition: { ieri: { meals: [] } } }, {}).ok, false);
  assert.equal(validateClientState({ nutrition: { '2026-01-01': { meals: 'x' } } }, {}).ok, false);
});

test('schema stato applica cap senza troncare in silenzio', () => {
  const many = Array.from({ length: 201 }, (_, i) => ({ id: String(i) }));
  const check = validateClientState({ workouts: many }, {});
  assert.equal(check.ok, false);
  assert.match(check.error, /workouts/);
});

test('schema stato preserva i campi server-owned e le chiavi legacy', () => {
  const current = {
    intervals: { fetchedAt: '2026-01-01T00:00:00.000Z', wellness: [{ date: '2026-01-01', readiness: 50 }], activities: [], events: [] },
    trainingAlerts: { weeklyRecap: { period: '2025-12-29', status: 'sent', attemptedAt: '2026-01-01T00:00:00.000Z' }, deliveries: [] },
    preferences: { units: 'metric', mcpTokenVersion: 3 }
  };
  const check = validateClientState({
    profile: { sex: 'M' },
    intervals: { wellness: [{ date: '2026-01-01', readiness: 99 }] },
    trainingAlerts: { weeklyRecap: { status: 'sent' } },
    preferences: { units: 'imperial', mcpTokenVersion: 99 },
    legacyField: { keep: true }
  }, current);
  assert.equal(check.ok, true);
  assert.equal(check.state.intervals.wellness[0].readiness, 50, 'wellness misurato non falsificabile dal client');
  assert.equal(check.state.trainingAlerts.weeklyRecap.period, '2025-12-29');
  assert.equal(check.state.preferences.mcpTokenVersion, 3);
  assert.equal(check.state.preferences.units, 'imperial');
  assert.deepEqual(check.state.legacyField, { keep: true });
});

test('schema stato: un client senza push non spegne il consenso push attivo', () => {
  const current = {
    preferences: { trainingAlerts: { weeklyRecap: true, monthlyRecap: true, hardWorkoutReminder: false, lowReadiness: false, diaryReminder: true, push: true } },
    trainingAlerts: { pushSubscriptions: [], pushLast: null }
  };
  const legacy = validateClientState({ preferences: { trainingAlerts: { weeklyRecap: true, hardWorkoutReminder: false, lowReadiness: false } } }, current);
  assert.equal(legacy.ok, true);
  assert.equal(legacy.state.preferences.trainingAlerts.push, true);
  assert.equal(legacy.state.preferences.trainingAlerts.monthlyRecap, true);
  assert.equal(legacy.state.preferences.trainingAlerts.diaryReminder, true);
  const explicit = validateClientState({ preferences: { trainingAlerts: { weeklyRecap: true, hardWorkoutReminder: false, lowReadiness: false, push: false, monthlyRecap: false, diaryReminder: false } } }, current);
  assert.equal(explicit.ok, true);
  assert.equal(explicit.state.preferences.trainingAlerts.push, false);
  assert.equal(explicit.state.preferences.trainingAlerts.monthlyRecap, false);
  assert.equal(explicit.state.preferences.trainingAlerts.diaryReminder, false);
});

test('BMR Mifflin usa la costante per sesso e limita gli input', () => {
  const now = new Date('2026-06-01T12:00:00Z');
  const female = { profile: { sex: 'F', birthYear: 1986, heightCm: 165 } };
  const male = { profile: { sex: 'M', birthYear: 1986, heightCm: 165 } };
  assert.equal(bmrMifflin(female, 60, now), 1270);
  assert.equal(bmrMifflin(male, 60, now), 1436);
  const absurd = { profile: { sex: 'M', birthYear: 3000, heightCm: 400 } };
  assert.ok(bmrMifflin(absurd, 75, now) < 3000, 'età/altezza assurde limitate');
});

test('peso target: ultima misura/wellness, fallback dichiarato al profilo', () => {
  const st = {
    profile: { weightKg: 80 },
    intervals: { wellness: [{ date: '2026-01-10', weightKg: 74 }] },
    body: { measurements: [{ date: '2026-01-12', weightKg: 73.5 }] }
  };
  assert.deepEqual(resolveWeight(st, '2026-01-15'), { kg: 73.5, source: 'misura', date: '2026-01-12' });
  assert.equal(resolveWeight({ profile: { weightKg: 80 } }, '2026-01-15').source, 'profilo');
  assert.deepEqual(resolveWeight({}, '2026-01-15'), { kg: null, source: 'assente', date: null });
});

test('target: proteine/grassi per kg limitati, niente valori negativi', () => {
  const st = { profile: { sex: 'M', birthYear: 1990, heightCm: 175, weightKg: 75 }, diet: { goal: 'performance', proteinPerKg: -2, fatPerKg: 99 } };
  const tg = nutritionTargets(st, 0, { today: '2026-01-15', now: new Date('2026-01-15T12:00:00Z') });
  assert.ok(tg.protein > 0);
  assert.equal(tg.fat, 150, 'fatPerKg limitato a 2');
  assert.ok(tg.kcal >= 1200 && tg.carbs >= 0);
});

function tdeeState({ weights, intake }) {
  return {
    profile: { sex: 'M', birthYear: 1990, heightCm: 175, weightKg: 75 },
    intervals: { wellness: weights.map(([date, weightKg]) => ({ date, weightKg })) },
    body: { measurements: [] },
    nutrition: Object.fromEntries(intake.map(([date, kcal]) => [date, { meals: [{ kcal }] }]))
  };
}

test('TDEE adattivo richiede span almeno 7 giorni e stessa finestra', () => {
  const short = tdeeState({
    weights: [['2026-01-13', 75], ['2026-01-14', 75.5], ['2026-01-15', 76]],
    intake: [['2026-01-12', 2000], ['2026-01-13', 2000], ['2026-01-14', 2000], ['2026-01-15', 2000]]
  });
  assert.equal(adaptiveTdee(short, { today: '2026-01-15', bmr: 1700 }), null, 'span 2 giorni: niente TDEE inventato');

  const ok = tdeeState({
    weights: [['2026-01-05', 75], ['2026-01-09', 75], ['2026-01-14', 75]],
    intake: [['2026-01-01', 5000], ['2026-01-06', 2400], ['2026-01-08', 2400], ['2026-01-10', 2400], ['2026-01-12', 2400], ['2026-01-20', 5000]]
  });
  const ad = adaptiveTdee(ok, { today: '2026-01-15', bmr: 1700 });
  assert.equal(ad.tdee, 2400, 'intake fuori finestra e futuro esclusi');
  assert.equal(ad.spanDays, 9);
  assert.equal(ad.intakeDays, 4);
});

test('TDEE adattivo dedupe per data e clamp rispetto al BMR', () => {
  const st = tdeeState({
    weights: [['2026-01-05', 76], ['2026-01-09', 75.5], ['2026-01-14', 75]],
    intake: [['2026-01-06', 2000], ['2026-01-08', 2000], ['2026-01-10', 2000], ['2026-01-12', 2000]]
  });
  st.body.measurements = [{ date: '2026-01-14', weightKg: 74 }, { date: '2026-01-14', weightKg: 74 }];
  const ad = adaptiveTdee(st, { today: '2026-01-15', bmr: 1700 });
  assert.equal(ad.samples, 3, 'duplicati stesso giorno contano una volta');
  assert.ok(ad.tdee <= Math.round(1700 * 2.5) && ad.tdee >= 1700, 'risultato in range plausibile');
});

test('readiness misurata bassa accettata, riga vuota = non disponibile', () => {
  const today = '2026-03-08';
  assert.deepEqual(
    assessReadiness({ intervals: { wellness: [{ date: today, readiness: 10 }] } }, today),
    { score: 10, source: 'intervals', date: today }
  );
  assert.equal(assessReadiness({ intervals: { wellness: [{ date: today }] } }, today), null);
  const candidates = trainingAlertCandidates({ intervals: { wellness: [{ date: today, readiness: 10 }] } }, today);
  assert.equal(candidates[0].type, 'low-readiness', 'alert proprio nei giorni peggiori');
});

test('contesto coach: readiness/ctl/atl mancanti = null, niente NaN', () => {
  const ctx = buildContext({ profile: { name: 'Test' }, intervals: { wellness: [{ date: '2026-01-01' }], activities: [], events: [] }, nutrition: {}, diet: {} }, 'Test');
  assert.equal(ctx.readiness.score, null);
  assert.equal(ctx.readiness.ctl, null);
  assert.equal(ctx.readiness.atl, null);
  assert.match(ctx.summary, /non disponibile/);
  assert.doesNotMatch(ctx.summary, /NaN|44/);
  const reply = localCoach(ctx);
  assert.match(reply, /non disponibile/);
  assert.doesNotMatch(reply, /NaN/);
});

test('contesto coach: readiness misurata 10 non viene scartata', () => {
  const ctx = buildContext({ profile: { name: 'Test' }, intervals: { wellness: [{ date: '2026-01-01', readiness: 10, ctl: 50, atl: 60 }], activities: [], events: [] }, nutrition: {}, diet: {} }, 'Test');
  assert.equal(ctx.readiness.score, 10);
  assert.equal(ctx.readiness.source, 'intervals');
  assert.equal(ctx.readiness.form, -10);
});

test('sync Intervals: 200 non-array è errore risorsa, conteggi post-normalizzazione', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/wellness')) return new Response(JSON.stringify({ error: 'formato cambiato' }), { status: 200 });
    if (u.includes('/activities')) return new Response(JSON.stringify([
      { id: 1, start_date_local: '2026-01-09T07:30:00', type: 'Ride', name: 'Ride' },
      { id: 2, type: 'Ride', name: 'Senza data' }
    ]), { status: 200 });
    return new Response(JSON.stringify([]), { status: 200 });
  };
  try {
    const data = await syncIntervals('i123', 'key', { oldest: '2026-01-01' });
    assert.equal(data.resources.wellness.ok, false);
    assert.match(data.resources.wellness.error, /non valida/);
    assert.equal(data.resources.activities.ok, true);
    assert.equal(data.resources.activities.imported, 1, 'importati post-normalizzazione');
    assert.equal(data.resources.activities.skipped, 1);
    assert.equal(data.wellness.length, 0);
  } finally { globalThis.fetch = originalFetch; }
});

test('profilo incompleto: target non disponibile, niente valori inventati', () => {
  const tg = nutritionTargets({ profile: { sex: null, birthYear: null, heightCm: null, weightKg: null } }, 0, { today: '2026-01-15' });
  assert.equal(tg.available, false);
  assert.deepEqual(tg.missing, ['sesso', 'anno di nascita', 'altezza', 'peso']);
  assert.equal(tg.kcal, null);
  assert.equal(tg.bmr, null);
  assert.equal(bmrMifflin({ profile: {} }, 75), null);
  const partial = nutritionTargets({ profile: { sex: 'F', birthYear: null, heightCm: 165, weightKg: 60 } }, 0, { today: '2026-01-15' });
  assert.equal(partial.available, false);
  assert.deepEqual(partial.missing, ['anno di nascita']);
  assert.ok(partial.protein > 0, 'proteine da peso noto restano calcolabili');
});
