import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GARMIN_TOKEN_URL,
  garminBackfillStart,
  garminErrorMessage,
  garminTokenExpiry,
  garminTokenRequest,
  garminWellnessRows,
  garminWindows,
  normalizeGarminActivity,
  syncGarmin
} from '../server/garmin.mjs';
import { mergeIntervals, sourcePriority } from '../server/providers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('Garmin: la chiave personale si scambia con un token e la scadenza viene dal JWT', () => {
  const request = garminTokenRequest(' chiave-di-prova ');
  assert.equal(request.ok, true);
  assert.equal(request.method, 'POST');
  assert.equal(request.url, GARMIN_TOKEN_URL);
  assert.ok(request.url.includes('/personalapitoken-service/personal-api/personal-api-key/token'));
  assert.equal(request.headers.Authorization, 'ApiKey chiave-di-prova');
  assert.equal(garminTokenRequest('  ').ok, false);
  const payload = Buffer.from(JSON.stringify({ exp: 1800000000 })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.equal(garminTokenExpiry(`aaa.${payload}.ccc`, 1700000000), 1800000000);
  assert.equal(garminTokenExpiry('non-un-jwt', 1700000000), 1700000000 + 6 * 3600);
});

test('Garmin: finestre entro i limiti Garmin e backfill iniziale di un anno', () => {
  assert.deepEqual(garminWindows('2026-01-01', '2026-02-01', 31), [
    { oldest: '2026-01-01', newest: '2026-01-31' },
    { oldest: '2026-02-01', newest: '2026-02-01' }
  ]);
  assert.deepEqual(garminWindows('2026-12-26', '2026-12-26', 366), [{ oldest: '2026-12-26', newest: '2026-12-26' }]);
  assert.deepEqual(garminWindows('2026-02-01', '2026-01-01', 31), []);
  assert.equal(garminBackfillStart('2026-12-26'), '2025-12-26');
  assert.equal(garminErrorMessage({ status: 401 }), 'Chiave personale Garmin non valida o scaduta: creane una nuova in Garmin Connect → API personale e ricollega.');
  assert.match(garminErrorMessage({ status: 429 }), /limitando/);
  assert.match(garminErrorMessage(new Error('fetch failed')), /non raggiungibile/);
});

test('Garmin: attività normalizzate nel formato attività dell’app con id e fonte', () => {
  const activity = normalizeGarminActivity({
    activityId: 991,
    activityName: 'Giro in bici',
    startTimeLocal: '2026-12-20 08:30:00',
    activityType: { typeKey: 'cycling' },
    distance: 42000,
    duration: 5400,
    averageHR: 132,
    avgPower: 210,
    elevationGain: 640,
    activityTrainingLoad: 88
  });
  assert.equal(activity.id, 'garmin-991');
  assert.equal(activity.source, 'garmin');
  assert.equal(activity.sourceId, '991');
  assert.equal(activity.date, '2026-12-20');
  assert.equal(activity.time, '08:30');
  assert.equal(activity.type, 'cycling');
  assert.equal(activity.sportGroup, 'Bici');
  assert.equal(activity.distanceKm, 42);
  assert.equal(activity.movingMin, 90);
  assert.equal(activity.avgHr, 132);
  assert.equal(activity.avgPower, 210);
  assert.equal(activity.elevationM, 640);
  assert.equal(activity.load, 88);
  assert.equal(normalizeGarminActivity(null), null);
  assert.equal(normalizeGarminActivity({ activityId: null, startTimeLocal: '2026-12-20 08:30:00' }), null);
  assert.equal(normalizeGarminActivity({ activityId: 5, startTimeLocal: 'invalid' }), null);
});

