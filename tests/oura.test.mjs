import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  OURA_TOKEN_PAGE,
  ouraBackfillStart,
  ouraErrorMessage,
  ouraWellnessRows,
  ouraWindows,
  syncOura
} from '../server/oura.mjs';
import { mergeIntervals, sourcePriority } from '../server/providers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('Oura: finestre entro i limiti Oura, backfill iniziale e messaggi in italiano', () => {
  assert.equal(OURA_TOKEN_PAGE, 'https://cloud.ouraring.com/personal-access-tokens');
  assert.deepEqual(ouraWindows('2026-01-01', '2026-02-01', 30), [
    { oldest: '2026-01-01', newest: '2026-01-30' },
    { oldest: '2026-01-31', newest: '2026-02-01' }
  ]);
  assert.deepEqual(ouraWindows('2026-12-26', '2026-12-26', 30), [{ oldest: '2026-12-26', newest: '2026-12-26' }]);
  assert.deepEqual(ouraWindows('2026-02-01', '2026-01-01', 30), []);
  assert.equal(ouraBackfillStart('2026-12-26'), '2025-12-26');
  assert.match(ouraErrorMessage({ code: 'oura_token' }), /Token personale Oura/);
  assert.equal(ouraErrorMessage({ status: 401 }), 'Token personale Oura non valido o scaduto: creane uno nuovo in Oura → Token di accesso personali e ricollega.');
  assert.match(ouraErrorMessage({ status: 403 }, { phase: 'auth' }), /abbonamento Oura scaduto/);
  assert.equal(ouraErrorMessage({ status: 403 }), 'Dati Oura non disponibili per questa voce (anello o abbonamento).');
  assert.equal(ouraErrorMessage({ status: 404 }), 'Dati Oura non disponibili per questa richiesta.');
  assert.match(ouraErrorMessage({ status: 429 }), /limitando/);
  assert.match(ouraErrorMessage({ status: 400 }), /Richiesta Oura non valida/);
  assert.match(ouraErrorMessage({ status: 422 }), /Richiesta Oura non valida/);
  assert.match(ouraErrorMessage({ status: 503 }), /non è raggiungibile/);
  assert.match(ouraErrorMessage(new Error('fetch failed')), /non raggiungibile/);
  assert.equal(ouraErrorMessage(new Error('boh')), 'Errore Oura: riprova più tardi.');
});

