/**
 * Garmin Connect Personal API: la chiave personale dell'atleta si scambia con
 * un token breve (24 ore, nessun refresh token) e non lascia mai il server.
 * Importa attività e dati di recupero (sonno, HRV, FC a riposo, Body Battery,
 * stress, respirazione, SpO2, peso, passi) rispettando le finestre massime
 * degli endpoint Garmin. Modulo con funzioni pure e client HTTP, testato in
 * tests/garmin.test.mjs.
 */

import { readResponseText } from './provider-http.mjs';
import { withRetry } from './sync-policy.mjs';
import { sportGroup } from './providers.mjs';

export const GARMIN_TOKEN_URL = 'https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token';
export const GARMIN_API_BASE = 'https://personal.connectapi.garmin.com';
export const GARMIN_KEY_PAGE = 'https://connect.garmin.com/app/settings/personalApiToken';
export const GARMIN_BACKFILL_DAYS = 365;
export const GARMIN_WINDOW_DAYS = Object.freeze({ dailySummaries: 365, sleep: 31, bodyBattery: 31, hrv: 366 });
export const GARMIN_ACTIVITY_PAGE_SIZE = 99;
export const GARMIN_MAX_ACTIVITY_PAGES = 25;

const num = (v) => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const round = (v, digits = 1) => {
  const p = 10 ** digits;
  return Math.round(v * p) / p;
};
const isIsoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const isoDate = (d = new Date()) => d.toISOString().slice(0, 10);
const addDaysIso = (value, offset) => {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + offset);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};
const bounded = (value, min, max) => {
  const n = num(value);
  if (n === null || n < min || n > max) return null;
  return n;
};

/** Richiesta di scambio della chiave personale Garmin con il token (testo semplice, JWT). */
export function garminTokenRequest(apiKey) {
  const key = String(apiKey ?? '').trim();
  if (!key) return { ok: false, error: 'chiave personale Garmin mancante' };
  return {
    ok: true,
    url: GARMIN_TOKEN_URL,
    method: 'POST',
    headers: { Authorization: `ApiKey ${key}`, Accept: 'text/plain' },
    body: ''
  };
}

/** Scadenza dal JWT (`exp`); se il token non è leggibile si usa un ripiego breve. */
export function garminTokenExpiry(token, nowSeconds) {
  const now = Number(nowSeconds) || Math.floor(Date.now() / 1000);
  const parts = String(token || '').split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
      const exp = Number(payload?.exp);
      if (Number.isFinite(exp) && exp > now) return exp;
    } catch { /* token non leggibile: ripiego sotto */ }
  }
  return now + 6 * 3600;
}

/** Finestre consecutive (estremi inclusi) entro il massimo di giorni dell'endpoint. */
export function garminWindows(oldest, newest, maxDays) {
  if (!isIsoDate(oldest) || !isIsoDate(newest) || oldest > newest) return [];
  const limit = Math.max(1, Math.floor(Number(maxDays) || 1));
  const out = [];
  let start = oldest;
  while (start <= newest) {
    const candidate = addDaysIso(start, limit - 1);
    const end = candidate < newest ? candidate : newest;
    out.push({ oldest: start, newest: end });
    start = addDaysIso(end, 1);
  }
  return out;
}

/** Inizio del backfill iniziale (un anno prima di oggi, al massimo due anni). */
export function garminBackfillStart(today, days = GARMIN_BACKFILL_DAYS) {
  if (!isIsoDate(today)) return today;
  const span = Math.max(1, Math.min(730, Number(days) || GARMIN_BACKFILL_DAYS));
  return addDaysIso(today, -span);
}

/** Messaggio italiano breve per UI e stato connessione; il dettaglio grezzo non esce. */
export function garminErrorMessage(err) {
  if (err?.code === 'garmin_key') return 'Chiave personale Garmin mancante.';
  const status = Number(err?.upstreamStatus ?? err?.status);
  const raw = String(err?.message || err || '');
  if (status === 400 || status === 401 || status === 403) {
    return 'Chiave personale Garmin non valida o scaduta: creane una nuova in Garmin Connect → API personale e ricollega.';
  }
  if (status === 404) return 'Dati Garmin non disponibili per questa richiesta.';
  if (status === 429) return 'Garmin sta limitando le richieste: riprova tra qualche minuto.';
  if (status >= 500 && status <= 599) return 'Garmin non è raggiungibile in questo momento: riprova più tardi.';
  if (/timeout|aborted|abort|fetch failed|network|socket|econn/i.test(raw)) return 'Garmin non raggiungibile: controlla la rete e riprova.';
  return 'Errore Garmin: riprova più tardi.';
}