test('Garmin: righe wellness fuse per data con sonno, HRV, FC, Body Battery, stress, respirazione, SpO2 e peso', () => {
  const input = {
    dailySummaries: [{
      calendarDate: '2026-12-20',
      movement: { steps: 9120, distanceMeters: 7034 },
      heartRate: { restingValue: 52, minValue: 47, maxValue: 151 },
      stress: { averageStressLevel: 28 },
      bodyBattery: { mostRecentValue: 76 },
      respiration: { avgWakingRespirationValue: 14.2 },
      pulseOx: { averageSpO2: 96.5 }
    }],
    hrvSummaries: {
      hrvSummaries: [
        { calendarDate: '2026-12-20', lastNightAvg: 58, weeklyAvg: 55 },
        { calendarDate: '2026-12-21', lastNightAvg: 61 }
      ]
    },
    sleepSummaries: [{
      calendarDate: '2026-12-20',
      sleepTimeSeconds: 27000,
      sleepScore: 84
    }, {
      calendarDate: '2026-12-22',
      dailySleepDTO: { sleepTimeSeconds: 25200, sleepScores: { overall: { value: 73 } } },
      avgOvernightHrv: 61,
      restingHeartRate: 48,
      wellnessSpO2SleepSummaryDTO: { averageSPO2: 95 }
    }],
    bodyBatteryReports: [{
      date: '2026-12-21',
      charged: 68,
      drained: 41,
      bodyBatteryValuesArray: [[1, 34], [2, 72]]
    }],
    weightRange: {
      dateWeightList: [
        { calendarDate: '2026-12-20', weight: 73100 },
        { calendarDate: '2026-12-22', weightKg: 73.4 }
      ]
    }
  };
  const snapshot = JSON.stringify(input);
  const rows = garminWellnessRows(input);
  assert.equal(JSON.stringify(input), snapshot, 'input non modificato');
  assert.deepEqual(rows.map((row) => row.date), ['2026-12-20', '2026-12-21', '2026-12-22']);
  assert.equal(rows.every((row) => row.source === 'garmin'), true);
  const first = rows[0];
  assert.equal(first.sleepHours, 7.5);
  assert.equal(first.sleepScore, 84);
  assert.equal(first.sleepQuality, 2);
  assert.equal(first.hrv, 58);
  assert.equal(first.restingHr, 52);
  assert.equal(first.steps, 9120);
  assert.equal(first.stress, 28);
  assert.equal(first.bodyBattery, 76);
  assert.equal(first.respiration, 14.2);
  assert.equal(first.spo2, 96.5);
  assert.equal(first.weightKg, 73.1);
  assert.equal(rows[1].hrv, 61);
  assert.equal(rows[1].bodyBattery, 68);
  assert.equal(rows[1].sleepHours, undefined, 'nessun valore inventato per il sonno mancante');
  const third = rows[2];
  assert.equal(third.sleepHours, 7);
  assert.equal(third.sleepScore, 73);
  assert.equal(third.sleepQuality, 2);
  assert.equal(third.hrv, 61);
  assert.equal(third.restingHr, 48);
  assert.equal(third.spo2, 95);
  assert.equal(third.weightKg, 73.4);
  assert.deepEqual(garminWellnessRows(null), []);
  assert.deepEqual(garminWellnessRows({ dailySummaries: [{ calendarDate: '2026-12-20' }] }), []);
});

test('Garmin: sync con token scambiato, Bearer sulle risorse, attività e wellness importati', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const href = String(url);
    calls.push({ url: href, method: init.method || 'GET', headers: init.headers || {} });
    if (href === GARMIN_TOKEN_URL) return new Response('token-uno', { status: 200 });
    if (href.includes('/usersummary-service/v2/dailysummaries')) {
      assert.ok(href.includes('startDate=') && href.includes('endDate='));
      return json({ data: [{
        calendarDate: '2026-12-20',
        movement: { steps: 9000 },
        heartRate: { restingValue: 50 },
        stress: { averageStressLevel: 30 },
        bodyBattery: { mostRecentValue: 75 },
        respiration: { avgWakingRespirationValue: 14 },
        pulseOx: { averageSpO2: 96 }
      }] });
    }
    if (href.includes('/sleep-service/sleep/dailySleepSummariesByDate')) {
      return json([{ calendarDate: '2026-12-20', sleepTimeSeconds: 27000, sleepScore: 84 }]);
    }
    if (href.includes('/hrv-service/hrv/daily/')) return json({ hrvSummaries: [{ calendarDate: '2026-12-20', lastNightAvg: 60 }] });
    if (href.includes('/wellness-service/wellness/bodyBattery/reports/daily')) return json([{ date: '2026-12-21', charged: 70 }]);
    if (href.includes('/weight-service/weight/range/')) return json({ dateWeightList: [{ calendarDate: '2026-12-20', weight: 73100 }] });
    if (href.includes('/activitylist-service/activities/search/activities')) {
      return json([{
        activityId: 991,
        activityName: 'Giro in bici',
        startTimeLocal: '2026-12-20 08:30:00',
        activityType: { typeKey: 'cycling' },
        distance: 42000,
        duration: 5400,
        averageHR: 132,
        avgPower: 210,
        elevationGain: 640,
        activityTrainingLoad: 88
      }]);
    }
    return json([]);
  };
  const data = await syncGarmin('chiave-garmin', { oldest: '2026-12-20', newest: '2026-12-21', fetchImpl });
  assert.equal(data.source, 'garmin');
  assert.equal(data.range.wellness.oldest, '2026-12-20');
  assert.equal(data.range.wellness.newest, '2026-12-21');
  assert.equal(data.range.activities.newest, '2026-12-21');
  const tokenCall = calls.find((call) => call.url === GARMIN_TOKEN_URL);
  assert.equal(tokenCall.method, 'POST');
  assert.equal(tokenCall.headers.Authorization, 'ApiKey chiave-garmin');
  const resourceCalls = calls.filter((call) => call.url !== GARMIN_TOKEN_URL);
  assert.ok(resourceCalls.length >= 6);
  assert.ok(resourceCalls.every((call) => call.headers.Authorization === 'Bearer token-uno'), 'sulle risorse viaggia solo il token, mai la chiave');
  assert.ok(resourceCalls.every((call) => !JSON.stringify(call).includes('chiave-garmin')));
  assert.equal(data.activities.length, 1);
  assert.equal(data.activities[0].id, 'garmin-991');
  const day = data.wellness.find((row) => row.date === '2026-12-20');
  assert.equal(day.sleepHours, 7.5);
  assert.equal(day.hrv, 60);
  assert.equal(day.restingHr, 50);
  assert.equal(day.steps, 9000);
  assert.equal(day.stress, 30);
  assert.equal(day.bodyBattery, 75);
  assert.equal(day.respiration, 14);
  assert.equal(day.spo2, 96);
  assert.equal(day.weightKg, 73.1);
  assert.equal(data.wellness.find((row) => row.date === '2026-12-21').bodyBattery, 70);
  assert.equal(data.resources.every((resource) => resource.ok), true);
  assert.deepEqual(data.errors, []);
});

