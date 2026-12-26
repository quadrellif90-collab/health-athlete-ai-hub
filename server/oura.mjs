/**
 * Oura API v2: il token personale incollato dall'atleta non lascia mai il
 * server. Importa sonno, readiness, HRV, FC a riposo, resilienza, SpO2,
 * passi e stress giornalieri rispettando le finestre massime degli endpoint
 * Oura. Modulo con funzioni pure e client HTTP, testato in tests/oura.test.mjs.
 */

import { readResponseText } from './provider-http.mjs';
import { withRetry } from './sync-policy.mjs';
import { APP_VERSION } from './version.mjs';

export const OURA_API_BASE = 'https://api.ouraring.com';
export const OURA_TOKEN_PAGE = 'https://cloud.ouraring.com/personal-access-tokens';
export const OURA_BACKFILL_DAYS = 365;
export const OURA_WINDOW_DAYS = 30;
export const OURA_MAX_PAGES = 20;

const OURA_RESILIENCE_LABELS = Object.freeze({
  limited: 'Limitata',
  adequate: 'Adeguata',
  solid: 'Solida',
  strong: 'Forte',
  exceptional: 'Eccezionale'
});
const OURA_STRESS_LABELS = Object.freeze({
  restored: 'Recupero',
  normal: 'Normale',
  stressful: 'Stressante'
});
const OURA_RESOURCES = Object.freeze([
  { resource: 'sleep', path: '/v2/usercollection/sleep' },
  { resource: 'dailySleep', path: '/v2/usercollection/daily_sleep' },
  { resource: 'dailyReadiness', path: '/v2/usercollection/daily_readiness' },
  { resource: 'dailyActivity', path: '/v2/usercollection/daily_activity' },
  { resource: 'dailySpo2', path: '/v2/usercollection/daily_spo2' },
  { resource: 'dailyResilience', path: '/v2/usercollection/daily_resilience' },
  { resource: 'dailyStress', path: '/v2/usercollection/daily_stress' }
]);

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