/** Attività Garmin normalizzata nel formato attività dell'app (stessa forma di Intervals). */
export function normalizeGarminActivity(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const rawId = item.activityId ?? item.activity_id ?? item.id;
  if (rawId === null || rawId === undefined || rawId === '') return null;
  const start = String(item.startTimeLocal || item.startTimeGmt || item.startTime || '');
  const date = /^\d{4}-\d{2}-\d{2}/.test(start) ? start.slice(0, 10) : '';
  if (!date) return null;
  const rawType = item.activityType && typeof item.activityType === 'object'
    ? (item.activityType.typeKey || item.activityType.parentTypeKey || item.activityType.typeId || '')
    : item.activityType || item.activityTypeKey || '';
  const type = String(rawType || 'Attività Garmin');
  const durationSec = num(item.duration ?? item.durationInSeconds ?? item.elapsedDuration ?? item.movingDuration);
  const distanceM = num(item.distance ?? item.distanceInMeters ?? item.totalDistance);
  const avgHr = num(item.averageHR ?? item.averageHeartRateInBeatsPerMinute ?? item.avgHr);
  const avgPower = num(item.avgPower ?? item.averagePower);
  const elevation = num(item.elevationGain ?? item.totalElevationGain ?? item.elevationGainInMeters);
  const load = num(item.activityTrainingLoad ?? item.trainingLoad ?? item.trainingLoadScore);
  return {
    id: `garmin-${String(rawId)}`,
    date,
    time: /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(start) ? start.slice(11, 16) : '',
    type,
    sportGroup: sportGroup(type),
    name: String(item.activityName || item.name || 'Attività Garmin').slice(0, 140),
    distanceKm: round((distanceM ?? 0) / 1000, 1),
    movingMin: round((durationSec ?? 0) / 60, 1),
    elevationM: elevation === null ? null : round(elevation, 1),
    avgHr: avgHr === null ? null : round(avgHr, 1),
    avgPower: avgPower === null ? null : round(avgPower, 1),
    load: load === null ? 0 : Math.round(load),
    description: '',
    source: 'garmin',
    sourceId: String(rawId)
  };
}

function collectMatches(value, aliases, depth, out) {
  if (!value || typeof value !== 'object' || depth > 6) return;
  if (Array.isArray(value)) {
    for (const item of value) collectMatches(item, aliases, depth + 1, out);
    return;
  }
  for (const [key, raw] of Object.entries(value)) {
    const aliasIndex = aliases.indexOf(key.toLowerCase());
    if (aliasIndex >= 0) {
      const parsed = num(raw);
      if (parsed !== null) out.push({ aliasIndex, value: parsed });
    }
    if (raw && typeof raw === 'object') collectMatches(raw, aliases, depth + 1, out);
  }
}

function deepNumber(value, aliases) {
  const list = aliases.map((alias) => alias.toLowerCase());
  const out = [];
  collectMatches(value, list, 0, out);
  if (!out.length) return null;
  out.sort((a, b) => a.aliasIndex - b.aliasIndex);
  return out[0].value;
}

function dateOf(item) {
  if (!item || typeof item !== 'object') return null;
  const queue = [item];
  for (let steps = 0; queue.length && steps < 80; steps += 1) {
    const current = queue.shift();
    if (!current || typeof current !== 'object') continue;
    if (Array.isArray(current)) {
      for (const entry of current) if (entry && typeof entry === 'object') queue.push(entry);
      continue;
    }
    for (const [key, value] of Object.entries(current)) {
      if (typeof value !== 'string') continue;
      if (!['calendardate', 'date', 'sleepdate', 'day', 'measurementdate'].includes(key.toLowerCase())) continue;
      const match = value.match(/^(\d{4}-\d{2}-\d{2})/);
      if (match) return match[1];
    }
    for (const value of Object.values(current)) if (value && typeof value === 'object') queue.push(value);
  }
  return null;
}

