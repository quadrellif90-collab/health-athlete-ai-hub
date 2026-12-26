/**
 * Client minimo per server MCP remoti (Streamable HTTP, JSON-RPC 2.0) e normalizzazione
 * dei giorni di benessere restituiti dagli strumenti: sonno, HRV, FC a riposo, readiness.
 * Tutto passa dal server: il token del server MCP resta cifrato e non arriva al browser.
 */

import { readResponseText } from './provider-http.mjs';
import { isoDayInTimezone, DEFAULT_TIMEZONE } from './timezone.mjs';
import { logEvent } from './observability.mjs';
import { APP_VERSION } from './version.mjs';
import { withRetry } from './sync-policy.mjs';

const PROTOCOL_VERSION = '2025-03-26';
const CLIENT_INFO = { name: 'health-athlete-ai-hub', version: APP_VERSION };
const DEFAULT_DAYS = 14;
const MAX_ROWS = 120;

const num = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const round1 = (v) => { const n = num(v); return n === null ? null : Math.round(n * 10) / 10; };
const round2 = (v) => { const n = num(v); return n === null ? null : Math.round(n * 100) / 100; };

function fail(status, message, detail, upstreamStatus) {
  const err = new Error(message);
  err.status = status;
  if (upstreamStatus) err.upstreamStatus = upstreamStatus;
  if (detail) err.detail = String(detail).slice(0, 500);
  return err;
}

/**
 * Messaggio errore provider per UI/stato connessione: italiano, breve, senza
 * dettagli tecnici grezzi (validation error, URL pydantic, stack). Il dettaglio
 * originale viaggia in err.detail e finisce solo nei log server sanitizzati.
 */
export function cleanProviderError(message, toolName) {
  const raw = String(message || '').trim();
  const tool = String(toolName || '').trim();
  const subject = tool ? `Lo strumento ${tool}` : 'Il server MCP';
  if (/validation error|field required|type=missing|input_value/i.test(raw)) {
    const field = raw.match(/arguments\s+(\w+)\s+field required/i)?.[1] || raw.match(/(\w+)\s+field required/i)?.[1];
    return `${subject} ha rifiutato la richiesta: manca un dato obbligatorio${field ? ` (${field})` : ''}. Riprova o scegli un altro strumento da Integrazioni.`;
  }
  if (/https?:\/\/|traceback|exception|pydantic|input_type|error executing tool/i.test(raw)) {
    return `${subject} ha risposto con un errore tecnico. Riprova più tardi; se persiste, ricollega la sorgente da Integrazioni.`;
  }
  // Messaggi già italiani e brevi restano come sono.
  if (raw && raw.length <= 220 && /[àèéìòù]|\b(il|lo|la|di|non|per|strumento|server|errore|riprova|limite|raggiunto|scaduto|giornaliero|autorizzazione|accesso|negato|mancante|richiesto)\b/i.test(raw)) return raw;
  return raw ? `${subject} ha risposto con un errore. Riprova più tardi.` : `${subject} ha risposto con un errore. Riprova più tardi.`;
}

/** Accetta solo endpoint MCP pubblici in https: niente http, IP, localhost o reti interne. */
export function normalizeMcpUrl(raw) {
  const text = String(raw || '').trim();
  if (!text) throw fail(400, 'Inserisci l’URL del server MCP.');
  let url = null;
  try { url = new URL(text); } catch { throw fail(400, 'URL del server MCP non valido.'); }
  if (url.protocol !== 'https:') throw fail(400, 'Il server MCP deve usare https.');
  if (url.username || url.password) throw fail(400, 'Non inserire credenziali nell’URL: usa il campo token.');
  const host = url.hostname.toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw fail(400, 'Il server MCP deve essere raggiungibile su Internet, non su una rete locale.');
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || host.startsWith('[')) {
    throw fail(400, 'Usa il nome host del server MCP, non un indirizzo IP.');
  }
  url.hash = '';
  return url.toString();
}

/** Identificativo della connessione: `mcp:<slug del nome>`. */
export function mcpProviderId(name) {
  const slug = String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  return `mcp:${slug || 'server'}`;
}

export function isMcpProvider(provider) {
  return String(provider || '').startsWith('mcp:');
}

/** Etichetta leggibile per cronologia e stato connessioni. */
export function providerLabel(provider, name) {
  const p = String(provider || '');
  if (p === 'intervals') return 'Intervals.icu';
  if (p === 'garmin') return 'Garmin Connect';
  if (p === 'oura') return 'Oura';
  if (isMcpProvider(p)) return String(name || '').trim() || `Server MCP ${p.slice(4)}`;
  return p || 'Sorgente';
}

/**
 * I metadati di un server MCP (URL, strumento scelto, numero di strumenti) vivono nella
 * colonna `scopes` della connessione, senza aggiungere colonne allo schema.
 */
export function encodeMcpMeta(meta = {}) {
  const out = ['mcp'];
  if (meta.url) out.push(`url=${meta.url}`);
  if (meta.tool) out.push(`tool=${meta.tool}`);
  if (Number.isFinite(Number(meta.tools)) && Number(meta.tools) > 0) out.push(`tools=${Math.round(Number(meta.tools))}`);
  if (meta.oauth) out.push('oauth=1');
  return out;
}

export function decodeMcpMeta(scopes) {
  const out = { url: null, tool: null, tools: null, oauth: false };
  (Array.isArray(scopes) ? scopes : []).forEach((entry) => {
    const text = String(entry || '');
    const at = text.indexOf('=');
    if (at < 0) return;
    const key = text.slice(0, at).trim().toLowerCase();
    const value = text.slice(at + 1).trim();
    if (key === 'oauth') { out.oauth = value === '1' || value === 'true'; return; }
    if (!value) return;
    if (key === 'url') out.url = value;
    else if (key === 'tool') out.tool = value;
    else if (key === 'tools') out.tools = Number(value) || null;
  });
  return out;
}