/** Finestre consecutive (estremi inclusi) entro il massimo di giorni Oura. */
export function ouraWindows(oldest, newest, maxDays = OURA_WINDOW_DAYS) {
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
export function ouraBackfillStart(today, days = OURA_BACKFILL_DAYS) {
  if (!isIsoDate(today)) return today;
  const span = Math.max(1, Math.min(730, Number(days) || OURA_BACKFILL_DAYS));
  return addDaysIso(today, -span);
}

/** Messaggio italiano breve per UI e stato connessione; il dettaglio grezzo non esce. */
export function ouraErrorMessage(err, options = {}) {
  if (err?.code === 'oura_token') return 'Token personale Oura non valido: incollalo senza spazi né a capo.';
  const phase = options?.phase === 'auth' ? 'auth' : 'resource';
  const status = Number(err?.upstreamStatus ?? err?.status);
  const raw = String(err?.message || err || '');
  if (status === 401) return 'Token personale Oura non valido o scaduto: creane uno nuovo in Oura → Token di accesso personali e ricollega.';
  if (status === 403) {
    if (phase === 'auth') return 'Token personale Oura non valido o scaduto, oppure abbonamento Oura scaduto: creane uno nuovo in Oura e ricollega.';
    return 'Dati Oura non disponibili per questa voce (anello o abbonamento).';
  }
  if (status === 404) return 'Dati Oura non disponibili per questa richiesta.';
  if (status === 429) return 'Oura sta limitando le richieste: riprova tra qualche minuto.';
  if (status === 400 || status === 422) return 'Richiesta Oura non valida: riprova più tardi.';
  if (status >= 500 && status <= 599) return 'Oura non è raggiungibile in questo momento: riprova più tardi.';
  if (/timeout|aborted|abort|fetch failed|network|socket|econn/i.test(raw)) return 'Oura non raggiungibile: controlla la rete e riprova.';
  return 'Errore Oura: riprova più tardi.';
}

function sleepQualityFrom(score) {
  if (score === null) return null;
  return score >= 85 ? 1 : score >= 70 ? 2 : score >= 55 ? 3 : 4;
}

function sleepSecondsOf(item) {
  const total = num(item?.total_sleep_duration);
  if (total !== null && total > 0) return total;
  const phases = [item?.deep_sleep_duration, item?.light_sleep_duration, item?.rem_sleep_duration]
    .map((value) => num(value))
    .filter((value) => value !== null && value > 0);
  if (phases.length) return phases.reduce((sum, value) => sum + value, 0);
  return null;
}

function sleepFields(item) {
  const row = {};
  const seconds = sleepSecondsOf(item);
  if (seconds !== null) {
    const hours = round(seconds / 3600, 2);
    if (hours > 0 && hours <= 24) row.sleepHours = round(hours, 1);
  }
  const hrv = bounded(item?.average_hrv, 5, 400);
  if (hrv !== null) row.hrv = round(hrv, 1);
  const restingHr = bounded(item?.lowest_heart_rate, 25, 150);
  if (restingHr !== null) row.restingHr = Math.round(restingHr);
  const respiration = bounded(item?.average_breath, 4, 60);
  if (respiration !== null) row.respiration = round(respiration, 1);
  return row;
}

function dailySleepFields(item) {
  const row = {};
  const score = bounded(item?.score, 0, 100);
  if (score !== null) {
    row.sleepScore = Math.round(score);
    row.sleepQuality = sleepQualityFrom(Math.round(score));
  }
  return row;
}

function readinessFields(item) {
  const row = {};
  const score = bounded(item?.score, 0, 100);
  if (score !== null) row.readiness = Math.round(score);
  return row;
}

function activityFields(item) {
  const row = {};
  const steps = bounded(item?.steps, 0, 200000);
  if (steps !== null) row.steps = Math.round(steps);
  return row;
}

function spo2Fields(item) {
  const row = {};
  const nested = item?.spo2_percentage && typeof item.spo2_percentage === 'object' ? item.spo2_percentage.average : item?.spo2_percentage;
  const spo2 = bounded(nested, 50, 100);
  if (spo2 !== null) row.spo2 = round(spo2, 1);
  return row;
}

function resilienceFields(item) {
  const row = {};
  const level = String(item?.level || '').toLowerCase();
  const label = OURA_RESILIENCE_LABELS[level];
  if (label) row.resilience = label;
  return row;
}

function stressFields(item) {
  const row = {};
  const summary = String(item?.day_summary || '').toLowerCase();
  const label = OURA_STRESS_LABELS[summary];
  if (label) row.stressSummary = label;
  return row;
}

function extractList(payload) {
  if (Array.isArray(payload)) {
    return payload.filter((item) => item && typeof item === 'object' && !Array.isArray(item));
  }
  if (payload && typeof payload === 'object' && Array.isArray(payload.data)) {
    return payload.data.filter((item) => item && typeof item === 'object' && !Array.isArray(item));
  }
  return [];
}

/** Un solo sonno per giorno: il sonno notturno, altrimenti il più lungo; mai i record cancellati. */
function pickMainSleepByDate(list) {
  const byDate = new Map();
  for (const item of list) {
    if (!isIsoDate(item?.day)) continue;
    const type = String(item.type || '').toLowerCase();
    if (type === 'deleted') continue;
    const candidate = {
      item,
      longSleep: type === 'long_sleep' ? 1 : 0,
      seconds: sleepSecondsOf(item) ?? 0
    };
    const current = byDate.get(item.day);
    if (!current
      || candidate.longSleep > current.longSleep
      || (candidate.longSleep === current.longSleep && candidate.seconds > current.seconds)) {
      byDate.set(item.day, candidate);
    }
  }
  const out = new Map();
  for (const [day, entry] of byDate) out.set(day, entry.item);
  return out;
}

/**
 * Righe di benessere Oura fuse per data (una riga per giorno, fonte «oura»):
 * ogni campo arriva solo dalle risposte che lo contengono, senza stime e
 * senza inventare valori. L'input non viene modificato.
 */
export function ouraWellnessRows(input = {}) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const byDate = new Map();
  const put = (date, fields) => {
    if (!isIsoDate(date) || !fields || typeof fields !== 'object') return;
    const current = byDate.get(date) || { date, source: 'oura' };
    for (const [key, value] of Object.entries(fields)) {
      if (key === 'date' || value === null || value === undefined) continue;
      if (current[key] === undefined || current[key] === null) current[key] = value;
    }
    const hasValue = Object.keys(current).some((key) => !['date', 'source'].includes(key) && current[key] !== null && current[key] !== undefined);
    if (hasValue) byDate.set(date, current);
  };
  for (const [day, item] of pickMainSleepByDate(extractList(source.sleep))) put(day, sleepFields(item));
  for (const item of extractList(source.dailySleep)) put(item.day, dailySleepFields(item));
  for (const item of extractList(source.dailyReadiness)) put(item.day, readinessFields(item));
  for (const item of extractList(source.dailyActivity)) put(item.day, activityFields(item));
  for (const item of extractList(source.dailySpo2)) put(item.day, spo2Fields(item));
  for (const item of extractList(source.dailyResilience)) put(item.day, resilienceFields(item));
  for (const item of extractList(source.dailyStress)) put(item.day, stressFields(item));
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

async function ouraRequest(token, path, params, fetchImpl, timeoutMs = 25000) {
  const url = new URL(`${OURA_API_BASE}${path}`);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === '') continue;
      url.searchParams.set(key, String(value));
    }
  }
  const request = async () => {
    const res = await fetchImpl(url.toString(), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': `HealthAthleteAIHub/${APP_VERSION}`,
        Accept: 'application/json'
      },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs)
    });
    const text = await readResponseText(res, { label: 'di Oura' });
    if (!res.ok) {
      const err = new Error(`Oura HTTP ${res.status}`);
      err.status = res.status;
      err.upstreamStatus = res.status;
      throw err;
    }
    if (!text) return null;
    try { return JSON.parse(text); } catch { return null; }
  };
  return withRetry(request);
}