function sleepQualityFrom(score) {
  if (score === null) return null;
  return score >= 85 ? 1 : score >= 70 ? 2 : score >= 55 ? 3 : 4;
}

function dailySummaryFields(item, date) {
  const row = { date };
  const steps = bounded(deepNumber(item, ['totalsteps', 'steps', 'stepcount', 'totalstepcount', 'dailysteps']), 0, 200000);
  if (steps !== null) row.steps = Math.round(steps);
  const restingHr = bounded(deepNumber(item, ['restingheartrate', 'restingheartratevalue', 'restingvalue', 'restinghr', 'rhr', 'restingheartrateinbeatsperminute']), 25, 150);
  if (restingHr !== null) row.restingHr = Math.round(restingHr);
  const stress = bounded(deepNumber(item, ['averagestresslevel', 'avgstresslevel', 'averagestress', 'avgstress', 'overallstresslevel', 'stresslevel', 'stressvalue']), 0, 100);
  if (stress !== null) row.stress = Math.round(stress);
  const battery = bounded(deepNumber(item, ['bodybatterymostrecentvalue', 'bodybatteryhighestvalue', 'bodybatteryvalue', 'bodybatterycurrentvalue', 'bodybatterylevel', 'mostrecentvalue', 'highestvalue', 'charged', 'bodybattery']), 0, 100);
  if (battery !== null) row.bodyBattery = Math.round(battery);
  const respiration = bounded(deepNumber(item, ['avgwakingrespirationvalue', 'avgsleeprespirationvalue', 'avgrespirationvalue', 'avgrespiration', 'averagerespiration', 'respiratoryrate', 'respirationavg']), 4, 60);
  if (respiration !== null) row.respiration = round(respiration, 1);
  const spo2 = bounded(deepNumber(item, ['averagespo2', 'avgspo2', 'avgsleepspo2', 'averageoxygensaturation', 'oxygensaturation', 'spo2average', 'spo2']), 50, 100);
  if (spo2 !== null) row.spo2 = round(spo2, 1);
  return row;
}

function sleepFields(item, date) {
  const row = { date };
  let sleepHours = null;
  const seconds = deepNumber(item, ['sleeptimeseconds', 'totalsleepseconds', 'sleepdurationseconds', 'sleeptimeinseconds', 'totalsleeptimeseconds']);
  if (seconds !== null && seconds > 0) sleepHours = round(seconds / 3600, 2);
  if (sleepHours === null) {
    const minutes = deepNumber(item, ['sleeptimeminutes', 'totalsleepminutes', 'sleepdurationminutes']);
    if (minutes !== null && minutes > 0) sleepHours = round(minutes / 60, 2);
  }
  if (sleepHours === null) {
    const hours = deepNumber(item, ['sleephours', 'sleepdurationhours', 'totalsleephours']);
    if (hours !== null && hours > 0) sleepHours = round(hours, 2);
  }
  if (sleepHours === null) {
    const phases = ['deepsleepseconds', 'lightsleepseconds', 'remsleepseconds']
      .map((key) => deepNumber(item, [key]))
      .filter((value) => value !== null);
    if (phases.length) sleepHours = round(phases.reduce((sum, value) => sum + value, 0) / 3600, 2);
  }
  if (sleepHours !== null && sleepHours > 0 && sleepHours <= 24) row.sleepHours = round(sleepHours, 1);
  const scoreRaw = deepNumber(item, ['sleepscore', 'sleepscorevalue', 'overallsleepscore'])
    ?? num(item?.sleepScores?.overall?.value)
    ?? num(item?.dailySleepDTO?.sleepScores?.overall?.value);
  const score = bounded(scoreRaw, 0, 100);
  if (score !== null) {
    row.sleepScore = Math.round(score);
    row.sleepQuality = sleepQualityFrom(Math.round(score));
  }
  const restingHr = bounded(deepNumber(item, ['restingheartrate', 'restingheartratevalue', 'restingvalue', 'restinghr', 'rhr']), 25, 150);
  if (restingHr !== null) row.restingHr = Math.round(restingHr);
  const hrv = bounded(deepNumber(item, ['avgovernighthrv', 'lastnightavg', 'lastnightaverage', 'hrvvalue']), 5, 400);
  if (hrv !== null) row.hrv = round(hrv, 1);
  const spo2 = bounded(deepNumber(item, ['averagespo2', 'avgspo2', 'avgsleepspo2', 'averageoxygensaturation']), 50, 100);
  if (spo2 !== null) row.spo2 = round(spo2, 1);
  const respiration = bounded(deepNumber(item, ['avgsleeprespirationvalue', 'avgwakingrespirationvalue', 'avgrespirationvalue', 'avgrespiration']), 4, 60);
  if (respiration !== null) row.respiration = round(respiration, 1);
  return row;
}