test('Oura: righe wellness fuse per data con sonno, readiness, HRV, FC, resilienza, SpO2, passi e stress', () => {
  const input = {
    sleep: [
      { day: '2026-12-20', type: 'long_sleep', total_sleep_duration: 27000, average_hrv: 58, lowest_heart_rate: 48, average_breath: 14.2, average_heart_rate: 61 },
      { day: '2026-12-20', type: 'late_nap', total_sleep_duration: 3600, average_hrv: 25, lowest_heart_rate: 44 },
      { day: '2026-12-21', type: 'deleted', total_sleep_duration: 25200, average_hrv: 70 },
      { day: '2026-12-22', type: 'long_sleep', deep_sleep_duration: 5400, light_sleep_duration: 18000, rem_sleep_duration: 7200, average_hrv: 60, lowest_heart_rate: 49, average_breath: 13.8 },
      { day: '2026-12-23', type: 'long_sleep', total_sleep_duration: 27000, average_hrv: 2, lowest_heart_rate: 200, average_breath: 99 }
    ],
    dailySleep: [
      { day: '2026-12-20', score: 84 },
      { day: '2026-12-22', score: 90 },
      { day: '2026-12-23', score: 140 },
      { day: 'not-a-date', score: 50 }
    ],
    dailyReadiness: [
      { day: '2026-12-20', score: 82, temperature_deviation: 0.3 },
      { day: '2026-12-22', score: 45 }
    ],
    dailyActivity: [
      { day: '2026-12-20', steps: 9120, active_calories: 520, total_calories: 2140 },
      { day: '2026-12-23', steps: -5 }
    ],
    dailySpo2: [
      { day: '2026-12-20', spo2_percentage: { average: 96.5 }, breathing_disturbance_index: 4 },
      { day: '2026-12-23', spo2_percentage: { average: 30 } }
    ],
    dailyResilience: [
      { day: '2026-12-20', level: 'solid', contributors: {} },
      { day: '2026-12-23', level: 'unknown' }
    ],
    dailyStress: [
      { day: '2026-12-20', day_summary: 'restored', stress_high: 3600, recovery_high: 7200 },
      { day: '2026-12-23', day_summary: 'weird' }
    ]
  };
  const snapshot = JSON.stringify(input);
  const rows = ouraWellnessRows(input);
  assert.equal(JSON.stringify(input), snapshot, 'input non modificato');
  assert.deepEqual(rows.map((row) => row.date), ['2026-12-20', '2026-12-22', '2026-12-23']);
  assert.equal(rows.every((row) => row.source === 'oura'), true);
  const first = rows[0];
  assert.equal(first.sleepHours, 7.5);
  assert.equal(first.sleepScore, 84);
  assert.equal(first.sleepQuality, 2);
  assert.equal(first.hrv, 58);
  assert.equal(first.restingHr, 48);
  assert.equal(first.respiration, 14.2);
  assert.equal(first.readiness, 82);
  assert.equal(first.steps, 9120);
  assert.equal(first.spo2, 96.5);
  assert.equal(first.resilience, 'Solida');
  assert.equal(first.stressSummary, 'Recupero');
  assert.equal(rows.some((row) => row.date === '2026-12-21'), false, 'sonno cancellato ignorato');
  const second = rows[1];
  assert.equal(second.sleepHours, 8.5);
  assert.equal(second.sleepScore, 90);
  assert.equal(second.sleepQuality, 1);
  assert.equal(second.hrv, 60);
  assert.equal(second.restingHr, 49);
  assert.equal(second.respiration, 13.8);
  assert.equal(second.readiness, 45);
  const third = rows[2];
  assert.equal(third.sleepHours, 7.5);
  assert.equal(third.sleepScore, undefined, 'punteggio fuori scala scartato');
  assert.equal(third.hrv, undefined);
  assert.equal(third.restingHr, undefined);
  assert.equal(third.respiration, undefined);
  assert.equal(third.steps, undefined);
  assert.equal(third.spo2, undefined);
  assert.equal(third.resilience, undefined);
  assert.equal(third.stressSummary, undefined);
  assert.deepEqual(ouraWellnessRows(null), []);
  assert.deepEqual(ouraWellnessRows({ dailySleep: [{ day: '2026-12-20', score: null }] }), []);
  const wrapped = ouraWellnessRows({ dailySleep: { data: [{ day: '2026-12-20', score: 75 }] } });
  assert.equal(wrapped[0].sleepScore, 75);
  const qualities = ouraWellnessRows({
    dailySleep: [
      { day: '2026-01-01', score: 85 },
      { day: '2026-01-02', score: 70 },
      { day: '2026-01-03', score: 55 },
      { day: '2026-01-04', score: 40 }
    ]
  });
  assert.deepEqual(qualities.map((row) => [row.date, row.sleepQuality]), [
    ['2026-01-01', 1],
    ['2026-01-02', 2],
    ['2026-01-03', 3],
    ['2026-01-04', 4]
  ]);
});