/** Scopes con lo strumento scelto: conserva URL, conteggio strumenti e OAuth. */
export function mcpScopesWithTool(scopes, tool, tools) {
  const meta = decodeMcpMeta(scopes);
  const count = Number.isFinite(Number(tools)) && Number(tools) > 0 ? Number(tools) : meta.tools;
  return encodeMcpMeta({ url: meta.url, tool, tools: count, oauth: meta.oauth === true });
}

function jsonRpcMessage(text) {
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' ? data : null;
  } catch { /* prova con NaN/Infinity di Python */ }
  // garmin_mcp (Python) può scrivere NaN/Infinity: JSON non valido per JS.
  try {
    const data = JSON.parse(String(text).replace(/([:\s,])(?:NaN|-?Infinity)(?=\s*[,\]}])/g, '$1null'));
    return data && typeof data === 'object' ? data : null;
  } catch { return null; }
}

/** Legge una risposta JSON-RPC sia in JSON sia in text/event-stream. */
function parseMessage(text, contentType) {
  const body = String(text || '').trim();
  if (!body) return null;
  const isSse = String(contentType || '').includes('text/event-stream') || body.startsWith('data:') || body.includes('\ndata:');
  if (!isSse) return jsonRpcMessage(body);
  let last = null;
  let buffer = [];
  const flush = () => {
    if (!buffer.length) return;
    const message = jsonRpcMessage(buffer.join('\n'));
    if (message && (message.result !== undefined || message.error)) last = message;
    buffer = [];
  };
  body.split(/\r?\n/).forEach((line) => {
    if (!line.trim()) { flush(); return; }
    if (line.startsWith('data:')) buffer.push(line.slice(5).trimStart());
  });
  flush();
  return last;
}

async function rpcOnce(url, token, payload, options = {}) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  // Solo Authorization Bearer (standard MCP): niente X-API-Key, che un redirect
  // inoltrerebbe al target anche cross-origin.
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.sessionId) headers['Mcp-Session-Id'] = options.sessionId;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') throw fail(500, 'Fetch non disponibile per chiamare il server MCP.');
  let res = null;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(Number(options.timeout) || 20000)
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw fail(504, 'Il server MCP non ha risposto in tempo: riprova.', String(err?.message || err), 504);
    }
    throw fail(502, 'Server MCP non raggiungibile: controlla l’URL e la connessione e riprova.', String(err?.message || err), 502);
  }
  const sessionId = (res.headers && typeof res.headers.get === 'function' ? res.headers.get('mcp-session-id') : '') || '';
  const text = await readResponseText(res, { label: 'del server MCP' });
  if (!res.ok) {
    const parsed = jsonRpcMessage(text);
    const detail = parsed?.error?.message || String(text || '').slice(0, 200) || res.statusText || 'errore';
    if (res.status === 401 || res.status === 403) {
      const message = token
        ? `Il server MCP ha rifiutato il token (${res.status}): controllalo oppure usa «Accedi con OAuth».`
        : `Il server MCP richiede l’accesso (${res.status}): inserisci il token oppure usa «Accedi con OAuth».`;
      throw fail(401, message, `Server MCP ${res.status}: ${detail}`, res.status);
    }
    throw fail(502, cleanProviderError(detail), `Server MCP ${res.status}: ${detail}`, res.status);
  }
  const message = parseMessage(text, res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-type') : '');
  if (message?.error) throw fail(502, cleanProviderError(message.error.message), `Server MCP: ${message.error.message || 'errore JSON-RPC'}`, 400);
  return { result: message?.result ?? null, sessionId };
}

/** RPC con retry limitato solo su errori transitori (429/5xx/timeout/rete). */
async function rpc(url, token, payload, options = {}) {
  return withRetry(() => rpcOnce(url, token, payload, options), { sleep: options.retrySleep, random: options.retryRandom });
}

async function openSession(url, token, options) {
  const init = await rpc(url, token, {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO }
  }, options);
  if (init.sessionId) {
    await rpc(url, token, { jsonrpc: '2.0', method: 'notifications/initialized' }, { ...options, sessionId: init.sessionId }).catch(() => {});
  }
  return init.sessionId;
}

/** Strumenti esposti dal server MCP. */
export async function mcpTools(url, token, options = {}) {
  const target = normalizeMcpUrl(url);
  const sessionId = await openSession(target, token, options);
  const list = await rpc(target, token, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, { ...options, sessionId });
  const tools = Array.isArray(list.result?.tools) ? list.result.tools : [];
  return tools
    .map((tool) => ({
      name: String(tool?.name || '').trim(),
      description: String(tool?.description || '').slice(0, 240),
      inputSchema: tool?.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : null
    }))
    .filter((tool) => tool.name);
}

/** Chiama uno strumento e restituisce il suo risultato MCP grezzo. */
export async function mcpCallTool(url, token, name, args = {}, options = {}) {
  const target = normalizeMcpUrl(url);
  const toolName = String(name || '').trim();
  if (!toolName) throw fail(400, 'Scegli lo strumento MCP da chiamare.');
  const sessionId = await openSession(target, token, options);
  const out = await rpc(target, token, {
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: toolName, arguments: args && typeof args === 'object' ? args : {} }
  }, { ...options, sessionId });
  if (out.result?.isError) {
    const detail = Array.isArray(out.result.content) ? out.result.content.map((c) => c?.text).filter(Boolean).join(' ').slice(0, 200) : '';
    throw fail(502, cleanProviderError(detail, toolName), detail || `isError senza dettaglio da ${toolName}`, 400);
  }
  // Strumenti garmin_mcp: alcuni errori arrivano come testo normale
  // ("Error retrieving ...", "No ... data found", "Date range too large").
  const texts = Array.isArray(out.result?.content) ? out.result.content.filter((c) => c && c.type === 'text' && typeof c.text === 'string') : [];
  if (texts.length === 1 && !out.result?.structuredContent) {
    const text = texts[0].text.trim();
    if (text && parseTextPayload(text) === null && /^(Error\b|No .*found|Invalid date|Date range too large|end_date must)/i.test(text)) {
      throw fail(502, cleanProviderError(text, toolName), text.slice(0, 200), 400);
    }
  }
  return out.result;
}