function hrvFields(item, date) {
  const row = { date };
  const hrv = bounded(deepNumber(item, ['lastnightavg', 'lastnightaverage', 'lastnightavghrv', 'last_night_avg_hrv_ms', 'hrvvalue', 'overnightavg', 'hrv']), 5, 400);
  if (hrv !== null) row.hrv = round(hrv, 1);
  return row;
}

function bodyBatteryFields(item, date) {
  const row = { date };
  let battery = deepNumber(item, ['bodybatterymostrecentvalue', 'bodybatteryhighestvalue', 'bodybatteryvalue', 'bodybatterylevel', 'charged']);
  if (battery === null && Array.isArray(item.bodyBatteryValuesArray)) {
    const pairs = item.bodyBatteryValuesArray.filter((pair) => Array.isArray(pair) && num(pair[1]) !== null);
    if (pairs.length) battery = num(pairs[pairs.length - 1][1]);
  }
  const value = bounded(battery, 0, 100);
  if (value !== null) row.bodyBattery = Math.round(value);
  return row;
}

function weightFields(item, date) {
  const row = { date };
  const kgRaw = num(item?.weightKg) ?? num(item?.massKg);
  const grams = num(item?.weight) ?? num(item?.weightInGrams);
  let weightKg = null;
  if (kgRaw !== null) weightKg = kgRaw > 300 ? kgRaw / 1000 : kgRaw;
  else if (grams !== null) weightKg = grams > 300 ? grams / 1000 : grams;
  const value = bounded(weightKg, 20, 300);
  if (value !== null) row.weightKg = round(value, 2);
  return row;
}

function extractList(payload, keys = []) {
  if (Array.isArray(payload)) {
    return payload.filter((item) => item && typeof item === 'object' && !Array.isArray(item));
  }
  if (!payload || typeof payload !== 'object') return [];
  for (const key of keys) {
    if (Array.isArray(payload[key])) {
      return payload[key].filter((item) => item && typeof item === 'object' && !Array.isArray(item));
    }
  }
  return [];
}

/**
 * Righe di benessere Garmin fuse per data (una riga per giorno, fonte
 * «garmin»): ogni campo arriva solo dalle risposte che lo contengono, senza
 * stime e senza inventare valori. L'input non viene modificato.
 */
export function garminWellnessRows(input = {}) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const byDate = new Map();
  const put = (row) => {
    if (!row || !isIsoDate(row.date)) return;
    const current = byDate.get(row.date) || { date: row.date, source: 'garmin' };
    for (const [key, value] of Object.entries(row)) {
      if (key === 'date' || value === null || value === undefined) continue;
      if (current[key] === undefined || current[key] === null) current[key] = value;
    }
    const hasValue = Object.keys(current).some((key) => !['date', 'source'].includes(key) && current[key] !== null && current[key] !== undefined);
    if (hasValue) byDate.set(row.date, current);
  };
  for (const item of extractList(source.dailySummaries, ['data'])) put(dailySummaryFields(item, dateOf(item)));
  for (const item of extractList(source.hrvSummaries, ['hrvSummaries', 'data'])) put(hrvFields(item, dateOf(item)));
  for (const item of extractList(source.sleepSummaries, ['data', 'sleepSummaries', 'summaries'])) put(sleepFields(item, dateOf(item)));
  for (const item of extractList(source.bodyBatteryReports, ['data', 'reports', 'bodyBatteryReports'])) put(bodyBatteryFields(item, dateOf(item)));
  const weightItems = Array.isArray(source.weightRange)
    ? source.weightRange
    : extractList(source.weightRange, ['dateWeightList', 'data', 'results']);
  for (const item of weightItems) if (item && typeof item === 'object') put(weightFields(item, dateOf(item)));
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