test('Oura: sync con token validato, Bearer e User-Agent, paginazione e wellness importato', async () => {
  const calls = [];
  let sleepPageCalls = 0;
  const fetchImpl = async (url, init = {}) => {
    const href = String(url);
    const parsed = new URL(href);
    calls.push({ href, pathname: parsed.pathname, params: parsed.searchParams, method: init.method || 'GET', headers: init.headers || {} });
    if (parsed.pathname === '/v2/usercollection/personal_info') return json({ id: 'oura-test' });
    if (parsed.pathname === '/v2/usercollection/sleep') {
      return json({ data: [
        { day: '2026-12-20', type: 'long_sleep', total_sleep_duration: 27000, average_hrv: 58, lowest_heart_rate: 50, average_breath: 14.2, average_heart_rate: 63 },
        { day: '2026-12-20', type: 'late_nap', total_sleep_duration: 1800, average_hrv: 20 }
      ], next_token: null });
    }
    if (parsed.pathname === '/v2/usercollection/daily_sleep') {
      sleepPageCalls += 1;
      if (!parsed.searchParams.get('next_token')) {
        return json({ data: [{ day: '2026-12-20', score: 84 }], next_token: 'pagina-2' });
      }
      return json({ data: [{ day: '2026-12-21', score: 73 }], next_token: null });
    }
    if (parsed.pathname === '/v2/usercollection/daily_readiness') {
      return json({ data: [{ day: '2026-12-20', score: 81 }, { day: '2026-12-21', score: 66 }] });
    }
    if (parsed.pathname === '/v2/usercollection/daily_activity') {
      return json({ data: [{ day: '2026-12-20', steps: 9120 }] });
    }
    if (parsed.pathname === '/v2/usercollection/daily_spo2') {
      return json({ data: [{ day: '2026-12-20', spo2_percentage: { average: 96.5 } }] });
    }
    if (parsed.pathname === '/v2/usercollection/daily_resilience') {
      return json({ data: [{ day: '2026-12-20', level: 'solid' }] });
    }
    if (parsed.pathname === '/v2/usercollection/daily_stress') {
      return json({ data: [{ day: '2026-12-20', day_summary: 'restored' }] });
    }
    return json({ data: [] });
  };
  const data = await syncOura('token-oura', { oldest: '2026-12-20', newest: '2026-12-21', fetchImpl });
  assert.equal(data.source, 'oura');
  assert.deepEqual(data.range, { wellness: { oldest: '2026-12-20', newest: '2026-12-21' } });
  assert.equal(calls[0].pathname, '/v2/usercollection/personal_info');
  assert.equal(calls[0].headers.Authorization, 'Bearer token-oura');
  assert.equal(calls[0].headers['User-Agent'], 'HealthAthleteAIHub/1.2.0');
  const resourceCalls = calls.filter((call) => call.pathname !== '/v2/usercollection/personal_info');
  assert.equal(resourceCalls.length, 8, '7 risorse più la seconda pagina del sonno');
  assert.ok(resourceCalls.every((call) => call.headers.Authorization === 'Bearer token-oura'));
  assert.ok(resourceCalls.every((call) => call.headers['User-Agent'] === 'HealthAthleteAIHub/1.2.0'));
  assert.ok(resourceCalls.every((call) => !call.href.includes('token-oura')), 'il token non finisce negli URL');
  assert.ok(resourceCalls.every((call) => call.params.get('start_date') === '2026-12-20' && call.params.get('end_date') === '2026-12-21'));
  assert.equal(sleepPageCalls, 2);
  const pageTwo = calls.filter((call) => call.pathname === '/v2/usercollection/daily_sleep')[1];
  assert.equal(pageTwo.params.get('next_token'), 'pagina-2');
  assert.equal(data.resources.every((resource) => resource.ok), true);
  assert.deepEqual(data.errors, []);
  const day = data.wellness.find((row) => row.date === '2026-12-20');
  assert.equal(day.sleepHours, 7.5);
  assert.equal(day.sleepScore, 84);
  assert.equal(day.sleepQuality, 2);
  assert.equal(day.hrv, 58);
  assert.equal(day.restingHr, 50);
  assert.equal(day.respiration, 14.2);
  assert.equal(day.readiness, 81);
  assert.equal(day.steps, 9120);
  assert.equal(day.spo2, 96.5);
  assert.equal(day.resilience, 'Solida');
  assert.equal(day.stressSummary, 'Recupero');
  const next = data.wellness.find((row) => row.date === '2026-12-21');
  assert.equal(next.sleepScore, 73);
  assert.equal(next.sleepQuality, 2);
  assert.equal(next.readiness, 66);
  assert.equal(next.sleepHours, undefined);
});

test('Oura: il sync spezza le finestre oltre i 30 giorni', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.pathname === '/v2/usercollection/personal_info') return json({ id: 'oura-test' });
    calls.push({ pathname: parsed.pathname, start: parsed.searchParams.get('start_date'), end: parsed.searchParams.get('end_date') });
    return json({ data: [] });
  };
  const data = await syncOura('token-oura', { oldest: '2026-01-01', newest: '2026-02-05', fetchImpl });
  assert.deepEqual(data.wellness, []);
  const sleepCalls = calls.filter((call) => call.pathname === '/v2/usercollection/sleep');
  assert.deepEqual(sleepCalls, [
    { pathname: '/v2/usercollection/sleep', start: '2026-01-01', end: '2026-01-30' },
    { pathname: '/v2/usercollection/sleep', start: '2026-01-31', end: '2026-02-05' }
  ]);
  assert.equal(calls.length, 14, '7 risorse per 2 finestre');
});