const SINGLE_DATE_KEYS = ['date', 'day', 'calendar_date', 'calendardate', 'local_date', 'localdate'];

/** Chiave data singola dichiarata dallo schema (es. get_stats Garmin richiede `date`), o null. */
function singleDateKey(tool) {
  const props = tool?.inputSchema?.properties;
  if (!props || typeof props !== 'object') return null;
  return Object.keys(props).find((key) => SINGLE_DATE_KEYS.includes(key.toLowerCase())) || null;
}

/**
 * Argomenti da passare allo strumento: solo quelli che il suo schema dichiara,
 * inclusi i campi `required` (una `date` obbligatoria non va mai omessa).
 * options: { timezone, date } — date singola esplicita o oggi nel fuso atleta.
 */
export function argsForTool(tool, days, options = {}) {
  const window = Math.max(1, Math.min(90, Number(days) || DEFAULT_DAYS));
  const schema = tool?.inputSchema && typeof tool.inputSchema === 'object' ? tool.inputSchema : null;
  const props = schema?.properties && typeof schema.properties === 'object' ? schema.properties : {};
  const required = new Set((Array.isArray(schema?.required) ? schema.required : []).map((k) => String(k).toLowerCase()));
  const findKey = (names) => Object.keys(props).find((key) => names.includes(key.toLowerCase())) || null;
  const timezone = options.timezone || DEFAULT_TIMEZONE;
  const today = isoDayInTimezone(0, timezone);
  const args = {};
  const daysKey = findKey(['days', 'window', 'last']);
  const limitKey = daysKey ? null : findKey(['limit', 'count', 'size']);
  if (daysKey) args[daysKey] = window;
  else if (limitKey) args[limitKey] = window;
  const startKey = findKey(['startdate', 'start_date', 'start', 'from', 'oldest']);
  const endKey = findKey(['enddate', 'end_date', 'end', 'to', 'newest']);
  if (startKey && endKey) {
    args[startKey] = isoDayInTimezone(-window, timezone);
    args[endKey] = today;
  }
  const dateKey = singleDateKey(tool);
  if (dateKey && (required.has(dateKey.toLowerCase()) || (!daysKey && !limitKey && !startKey))) {
    args[dateKey] = options.date || today;
  }
  return args;
}

const WELLNESS_KEYS = ['sleepHours', 'sleepQuality', 'sleepScore', 'hrv', 'restingHr', 'weightKg', 'steps', 'stress', 'mood', 'fatigue', 'soreness', 'readiness', 'ctl', 'atl'];

const DATE_KEYS = ['date', 'day', 'startdate', 'start_date', 'localdate', 'local_date', 'calendardate', 'calendar_date', 'statsdate', 'stats_date', 'summarydate', 'summary_date', 'cdate', 'timestamp', 'datetime', 'start', 'sleepdate', 'sleep_date', 'measurementdate', 'measurement_date', 'recordeddate', 'recorded_date', 'daydate', 'summary_day'];

const FIELD_ALIASES = {
  sleepHours: ['sleephours', 'sleep_hours', 'sleep_hours_total', 'sleep', 'sleepduration', 'sleep_duration', 'sleepdurationseconds', 'sleepdurationinseconds', 'sleeptimeseconds', 'sleep_time_seconds', 'totalsleeptimeseconds', 'total_sleep_time_seconds', 'totalsleeptime', 'total_sleep', 'totalsleep', 'hours_slept', 'hoursslept', 'time_asleep', 'timeasleep', 'asleep', 'asleep_duration', 'asleepseconds', 'sleep_seconds', 'sleep_secs', 'sleep_minutes', 'sleepmins', 'totalsleepminutes', 'total_sleep_minutes', 'sleepdurationminutes', 'sleep_duration_minutes', 'durationminutes', 'duration_minutes', 'totalsleepduration', 'asleepminutes', 'minutesasleep', 'minutes_asleep'],
  sleepQuality: ['sleepquality', 'sleep_quality'],
  sleepScore: ['sleepscore', 'sleep_score', 'sleep_score_value', 'overallscore', 'sleepscorevalue', 'score'],
  hrv: ['hrv', 'hrvrmssd', 'hrv_rmssd', 'hrvrmssdms', 'rmssd', 'hrvavg', 'hrvaverage', 'hrv_ms', 'lastnightavg', 'lastnightaverage', 'hrvlastnightavg', 'overnightavg', 'hrvvalue', 'weeklyaverage', 'weekly_average', 'averagehrv', 'avghrv', 'hrvaveragevalue', 'baseline', 'balancedlow', 'lastnight', 'overnight', 'rmssdvalue', 'hrvtrend', 'trendvalue', 'last_night_avg_hrv_ms', 'weekly_avg_hrv_ms', 'last_night_5min_high_hrv_ms', 'avg_overnight_hrv'],
  restingHr: ['restinghr', 'resting_hr', 'restingheartrate', 'resting_heart_rate', 'restingheartrateinbpm', 'resting_heart_rate_bpm', 'restingheartratevalue', 'restingvalue', 'minrestingheartrate', 'rhr', 'resthr', 'averagerestingheartrate', 'average_resting_heart_rate', 'last_7_days_avg_resting_hr', 'lastsevendaysavgrestingheartrate'],
  weightKg: ['weightkg', 'weight_kg', 'weight', 'bodyweight', 'body_weight', 'weight_g', 'weightgrams', 'bodymass', 'body_mass', 'masskg', 'mass_kg', 'bodymasskg', 'body_mass_kg', 'weightvalue', 'latestweight', 'currentweight'],
  steps: ['steps', 'stepcount', 'step_count', 'totalsteps', 'total_steps', 'dailysteps', 'daily_steps', 'totalstepcount'],
  stress: ['stress', 'stresslevel', 'stress_level', 'averagestresslevel', 'average_stress_level', 'avgstresslevel', 'overallstresslevel', 'stressscore', 'stress_score'],
  mood: ['mood', 'moodscore', 'mood_score'],
  fatigue: ['fatigue'],
  soreness: ['soreness'],
  readiness: ['readiness', 'readinessscore', 'readiness_score', 'trainingreadiness', 'training_readiness', 'trainingreadinessscore', 'recoveryscore', 'recovery_score', 'recovery', 'readinesslevel', 'bodybatterymostrecentvalue', 'bodybatteryhighestvalue', 'bodybattery', 'body_battery', 'bodybatteryvalue', 'body_battery_value', 'currentbodybattery', 'bodybatterycurrentvalue', 'bodybatteryendvalue', 'endvalue', 'chargedvalue', 'bodybatterycharged', 'mostrecentvalue', 'currentvalue', 'level', 'value'],
  ctl: ['ctl', 'fitness'],
  atl: ['atl', 'fatigue_load']
};