async function validateOuraToken(token, fetchImpl) {
  const payload = await ouraRequest(token, '/v2/usercollection/personal_info', null, fetchImpl, 15000);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    const err = new Error('Risposta Oura non valida.');
    err.status = 502;
    throw err;
  }
  return true;
}

async function ouraGetList(token, path, window, fetchImpl) {
  const items = [];
  const seen = new Set();
  let nextToken = null;
  for (let page = 0; page < OURA_MAX_PAGES; page += 1) {
    const payload = await ouraRequest(token, path, {
      start_date: window.oldest,
      end_date: window.newest,
      next_token: nextToken || undefined
    }, fetchImpl);
    if (payload === null) break;
    let list;
    if (Array.isArray(payload)) list = payload;
    else if (payload && typeof payload === 'object' && Array.isArray(payload.data)) list = payload.data;
    else {
      const err = new Error('Risposta Oura non valida.');
      err.status = 502;
      throw err;
    }
    items.push(...list.filter((item) => item && typeof item === 'object' && !Array.isArray(item)));
    const next = typeof payload?.next_token === 'string' && payload.next_token.trim() ? payload.next_token.trim() : null;
    if (!next || seen.has(next)) break;
    seen.add(next);
    nextToken = next;
  }
  return items;
}

/**
 * Sync Oura API v2: sonno, readiness e dati giornalieri nella finestra
 * [oldest, newest]. Incrementale e idempotente lato merge (wellness per data).
 * Se una risorsa fallisce le altre restano importate e l'errore è riportato
 * per risorsa; fallisce tutto solo se nessuna risorsa risponde o il token
 * viene rifiutato nella verifica iniziale.
 */
export async function syncOura(token, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw new Error('Lettura di rete non disponibile.');
  const cleanToken = String(token ?? '').trim();
  if (!cleanToken || /\s/.test(cleanToken) || cleanToken.length > 4096) {
    const err = new Error('Token personale Oura non valido: incollalo senza spazi né a capo.');
    err.status = 400;
    err.code = 'oura_token';
    throw err;
  }
  const today = isoDate();
  const days = Math.max(7, Math.min(730, Number(options.days) || 30));
  const oldest = isIsoDate(options.oldest) ? options.oldest : addDaysIso(today, -days);
  const newest = isIsoDate(options.newest) ? options.newest : today;
  try {
    await validateOuraToken(cleanToken, fetchImpl);
  } catch (err) {
    const mapped = new Error(ouraErrorMessage(err, { phase: 'auth' }));
    mapped.status = err?.status && Number(err.status) < 500 ? err.status : 502;
    mapped.upstreamStatus = err?.upstreamStatus ?? err?.status;
    mapped.detail = String(err?.message || err);
    throw mapped;
  }
  const windows = ouraWindows(oldest, newest, OURA_WINDOW_DAYS);
  const settled = await Promise.allSettled(OURA_RESOURCES.map(async ({ path }) => {
    const items = [];
    for (const window of windows) {
      items.push(...await ouraGetList(cleanToken, path, window, fetchImpl));
    }
    return items;
  }));
  const resources = [];
  const errors = [];
  const values = {};
  OURA_RESOURCES.forEach((task, index) => {
    const outcome = settled[index];
    if (outcome.status === 'fulfilled') {
      values[task.resource] = Array.isArray(outcome.value) ? outcome.value : [];
      resources.push({ resource: task.resource, ok: true, imported: values[task.resource].length, skipped: 0, error: null });
    } else {
      values[task.resource] = [];
      const message = ouraErrorMessage(outcome.reason);
      resources.push({ resource: task.resource, ok: false, imported: 0, skipped: 0, error: message });
      errors.push(`${task.resource}: ${message}`);
    }
  });
  if (!resources.some((entry) => entry.ok)) {
    const err = new Error(errors[0] ? errors.join('; ') : 'Sync Oura non riuscita.');
    err.status = 502;
    throw err;
  }
  const wellness = ouraWellnessRows(values);
  return {
    source: 'oura',
    fetchedAt: new Date().toISOString(),
    range: { wellness: { oldest, newest } },
    wellness,
    activities: [],
    events: [],
    resources,
    errors
  };
}