test('Oura: una risorsa in errore non blocca le altre; tutte in errore o token rifiutato falliscono in italiano', async () => {
  const partialFetch = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.pathname === '/v2/usercollection/personal_info') return json({ id: 'oura-test' });
    if (parsed.pathname === '/v2/usercollection/daily_stress') return json({ message: 'forbidden' }, 403);
    if (parsed.pathname === '/v2/usercollection/daily_readiness') return json({ data: [{ day: '2026-12-20', score: 80 }] });
    if (parsed.pathname === '/v2/usercollection/daily_activity') return json({ data: [{ day: '2026-12-20', steps: 8000 }] });
    return json({ data: [] });
  };
  const data = await syncOura('token-oura', { oldest: '2026-12-20', newest: '2026-12-20', fetchImpl: partialFetch });
  const stressResource = data.resources.find((resource) => resource.resource === 'dailyStress');
  assert.equal(stressResource.ok, false);
  assert.equal(stressResource.error, 'Dati Oura non disponibili per questa voce (anello o abbonamento).');
  assert.ok(data.errors.some((entry) => entry.startsWith('dailyStress:')));
  assert.equal(data.wellness[0].readiness, 80);
  assert.equal(data.wellness[0].steps, 8000);

  const allFailFetch = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.pathname === '/v2/usercollection/personal_info') return json({ id: 'oura-test' });
    return json({ message: 'forbidden' }, 403);
  };
  await assert.rejects(
    () => syncOura('token-oura', { oldest: '2026-12-20', newest: '2026-12-20', fetchImpl: allFailFetch }),
    /Dati Oura non disponibili per questa voce/
  );

  let collectionCalls = 0;
  const rejectedFetch = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.pathname === '/v2/usercollection/personal_info') return json({ message: 'invalid token' }, 401);
    collectionCalls += 1;
    return json({ data: [] });
  };
  await assert.rejects(
    () => syncOura('token-sbagliato', { oldest: '2026-12-20', newest: '2026-12-20', fetchImpl: rejectedFetch }),
    (err) => {
      assert.match(err.message, /Token personale Oura non valido o scaduto/);
      assert.equal(err.status, 401);
      return true;
    }
  );
  assert.equal(collectionCalls, 0, 'con token rifiutato non partono le risorse');

  const forbiddenAuth = async (url) => {
    if (new URL(String(url)).pathname === '/v2/usercollection/personal_info') return json({ message: 'subscription' }, 403);
    return json({ data: [] });
  };
  await assert.rejects(
    () => syncOura('token-abbonamento', { oldest: '2026-12-20', newest: '2026-12-20', fetchImpl: forbiddenAuth }),
    /abbonamento Oura scaduto/
  );

  let fetchCalled = false;
  const missingTokenFetch = async () => { fetchCalled = true; return json({}); };
  await assert.rejects(() => syncOura('  ', { fetchImpl: missingTokenFetch }), /Token personale Oura/);
  await assert.rejects(() => syncOura('token con spazi', { fetchImpl: missingTokenFetch }), /senza spazi né a capo/);
  assert.equal(fetchCalled, false);
});