const RANGES = {
  sleepQuality: [1, 4], sleepScore: [0, 100], hrv: [5, 400], restingHr: [25, 150], steps: [0, 200000],
  stress: [0, 100], mood: [0, 10], fatigue: [0, 10], soreness: [0, 10],
  readiness: [0, 100], ctl: [0, 300], atl: [0, 300]
};

function lowerMap(obj, depth = 0, out = new Map()) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  Object.entries(obj).forEach(([key, value]) => {
    const lower = String(key).toLowerCase();
    if (!out.has(lower)) out.set(lower, value);
  });
  // Sotto-oggetti comuni (dailySleepDTO, hrvSummary, summaryDTO, stats, result):
  // le loro chiavi riempiono solo i vuoti, il livello superiore ha priorità.
  if (depth < 2) {
    Object.values(obj).forEach((value) => {
      if (value && typeof value === 'object' && !Array.isArray(value)) lowerMap(value, depth + 1, out);
    });
  }
  return out;
}

/** Sole chiavi (mai valori) di un elemento provider, per diagnostica sanitizzata. */
function shapeKeysOf(raw, prefix = '', depth = 0, out = []) {
  if (!raw || typeof raw !== 'object' || out.length >= 80) return out;
  if (Array.isArray(raw)) {
    if (raw.length) shapeKeysOf(raw[0], `${prefix}[]`, depth + 1, out);
    return out;
  }
  Object.entries(raw).forEach(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    out.push(path);
    if (value && typeof value === 'object' && depth < 2) shapeKeysOf(value, path, depth + 1, out);
  });
  return out.slice(0, 80);
}

function findField(map, keys) {
  for (const key of keys) {
    if (!map.has(key)) continue;
    const value = map.get(key);
    if (value === null || value === undefined || value === '') continue;
    return { key, value };
  }
  return null;
}

function numericValue(found, innerKeys) {
  if (!found) return undefined;
  const value = found.value;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return findField(lowerMap(value), innerKeys || ['value', 'avg', 'average', 'score', 'total'])?.value;
  }
  return value;
}

/** Numero entro un intervallo plausibile: fuori scala il valore resta mancante, non stimato. */
function bounded(field, value) {
  const n = num(value);
  if (n === null) return null;
  const [min, max] = RANGES[field] || [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY];
  const rounded = field === 'steps' || field === 'sleepQuality' || field === 'sleepScore' || field === 'stress' ? Math.round(n) : round1(n);
  if (rounded < min || rounded > max) return null;
  return rounded;
}

function boundedSleep(hours) {
  const n = num(hours);
  if (n === null || n <= 0 || n > 24) return null;
  return round1(n);
}

function sleepHoursFrom(found) {
  if (!found) return null;
  const value = found.value;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const inner = lowerMap(value);
    const hours = findField(inner, ['hours', 'h']);
    if (hours) return boundedSleep(num(hours.value));
    const minutes = findField(inner, ['minutes', 'min', 'mins']);
    if (minutes) return boundedSleep(num(minutes.value) === null ? null : num(minutes.value) / 60);
    const seconds = findField(inner, ['seconds', 'sec', 'secs', 'durationseconds', 'sleeptimeseconds', 'totalsleeptimeseconds', 'durationinseconds']);
    if (seconds) return boundedSleep(num(seconds.value) === null ? null : num(seconds.value) / 3600);
    return null;
  }
  const n = num(value);
  if (n === null || n <= 0) return null;
  const key = found.key;
  if (/seconds?$|_secs?$|secs$/.test(key)) return boundedSleep(n / 3600);
  if (/minutes?$|_mins?$|mins$/.test(key)) return boundedSleep(n / 60);
  if (/hours?$|_hrs?$|hrs$|_h$/.test(key)) return boundedSleep(n);
  // Senza unità nel nome accettiamo solo valori già in ore: niente conversioni inventate.
  return n <= 24 ? boundedSleep(n) : null;
}