test('Garmin: 401 su una risorsa rinnova il token una volta e ritenta', async () => {
  let tokenCount = 0;
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    const href = String(url);
    if (href === GARMIN_TOKEN_URL) {
      tokenCount += 1;
      return new Response(`token-${tokenCount}`, { status: 200 });
    }
    const auth = init.headers?.Authorization || '';
    seen.push({ href, auth });
    if (href.includes('/usersummary-service/v2/dailysummaries')) {
      if (auth === 'Bearer token-1') return json({}, 401);
      return json({ data: [{ calendarDate: '2026-12-20', heartRate: { restingValue: 52 } }] });
    }
    if (href.includes('/sleep-service/sleep/dailySleepSummariesByDate')) return json([]);
    if (href.includes('/hrv-service/hrv/daily/')) return json({ hrvSummaries: [] });
    if (href.includes('/wellness-service/wellness/bodyBattery/reports/daily')) return json([]);
    if (href.includes('/weight-service/weight/range/')) return json({ dateWeightList: [] });
    if (href.includes('/activitylist-service/activities/search/activities')) return json([]);
    return json([]);
  };
  const data = await syncGarmin('chiave-garmin', { oldest: '2026-12-20', fetchImpl });
  assert.equal(tokenCount, 2, 'un solo rinnovo del token');
  assert.equal(data.wellness.find((row) => row.date === '2026-12-20').restingHr, 52);
  assert.ok(seen.some((call) => call.href.includes('/usersummary-service/v2/dailysummaries') && call.auth === 'Bearer token-2'));
});