async function obtainGarminToken(apiKey, fetchImpl) {
  const request = garminTokenRequest(apiKey);
  if (!request.ok) {
    const err = new Error('Chiave personale Garmin mancante.');
    err.status = 400;
    err.code = 'garmin_key';
    throw err;
  }
  return withRetry(async () => {
    const res = await fetchImpl(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.body,
      redirect: 'error',
      signal: AbortSignal.timeout(15000)
    });
    const text = (await readResponseText(res, { label: 'di Garmin', maxBytes: 64 * 1024 })).trim();
    if (!res.ok) {
      const err = new Error(`Garmin token HTTP ${res.status}`);
      err.status = res.status;
      err.upstreamStatus = res.status;
      throw err;
    }
    let token = text;
    if (text.startsWith('{')) {
      try {
        const data = JSON.parse(text);
        token = String(data?.access_token || data?.token || '').trim();
      } catch { token = ''; }
    }
    if (!token || /\s/.test(token) || token.length > 8192) {
      const err = new Error('Risposta token Garmin non valida.');
      err.status = 502;
      throw err;
    }
    return { token, expiresAt: garminTokenExpiry(token, Math.floor(Date.now() / 1000)) };
  });
}

async function garminGet(state, path, params, fetchImpl) {
  const url = new URL(`${GARMIN_API_BASE}${path}`);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null) continue;
      url.searchParams.set(key, String(value));
    }
  }
  const request = async () => {
    let res = await fetchImpl(url.toString(), {
      method: 'GET',
      headers: { Authorization: `Bearer ${state.token}`, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(25000)
    });
    if (res.status === 401) {
      if (!state.refreshPromise) {
        state.refreshPromise = obtainGarminToken(state.apiKey, fetchImpl).then((fresh) => {
          state.token = fresh.token;
          state.expiresAt = fresh.expiresAt;
          return state.token;
        });
      }
      try {
        await state.refreshPromise;
      } catch (err) {
        state.refreshPromise = null;
        const mapped = new Error(garminErrorMessage(err));
        mapped.status = err?.status && Number(err.status) < 500 ? err.status : 502;
        mapped.upstreamStatus = err?.upstreamStatus ?? err?.status;
        mapped.detail = String(err?.message || err);
        throw mapped;
      }
      res = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: { Authorization: `Bearer ${state.token}`, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(25000)
      });
    }
    const text = await readResponseText(res, { label: 'di Garmin' });
    if (!res.ok) {
      const err = new Error(`Garmin HTTP ${res.status}`);
      err.status = res.status;
      err.upstreamStatus = res.status;
      throw err;
    }
    if (!text) return null;
    try { return JSON.parse(text); } catch { return null; }
  };
  return withRetry(request);
}

/**
 * Sync Garmin Connect Personal API: attività e dati di recupero nella finestra
 * [oldest, oggi]. Incrementale e idempotente lato merge (chiave attività
 * `garmin-<id>`, wellness per data). Se una risorsa fallisce le altre restano
 * importate e l'errore è riportato per risorsa; fallisce tutto solo se nessuna
 * risorsa risponde o la chiave viene rifiutata.
 */