function weightFrom(found) {
  if (!found) return null;
  const n = num(numericValue(found, ['value', 'kg', 'kilograms', 'weight']));
  if (n === null || n <= 0) return null;
  const kg = /gram|_g$|^g$/.test(found.key) || n > 300 ? n / 1000 : n; // Garmin dateWeightList: grammi
  if (kg < 20 || kg > 300) return null;
  return round2(kg);
}

function isoDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' || /^\d{10,13}$/.test(String(value).trim())) {
    const raw = Number(value);
    const ms = String(Math.trunc(Math.abs(raw))).length <= 10 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const slash = text.match(/^(\d{4})\/(\d{2})\/(\d{2})/);
  if (slash) return `${slash[1]}-${slash[2]}-${slash[3]}`;
  return null;
}

/** Una riga di benessere da un oggetto arbitrario del server MCP, o null se non è riconoscibile. */
export function wellnessRow(raw, source = 'mcp') {
  const map = lowerMap(raw);
  if (!map.size) return null;
  const date = isoDate(findField(map, DATE_KEYS)?.value);
  if (!date) return null;
  const row = {
    date,
    sleepHours: sleepHoursFrom(findField(map, FIELD_ALIASES.sleepHours)),
    sleepQuality: bounded('sleepQuality', numericValue(findField(map, FIELD_ALIASES.sleepQuality))),
    sleepScore: bounded('sleepScore', numericValue(findField(map, FIELD_ALIASES.sleepScore))),
    hrv: bounded('hrv', numericValue(findField(map, FIELD_ALIASES.hrv), ['rmssd', 'hrv', 'avg', 'average', 'value', 'ms'])),
    restingHr: bounded('restingHr', numericValue(findField(map, FIELD_ALIASES.restingHr))),
    weightKg: weightFrom(findField(map, FIELD_ALIASES.weightKg)),
    steps: bounded('steps', numericValue(findField(map, FIELD_ALIASES.steps))),
    stress: bounded('stress', numericValue(findField(map, FIELD_ALIASES.stress))),
    mood: bounded('mood', numericValue(findField(map, FIELD_ALIASES.mood))),
    fatigue: bounded('fatigue', numericValue(findField(map, FIELD_ALIASES.fatigue))),
    soreness: bounded('soreness', numericValue(findField(map, FIELD_ALIASES.soreness))),
    readiness: bounded('readiness', numericValue(findField(map, FIELD_ALIASES.readiness))),
    ctl: bounded('ctl', numericValue(findField(map, FIELD_ALIASES.ctl))),
    atl: bounded('atl', numericValue(findField(map, FIELD_ALIASES.atl))),
    source
  };
  if (row.readiness === null) {
    // get_body_battery reale: {date, charged, drained, events[]}. Readiness
    // derivata dichiarata dalla carica (charged 0-100), o ultimo valore events.
    const charged = num(numericValue(findField(map, ['charged'])));
    if (charged !== null) row.readiness = bounded('readiness', charged);
    if (row.readiness === null && Array.isArray(raw?.events) && raw.events.length) {
      const values = raw.events.map((e) => num(e?.value ?? e?.level ?? e?.bodyBattery ?? e?.body_battery)).filter((v) => v !== null);
      if (values.length) row.readiness = bounded('readiness', values[values.length - 1]);
    }
  }
  if (row.sleepHours === null) {
    // Fasi sonno (deep+rem+light) in minuti o secondi (garmin_mcp): somma reale.
    const phaseHours = (minutesNames, secondsNames) => {
      const seconds = num(numericValue(findField(map, secondsNames)));
      if (seconds !== null) return seconds / 3600;
      const minutes = num(numericValue(findField(map, minutesNames)));
      return minutes !== null ? minutes / 60 : null;
    };
    const deep = phaseHours(['deepsleepminutes', 'deep_sleep_minutes', 'deepsleep', 'deep'], ['deepsleepseconds', 'deep_sleep_seconds']);
    const rem = phaseHours(['remsleepminutes', 'rem_sleep_minutes', 'remsleep', 'rem'], ['remsleepseconds', 'rem_sleep_seconds']);
    const light = phaseHours(['lightsleepminutes', 'light_sleep_minutes', 'lightsleep', 'light'], ['lightsleepseconds', 'light_sleep_seconds']);
    if (deep !== null || rem !== null || light !== null) {
      row.sleepHours = boundedSleep((deep || 0) + (rem || 0) + (light || 0));
    }
  }
  if (!WELLNESS_KEYS.some((key) => row[key] !== null)) return null;
  return row;
}

function parseTextPayload(text) {
  const direct = jsonRpcMessage(text);
  if (direct !== null) return direct;
  // Testo con prefisso/suffisso attorno al JSON: prova il tratto {...} o [...] più esterno.
  const start = Math.min(...['{', '['].map((c) => { const i = text.indexOf(c); return i < 0 ? Infinity : i; }));
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (Number.isFinite(start) && end > start) return jsonRpcMessage(text.slice(start, end + 1));
  return null;
}

function toolPayload(result) {
  if (!result || typeof result !== 'object') return null;
  if (result.structuredContent && typeof result.structuredContent === 'object') {
    const structured = result.structuredContent;
    // FastMCP wrappa alcuni ritorni in { result: ... }.
    return structured.result && typeof structured.result === 'object' ? structured.result : structured;
  }
  const texts = Array.isArray(result.content) ? result.content.filter((item) => item && item.type === 'text' && typeof item.text === 'string') : [];
  for (const item of texts) {
    const parsed = parseTextPayload(item.text);
    if (parsed !== null) return parsed?.result && typeof parsed.result === 'object' && !Array.isArray(parsed) ? parsed.result : parsed;
  }
  if (texts.length) return parseWellnessText(texts.map((t) => t.text).join('\n'));
  return result;
}