test('Garmin: una risorsa in errore non blocca le altre; tutte in errore o chiave rifiutata falliscono in italiano', async () => {
  const partial = async (url) => {
    const href = String(url);
    if (href === GARMIN_TOKEN_URL) return new Response('token-uno', { status: 200 });
    if (href.includes('/usersummary-service/v2/dailysummaries')) return json({ data: [{ calendarDate: '2026-12-20', movement: { steps: 8000 } }] });
    if (href.includes('/sleep-service/sleep/dailySleepSummariesByDate')) return json({ errore: 'x' }, 404);
    if (href.includes('/hrv-service/hrv/daily/')) return json({ hrvSummaries: [] });
    if (href.includes('/wellness-service/wellness/bodyBattery/reports/daily')) return json([]);
    if (href.includes('/weight-service/weight/range/')) return json({ dateWeightList: [] });
    if (href.includes('/activitylist-service/activities/search/activities')) return json([]);
    return json([]);
  };
  const data = await syncGarmin('chiave-garmin', { oldest: '2026-12-20', fetchImpl: partial });
  const sleep = data.resources.find((resource) => resource.resource === 'sleep');
  assert.equal(sleep.ok, false);
  assert.equal(sleep.error, 'Dati Garmin non disponibili per questa richiesta.');
  assert.ok(data.errors.some((entry) => entry.startsWith('sleep:')));
  assert.equal(data.wellness[0].steps, 8000);

  const allFail = async (url) => {
    const href = String(url);
    if (href === GARMIN_TOKEN_URL) return new Response('token-uno', { status: 200 });
    return json({ errore: 'x' }, 404);
  };
  await assert.rejects(() => syncGarmin('chiave-garmin', { oldest: '2026-12-20', fetchImpl: allFail }), /Dati Garmin non disponibili/);

  const rejected = async (url) => {
    if (String(url) === GARMIN_TOKEN_URL) return new Response('chiave rifiutata', { status: 401 });
    return json([]);
  };
  await assert.rejects(
    () => syncGarmin('chiave-sbagliata', { oldest: '2026-12-20', fetchImpl: rejected }),
    (err) => {
      assert.match(err.message, /Chiave personale Garmin non valida o scaduta/);
      return true;
    }
  );
});

test('Garmin: merge idempotente, priorità dopo Intervals e campi nuovi conservati', async () => {
  assert.ok(sourcePriority('intervals') > sourcePriority('garmin'));
  assert.ok(sourcePriority('garmin') > sourcePriority('mcp:garmin'));
  assert.ok(sourcePriority('mcp:garmin') > sourcePriority('altro'));
  const state = { intervals: { fetchedAt: null, wellness: [], activities: [], events: [] } };
  const payload = {
    source: 'garmin',
    fetchedAt: '2026-12-26T10:00:00.000Z',
    wellness: [{
      date: '2026-12-20', sleepHours: 7.5, hrv: 60, restingHr: 50, steps: 9000, stress: 28,
      bodyBattery: 76, respiration: 14.2, spo2: 96.5, weightKg: 73.1, source: 'garmin'
    }],
    activities: [{ id: 'garmin-991', date: '2026-12-20', name: 'Giro', source: 'garmin', sourceId: '991' }],
    events: []
  };
  const first = await mergeIntervals(state, payload);
  assert.equal(first.counts.wellness.added, 1);
  assert.equal(first.counts.activities.added, 1);
  const second = await mergeIntervals(state, payload);
  assert.equal(second.counts.wellness.added, 0);
  assert.equal(second.counts.activities.added, 0);
  assert.equal(state.intervals.wellness.length, 1);
  assert.equal(state.intervals.activities.length, 1);
  assert.equal(state.intervals.wellness[0].fieldsSource.bodyBattery, 'garmin');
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
    wellness: [{ date: '2026-12-20', sleepHours: 8, hrv: null, source: 'intervals' }],
    activities: [],
    events: []
  });
  const row = state.intervals.wellness[0];
  assert.equal(row.sleepHours, 8, 'Intervals resta la fonte primaria');
  assert.equal(row.hrv, 60, 'null di Intervals non azzera il valore Garmin');
  assert.equal(row.bodyBattery, 76);
  assert.equal(row.respiration, 14.2);
  assert.equal(row.spo2, 96.5);
  assert.equal(row.fieldsSource.bodyBattery, 'garmin');
});

test('Integrazioni: card Garmin con chiave personale, sync e scollegamento senza perdere i dati', () => {
  const app = read('web/src/App.tsx');
  const server = read('server.mjs');
  assert.ok(app.includes('<span className="kicker">Garmin Connect</span>'));
  assert.ok(app.includes('Chiave personale Garmin Connect'));
  assert.ok(app.includes('https://connect.garmin.com/app/settings/personalApiToken'));
  assert.ok(app.includes("api('/api/connections/garmin', { method: 'POST', body: JSON.stringify({ apiKey: apiKeyValue }) })"));
  assert.ok(app.includes("api('/api/connections/garmin/sync', { method: 'POST', body: JSON.stringify({ full }) })"));
  assert.ok(app.includes("Scollegare Garmin Connect? I dati già sincronizzati restano nel tuo account."));
  assert.ok(app.includes("busy === 'garmin-connect'"));
  assert.ok(server.includes("p === '/api/connections/garmin' && method === 'POST'"));
  assert.ok(server.includes("p === '/api/connections/garmin/sync' && method === 'POST'"));
  assert.ok(server.includes("runGarminSync(conn.userId, apiKey, { trigger: 'scheduled' })"));
});