export async function syncGarmin(apiKey, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('Lettura di rete non disponibile.');
  const today = isoDate();
  const days = Math.max(7, Math.min(730, Number(options.days) || 30));
  const oldest = isIsoDate(options.oldest) ? options.oldest : addDaysIso(today, -days);
  const newest = isIsoDate(options.newest) ? options.newest : today;
  let tokenInfo;
  try {
    tokenInfo = await obtainGarminToken(apiKey, fetchImpl);
  } catch (err) {
    const mapped = new Error(garminErrorMessage(err));
    mapped.status = err?.status && Number(err.status) < 500 ? err.status : 502;
    mapped.upstreamStatus = err?.upstreamStatus ?? err?.status;
    mapped.detail = String(err?.message || err);
    throw mapped;
  }
  const state = {
    apiKey: String(apiKey ?? '').trim(),
    token: tokenInfo.token,
    expiresAt: tokenInfo.expiresAt,
    refreshPromise: null
  };
  const fetchWindows = async (windows, pathFor, paramsFor, keys) => {
    const rows = [];
    for (const window of windows) {
      const payload = await garminGet(state, pathFor(window), paramsFor(window), fetchImpl);
      rows.push(...extractList(payload, keys));
    }
    return rows;
  };
  const tasks = [
    {
      resource: 'daily',
      run: () => fetchWindows(
        garminWindows(oldest, newest, GARMIN_WINDOW_DAYS.dailySummaries),
        () => '/usersummary-service/v2/dailysummaries',
        (window) => ({ startDate: window.oldest, endDate: window.newest }),
        ['data']
      )
    },
    {
      resource: 'sleep',
      run: () => fetchWindows(
        garminWindows(oldest, newest, GARMIN_WINDOW_DAYS.sleep),
        () => '/sleep-service/sleep/dailySleepSummariesByDate',
        (window) => ({ startDate: window.oldest, endDate: window.newest }),
        ['data', 'sleepSummaries', 'summaries']
      )
    },
    {
      resource: 'hrv',
      run: () => fetchWindows(
        garminWindows(oldest, newest, GARMIN_WINDOW_DAYS.hrv),
        (window) => `/hrv-service/hrv/daily/${window.oldest}/${window.newest}`,
        () => null,
        ['hrvSummaries', 'data']
      )
    },
    {
      resource: 'bodyBattery',
      run: () => fetchWindows(
        garminWindows(oldest, newest, GARMIN_WINDOW_DAYS.bodyBattery),
        () => '/wellness-service/wellness/bodyBattery/reports/daily',
        (window) => ({ startDate: window.oldest, endDate: window.newest }),
        ['data', 'reports', 'bodyBatteryReports']
      )
    },
    {
      resource: 'weight',
      run: async () => {
        const payload = await garminGet(state, `/weight-service/weight/range/${oldest}/${newest}`, null, fetchImpl);
        if (Array.isArray(payload)) return payload.filter((item) => item && typeof item === 'object');
        return extractList(payload, ['dateWeightList', 'data']);
      }
    },
    {
      resource: 'activities',
      run: async () => {
        const items = [];
        for (let page = 0; page < GARMIN_MAX_ACTIVITY_PAGES; page += 1) {
          const payload = await garminGet(state, '/activitylist-service/activities/search/activities', {
            start: page * GARMIN_ACTIVITY_PAGE_SIZE,
            limit: GARMIN_ACTIVITY_PAGE_SIZE,
            startDate: oldest,
            sortOrder: 'desc'
          }, fetchImpl);
          const pageItems = extractList(payload, ['activityList', 'activities', 'data']);
          items.push(...pageItems);
          if (pageItems.length < GARMIN_ACTIVITY_PAGE_SIZE) break;
        }
        return items;
      }
    }
  ];
  const settled = await Promise.allSettled(tasks.map((task) => task.run()));
  const resources = [];
  const errors = [];
  const values = {};
  tasks.forEach((task, index) => {
    const outcome = settled[index];
    if (outcome.status === 'fulfilled') {
      values[task.resource] = Array.isArray(outcome.value) ? outcome.value : [];
      resources.push({ resource: task.resource, ok: true, imported: values[task.resource].length, skipped: 0, error: null });
    } else {
      values[task.resource] = [];
      const message = garminErrorMessage(outcome.reason);
      resources.push({ resource: task.resource, ok: false, imported: 0, skipped: 0, error: message });
      errors.push(`${task.resource}: ${message}`);
    }
  });
  if (!resources.some((entry) => entry.ok)) {
    const err = new Error(errors[0] ? errors.join('; ') : 'Sync Garmin non riuscita.');
    err.status = 502;
    throw err;
  }
  const wellness = garminWellnessRows({
    dailySummaries: values.daily,
    sleepSummaries: values.sleep,
    hrvSummaries: values.hrv,
    bodyBatteryReports: values.bodyBattery,
    weightRange: values.weight
  });
  const byId = new Map();
  for (const item of values.activities) {
    const activity = normalizeGarminActivity(item);
    if (activity && !byId.has(activity.id)) byId.set(activity.id, activity);
  }
  return {
    source: 'garmin',
    fetchedAt: new Date().toISOString(),
    range: {
      wellness: { oldest, newest },
      activities: { oldest, newest },
      events: { oldest, newest }
    },
    wellness,
    activities: [...byId.values()],
    events: [],
    resources,
    errors
  };
}