/** Testo non-JSON (sleep/hrv/heart missingmcp): pattern prudenti, solo valori espliciti. */
export function parseWellnessText(text) {
  const raw = String(text || '');
  const rowsByDate = new Map();
  const dateMatches = [...raw.matchAll(/(\d{4}-\d{2}-\d{2})/g)];
  const segments = dateMatches.length
    ? dateMatches.map((m, i) => ({ date: m[1], text: raw.slice(m.index, dateMatches[i + 1]?.index ?? raw.length) }))
    : [{ date: null, text: raw }];
  for (const segment of segments) {
    const t = segment.text;
    const row = { date: segment.date };
    const sleepHm = t.match(/(?:sleep|sonno)[^\d]{0,40}(\d+)\s*(?:h|ore|hours?)\s*(\d{1,2})?\s*(?:m|min)?/i);
    const sleepMin = t.match(/(?:total\s*sleep|sleep\s*duration|durata\s*sonno)[^\d]{0,30}(\d{2,4})\s*(?:min|minutes|minuti)/i);
    if (sleepHm) row.totalSleepMinutes = Number(sleepHm[1]) * 60 + Number(sleepHm[2] || 0);
    else if (sleepMin) row.totalSleepMinutes = Number(sleepMin[1]);
    const score = t.match(/(?:sleep\s*score|punteggio\s*sonno)[^\d]{0,20}(\d{1,3})/i);
    if (score) row.sleepScore = Number(score[1]);
    const hrv = t.match(/hrv[^\d]{0,30}(\d+(?:[.,]\d+)?)\s*(?:ms)?/i);
    if (hrv) row.hrv = Number(hrv[1].replace(',', '.'));
    const rhr = t.match(/(?:resting\s*heart\s*rate|fc\s*a\s*riposo|frequenza\s*cardiaca\s*a\s*riposo)[^\d]{0,30}(\d{2,3})\s*(?:bpm)?/i);
    if (rhr) row.restingHeartRate = Number(rhr[1]);
    const weight = t.match(/(?:weight|peso)[^\d]{0,20}(\d+(?:[.,]\d+)?)\s*kg/i);
    if (weight) row.weightKg = Number(weight[1].replace(',', '.'));
    const battery = t.match(/body\s*battery[^\d]{0,30}(\d{1,3})/i);
    if (battery) row.bodyBatteryValue = Number(battery[1]);
    if (Object.keys(row).length > 1) rowsByDate.set(row.date || 'senza-data', row);
  }
  const rows = [...rowsByDate.values()];
  return rows.length ? rows : { __testoNonJson: true };
}

function rowsArray(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  const preferred = ['data', 'days', 'results', 'entries', 'items', 'records', 'rows', 'wellness', 'daily', 'metrics', 'values', 'result', 'summaries', 'summary', 'sleep', 'hrv', 'heartrates', 'heart_rates', 'bodybattery', 'body_battery', 'trend', 'history', 'measurements', 'samples', 'dateweightlist', 'date_weight_list', 'weightlist'];
  for (const key of preferred) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  const lowerKeys = Object.fromEntries(Object.keys(payload).map((k) => [k.toLowerCase(), k]));
  for (const key of preferred) {
    const real = lowerKeys[key];
    if (real && Array.isArray(payload[real])) return payload[real];
  }
  // get_body_composition: totalAverage {from, until, weight} senza lista giorni.
  if (payload.totalAverage && typeof payload.totalAverage === 'object') {
    return [{ date: payload.totalAverage.until || payload.totalAverage.from, weight: payload.totalAverage.weight, bmi: payload.totalAverage.bmi }];
  }
  // Mai l'array content del protocollo MCP: non è un elenco di giorni.
  const firstArray = Object.entries(payload).find(([key, value]) => key !== 'content' && Array.isArray(value) && value.some((v) => v && typeof v === 'object'))?.[1];
  if (firstArray) return firstArray;
  // Oggetto singolo (stats del giorno, con o senza data): datato dal fallback se serve.
  if (Object.keys(payload).length) return [payload];
  return [];
}

/** Righe di benessere da un risultato tools/call, con il conteggio delle righe scartate. */
export function wellnessRowsFromToolResult(result, source = 'mcp', fallbackDate = null) {
  const list = rowsArray(toolPayload(result));
  const byDate = new Map();
  let skipped = 0;
  const shapeKeys = new Set();
  list.slice(0, MAX_ROWS * 2).forEach((raw) => {
    // Strumenti a data singola (get_stats): la risposta può non ripetere la data chiesta.
    const withDate = fallbackDate && raw && typeof raw === 'object' && !Array.isArray(raw) && !DATE_KEYS.some((k) => Object.keys(raw).some((rk) => rk.toLowerCase() === k))
      ? { date: fallbackDate, ...raw } : raw;
    const row = wellnessRow(withDate, source);
    if (!row) { skipped += 1; shapeKeysOf(raw).forEach((k) => shapeKeys.add(k)); return; }
    const previous = byDate.get(row.date) || { date: row.date, source };
    WELLNESS_KEYS.forEach((key) => {
      if (row[key] !== null) previous[key] = row[key];
    });
    byDate.set(row.date, previous);
  });
  const rows = [...byDate.values()]
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .slice(-MAX_ROWS);
  return { rows, skipped, total: list.length, shapeKeys: [...shapeKeys].slice(0, 80) };
}

/**
 * Selezione strumenti di benessere da un server MCP.
 * Diagnosi reale (Garmin missingmcp, 2026-12-22): `get_stats` restituisce sole
 * chiavi attività `date,distance_meters,total_calories,active_calories` — è uno
 * strumento di statistiche attività, non di benessere. Il sync deve quindi
 * preferire strumenti dedicati (sonno/HRV/FC/readiness/riepilogo giornaliero),
 * chiamarne più di uno e fondere le righe per data; `get_stats` e simili
 * restano solo ripiego. Distanza/calorie giornaliere non hanno campi nel
 * modello wellness: vengono ignorate, dichiarato, non inventate altrove.
 */