test('Oura: merge idempotente, priorità tra fonti e campi resilienza e stress conservati', async () => {
  assert.ok(sourcePriority('intervals') > sourcePriority('garmin'));
  assert.ok(sourcePriority('garmin') > sourcePriority('oura'));
  assert.ok(sourcePriority('oura') > sourcePriority('mcp:garmin'));
  assert.ok(sourcePriority('oura') > sourcePriority('demo'));
  const ouraPayload = {
    source: 'oura',
    fetchedAt: '2026-12-26T10:00:00.000Z',
    wellness: [{
      date: '2026-12-20', sleepHours: 7.5, sleepQuality: 2, sleepScore: 84, hrv: 58, restingHr: 48,
      readiness: 82, steps: 9120, spo2: 96.5, resilience: 'Solida', stressSummary: 'Recupero', source: 'oura'
    }],
    activities: [],
    events: []
  };
  const state = { intervals: { fetchedAt: null, wellness: [], activities: [], events: [] } };
  const first = await mergeIntervals(state, ouraPayload);
  assert.equal(first.counts.wellness.added, 1);
  const second = await mergeIntervals(state, ouraPayload);
  assert.equal(second.counts.wellness.added, 0);
  assert.equal(state.intervals.wellness.length, 1);
  assert.equal(state.intervals.wellness[0].fieldsSource.resilience, 'oura');
  assert.equal(state.intervals.wellness[0].fieldsSource.stressSummary, 'oura');

  await mergeIntervals(state, {
    source: 'garmin',
    fetchedAt: '2026-12-26T10:30:00.000Z',
    wellness: [{ date: '2026-12-20', sleepHours: 8, hrv: 60, restingHr: 50, steps: 9000, source: 'garmin' }],
    activities: [],
    events: []
  });
  let row = state.intervals.wellness[0];
  assert.equal(row.sleepHours, 8, 'Garmin ha priorità su Oura');
  assert.equal(row.hrv, 60);
  assert.equal(row.steps, 9000);
  assert.equal(row.resilience, 'Solida', 'i campi solo Oura restano');
  assert.equal(row.stressSummary, 'Recupero');
  assert.equal(row.fieldsSource.resilience, 'oura');
  assert.equal(row.source, 'garmin');

  await mergeIntervals(state, ouraPayload);
  row = state.intervals.wellness[0];
  assert.equal(row.sleepHours, 8, 'Oura non sovrascrive Garmin');
  assert.equal(row.fieldsSource.sleepHours, 'garmin');

  await mergeIntervals(state, {
    source: 'intervals',
    fetchedAt: '2026-12-26T11:00:00.000Z',
    range: {
      wellness: { oldest: '2026-12-20', newest: '2026-12-26' },
      activities: { oldest: '2026-12-20', newest: '2026-12-26' },
      events: { oldest: '2026-12-20', newest: '2026-12-26' }
    },
    resources: {
      wellness: { ok: true, skipped: 0 },
      activities: { ok: true, skipped: 0 },
      events: { ok: true, skipped: 0 }
    },
    wellness: [{ date: '2026-12-20', sleepHours: 8.2, hrv: null, source: 'intervals' }],
    activities: [],
    events: []
  });
  row = state.intervals.wellness[0];
  assert.equal(row.sleepHours, 8.2, 'Intervals resta la fonte primaria');
  assert.equal(row.hrv, 60, 'null di Intervals non azzera il valore Garmin');
  assert.equal(row.restingHr, 50);
  assert.equal(row.resilience, 'Solida');
  assert.equal(row.stressSummary, 'Recupero');
  assert.equal(row.fieldsSource.resilience, 'oura');

  const reverseState = { intervals: { fetchedAt: null, wellness: [], activities: [], events: [] } };
  await mergeIntervals(reverseState, {
    source: 'garmin',
    fetchedAt: '2026-12-26T09:00:00.000Z',
    wellness: [{ date: '2026-12-20', sleepHours: 8, hrv: 60, source: 'garmin' }],
    activities: [],
    events: []
  });
  await mergeIntervals(reverseState, ouraPayload);
  const filled = reverseState.intervals.wellness[0];
  assert.equal(filled.sleepHours, 8);
  assert.equal(filled.hrv, 60);
  assert.equal(filled.steps, 9120, 'Oura riempie i vuoti');
  assert.equal(filled.resilience, 'Solida');
  assert.equal(filled.fieldsSource.sleepHours, 'garmin');
  assert.equal(filled.fieldsSource.steps, 'oura');
  assert.equal(filled.source, 'garmin');
});

test('Integrazioni: card Oura con token personale, sync e scollegamento senza perdere i dati', () => {
  const app = read('web/src/App.tsx');
  const server = read('server.mjs');
  assert.ok(app.includes('<span className="kicker">Oura</span>'));
  assert.ok(app.includes('Token personale Oura'));
  assert.ok(app.includes('https://cloud.ouraring.com/personal-access-tokens'));
  assert.ok(app.includes("api('/api/connections/oura', { method: 'POST', body: JSON.stringify({ token: tokenValue }) })"));
  assert.ok(app.includes("api('/api/connections/oura/sync', { method: 'POST', body: JSON.stringify({ full }) })"));
  assert.ok(app.includes("Scollegare Oura? I dati già sincronizzati restano nel tuo account."));
  assert.ok(app.includes("busy === 'oura-connect'"));
  assert.ok(server.includes("p === '/api/connections/oura' && method === 'POST'"));
  assert.ok(server.includes("p === '/api/connections/oura/sync' && method === 'POST'"));
  assert.ok(server.includes("runOuraSync(conn.userId, token, { trigger: 'scheduled' })"));
  assert.ok(server.includes("listOuraConnections()"));
  assert.ok(server.includes("'/api/connections/oura', '/api/connections/oura/sync'"));
});