const WELLNESS_TOOL_CATEGORIES = [
  { id: 'sleep', pattern: /sleep/ },
  { id: 'hrv', pattern: /hrv/ },
  { id: 'heart', pattern: /heart_?rate|resting_?hr|\brhr\b/ },
  { id: 'readiness', pattern: /training_?readiness|readiness|body_?battery|recovery/ },
  { id: 'wellness', pattern: /wellness|daily_?summary|health_?summary|daily_?health|health_?data|daily_?metrics/ },
  { id: 'weight', pattern: /weight|body_?composition/ }
];
const NON_WELLNESS_TOOL = /activit|workout|exercise|segment|gear|device|profile|calendar|event|route|course|challenge|badge|nutrition|food|strength|training_?load|_stats$|^get_stats$/;
const KNOWN_ARG_KEYS = new Set([
  ...SINGLE_DATE_KEYS,
  'days', 'window', 'last', 'limit', 'count', 'size',
  'startdate', 'start_date', 'start', 'from', 'oldest',
  'enddate', 'end_date', 'end', 'to', 'newest', 'timezone', 'tz'
]);
const MAX_WELLNESS_TOOLS = 6;
const MAX_TOOL_CALLS = 72;

function toolCategory(name) {
  const normalized = String(name || '').toLowerCase();
  if (NON_WELLNESS_TOOL.test(normalized) && !/sleep|hrv|readiness|recovery|wellness/.test(normalized)) return null;
  return WELLNESS_TOOL_CATEGORIES.find((category) => category.pattern.test(normalized))?.id || null;
}

/** Chiamabile con gli argomenti che sappiamo costruire: nessun required ignoto (es. activity_id). */
function isCallableTool(tool) {
  const required = Array.isArray(tool?.inputSchema?.required) ? tool.inputSchema.required : [];
  return required.every((key) => KNOWN_ARG_KEYS.has(String(key).toLowerCase()));
}

function toolScore(tool) {
  const name = String(tool?.name || '').toLowerCase();
  const props = Object.keys(tool?.inputSchema?.properties || {}).map((k) => k.toLowerCase());
  let score = 0;
  if (/^get_/.test(name)) score += 2;
  if (/summary|daily|history|range/.test(name)) score += 2;
  // Range/days in una chiamata batte la data singola ripetuta per giorno.
  if (props.some((k) => ['days', 'window', 'last', 'limit', 'startdate', 'start_date', 'start', 'from', 'oldest'].includes(k))) score += 3;
  if (/list|detail|raw/.test(name)) score -= 1;
  return score - name.length / 100;
}

/**
 * Strumenti di benessere da chiamare (uno per categoria, max 6) e ripiego.
 * Lo strumento salvato/preferito: se è di benessere viene incluso per primo,
 * altrimenti (es. get_stats) è solo il ripiego.
 */
export function selectWellnessTools(tools, preferredTool) {
  const list = (Array.isArray(tools) ? tools : []).filter((tool) => tool?.name && isCallableTool(tool));
  const preferred = list.find((tool) => tool.name === String(preferredTool || '').trim()) || null;
  const byCategory = new Map();
  list.forEach((tool) => {
    const category = toolCategory(tool.name);
    if (!category) return;
    const current = byCategory.get(category);
    if (!current || toolScore(tool) > toolScore(current)) byCategory.set(category, tool);
  });
  let wellness = WELLNESS_TOOL_CATEGORIES.map((category) => byCategory.get(category.id)).filter(Boolean);
  if (preferred && toolCategory(preferred.name)) {
    wellness = [preferred, ...wellness.filter((tool) => tool.name !== preferred.name)];
  }
  wellness = wellness.slice(0, MAX_WELLNESS_TOOLS);
  const fallback = preferred && !wellness.some((tool) => tool.name === preferred.name)
    ? preferred
    : list.find((tool) => /_stats$|^get_stats$|daily|summary|health/.test(tool.name.toLowerCase()) && !wellness.some((w) => w.name === tool.name)) || null;
  return { wellness, fallback, preferred };
}

/** Strumento predefinito per il sync: primo di benessere dedicato, poi ripiego, poi il primo. */
export function defaultToolFor(tools) {
  const { wellness, fallback } = selectWellnessTools(tools);
  return wellness[0]?.name || fallback?.name || (Array.isArray(tools) ? tools[0]?.name : null) || null;
}

/** Chiama uno strumento sulla finestra (per giorno se a data singola) e fonde le righe. */
async function callToolWindow(target, token, def, { window, tz, source, fetchImpl, byDate, stats }) {
  const dateKey = singleDateKey(def);
  const baseArgs = argsForTool(def, window, { timezone: tz });
  const perDay = Boolean(dateKey && dateKey in baseArgs && Object.keys(baseArgs).length === 1);
  const dates = perDay
    ? Array.from({ length: window }, (_, i) => isoDayInTimezone(-(window - 1 - i), tz))
    : [null];
  let succeeded = 0;
  let lastError = null;
  let rowsFound = 0;
  for (const date of dates) {
    const args = date ? { ...baseArgs, [dateKey]: date } : baseArgs;
    try {
      const result = await mcpCallTool(target, token, def.name, args, { fetchImpl });
      succeeded += 1;
      const parsed = wellnessRowsFromToolResult(result, source, date);
      stats.skipped += parsed.skipped;
      stats.total += parsed.total;
      (parsed.shapeKeys || []).forEach((k) => stats.shapeKeys.add(k));
      if (parsed.shapeKeys?.length) {
        stats.shapeKeysByTool = stats.shapeKeysByTool || {};
        const bucket = stats.shapeKeysByTool[def.name] || (stats.shapeKeysByTool[def.name] = new Set());
        parsed.shapeKeys.forEach((k) => bucket.add(k));
      }
      parsed.rows.forEach((row) => {
        rowsFound += 1;
        const previous = byDate.get(row.date) || { date: row.date, source };
        WELLNESS_KEYS.forEach((key) => { if (row[key] !== null && row[key] !== undefined) previous[key] = row[key]; });
        byDate.set(row.date, previous);
      });
    } catch (err) {
      if (err?.status === 401) throw err;
      lastError = err;
      if (!perDay) break;
    }
  }
  return { succeeded, lastError, rowsFound, args: baseArgs };
}

/**
 * Sincronizza un server MCP: scopre gli strumenti, chiama quelli di benessere
 * dedicati fondendo le righe per data (ripiego: strumento salvato, es. get_stats)
 * e restituisce i giorni normalizzati. Errori espliciti, nessun dato inventato.
 */
export async function syncMcpSource({ url, token, tool, days, source, fetchImpl, timezone } = {}) {
  const target = normalizeMcpUrl(url);
  const toolName = String(tool || '').trim();
  const window = Math.max(1, Math.min(90, Number(days) || DEFAULT_DAYS));
  const tools = await mcpTools(target, token, { fetchImpl });
  const { wellness, fallback, preferred } = selectWellnessTools(tools, toolName);
  if (toolName && !preferred && !wellness.length) {
    throw fail(404, `Strumento MCP non trovato su questo server: ${toolName}.`);
  }
  if (!wellness.length && !fallback) {
    throw fail(422, 'Questo server MCP non espone strumenti di benessere riconoscibili (sonno, HRV, FC a riposo, readiness): scegli un altro server o strumento da Integrazioni.');
  }
  const tz = timezone || DEFAULT_TIMEZONE;
  const src = source || 'mcp';
  const byDate = new Map();
  const stats = { skipped: 0, total: 0, shapeKeys: new Set() };
  const tried = [];
  const used = [];
  const toolResults = [];
  let lastError = null;
  let succeeded = 0;
  // Budget chiamate: più strumenti a data singola = finestra per strumento ridotta.
  const perDayCount = wellness.filter((def) => {
    const args = argsForTool(def, window, { timezone: tz });
    const key = singleDateKey(def);
    return key && key in args && Object.keys(args).length === 1;
  }).length;
  const toolWindow = perDayCount > 1 ? Math.max(7, Math.min(window, Math.floor(MAX_TOOL_CALLS / perDayCount))) : window;
  const queue = [...wellness];
  if (fallback && !wellness.length) queue.push(fallback);
  for (const def of queue) {
    tried.push(def.name);
    const out = await callToolWindow(target, token, def, { window: toolWindow, tz, source: src, fetchImpl, byDate, stats });
    succeeded += out.succeeded;
    if (out.lastError) lastError = out.lastError;
    if (out.rowsFound) used.push(def.name);
    toolResults.push({ name: def.name, status: out.rowsFound ? 'ok' : (out.lastError ? 'error' : 'empty'), rows: out.rowsFound, error: out.lastError ? String(out.lastError.message || out.lastError).slice(0, 200) : null });
  }
  // Benessere dedicato senza righe: un tentativo col ripiego prima di dichiarare errore.
  if (!byDate.size && fallback && !tried.includes(fallback.name)) {
    tried.push(fallback.name);
    const out = await callToolWindow(target, token, fallback, { window, tz, source: src, fetchImpl, byDate, stats });
    succeeded += out.succeeded;
    if (out.lastError) lastError = out.lastError;
    if (out.rowsFound) used.push(fallback.name);
    toolResults.push({ name: fallback.name, status: out.rowsFound ? 'ok' : (out.lastError ? 'error' : 'empty'), rows: out.rowsFound, error: out.lastError ? String(out.lastError.message || out.lastError).slice(0, 200) : null });
  }
  const rows = [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(-MAX_ROWS);
  if (!rows.length) {
    // Diagnostica sicura: sole chiavi degli elementi, mai valori personali.
    const keys = [...stats.shapeKeys].slice(0, 80).join(',').slice(0, 280);
    // Chiavi separate per strumento: la forma esatta di ognuno, mai valori.
    for (const [toolName, bucket] of Object.entries(stats.shapeKeysByTool || {})) {
      logEvent('warn', 'mcp-sync-forma-non-riconosciuta', { tool: toolName, total: stats.total, keys: [...bucket].slice(0, 80).join(',').slice(0, 280) });
    }
    if (!Object.keys(stats.shapeKeysByTool || {}).length) {
      logEvent('warn', 'mcp-sync-forma-non-riconosciuta', { tool: tried.join('+'), total: stats.total, keys });
    }
    if (lastError && !succeeded) {
      const err = fail(lastError.status || 502, `${lastError.message} Strumenti provati: ${tried.join(', ')}.`, lastError.detail);
      err.toolResults = toolResults;
      throw err;
    }
    const emptyErr = fail(422, `Nessuno strumento di benessere ha restituito un dato riconoscibile (sonno, HRV, FC a riposo, readiness) su ${stats.total} elementi. Strumenti provati: ${tried.join(', ')}. Se il server espone solo statistiche attività (distanza, calorie), collega un server con sonno/HRV o scegli un altro strumento da Integrazioni.`, `chiavi elementi: ${keys}`);
    emptyErr.toolResults = toolResults;
    throw emptyErr;
  }
  return {
    fetchedAt: new Date().toISOString(),
    tool: used[0] || tried[0],
    toolsUsed: used,
    triedTools: tried,
    toolResults,
    days: window,
    rows,
    skipped: stats.skipped,
    total: stats.total,
    tools: tools.length
  };
}
