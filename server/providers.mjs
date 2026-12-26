import { readResponseJson, readResponseText } from './provider-http.mjs';
import { withRetry } from './sync-policy.mjs';

const INTERVALS_BASE = 'https://intervals.icu/api/v1';
const num = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const round1 = (v) => { const n = num(v); return n === null ? null : Math.round(n * 10) / 10; };
const round2 = (v) => { const n = num(v); return n === null ? null : Math.round(n * 100) / 100; };
const isoDate = (d = new Date()) => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, d)); dt.setUTCDate(dt.getUTCDate() + n); return dt.toISOString().slice(0, 10); };

export function sportGroup(type) {
  const t = String(type || '').toLowerCase();
  if (t.includes('swim')) return 'Nuoto';
  if (t.includes('run') || t.includes('jog')) return 'Corsa';
  if (t.includes('ride') || t.includes('cycl') || t.includes('bike') || t.includes('gravel') || t.includes('mountain')) return 'Bici';
  if (t.includes('weight') || t.includes('strength') || t.includes('workout') || t.includes('fitness')) return 'Forza';
  if (t.includes('walk') || t.includes('hike')) return 'Cammino';
  return 'Altro';
}

async function intervalsFetchUrl(url, apiKey) {
  const auth = 'Basic ' + Buffer.from(`API_KEY:${apiKey}`, 'utf8').toString('base64');
  const res = await fetch(url, { headers: { Authorization: auth, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(20000) });
  const text = await readResponseText(res, { label: 'di Intervals.icu' });
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = data && (data.message || data.error) ? String(data.message || data.error) : res.statusText;
    const err = new Error(msg || 'Errore Intervals.icu');
    err.status = res.status;
    throw err;
  }
  return data;
}

async function intervalsGetOnce(athleteId, apiKey, suffix) {
  return intervalsFetchUrl(`${INTERVALS_BASE}/athlete/${encodeURIComponent(athleteId)}${suffix}`, apiKey);
}

/** GET Intervals con retry limitato solo su errori transitori (429/5xx/timeout). */
async function intervalsGet(athleteId, apiKey, suffix) {
  return withRetry(() => intervalsGetOnce(athleteId, apiKey, suffix));
}

function normWellness(w) {
  if (!w || typeof w !== 'object') return null;
  const date = String(w.id || w.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const sleepRaw = num(w.sleep);
  const sleepSecs = num(w.sleepSecs) ?? num(w.sleep_secs) ?? (sleepRaw !== null && sleepRaw < 24 ? sleepRaw * 3600 : sleepRaw);
  const score = num(w.sleepScore) ?? num(w.sleep_score);
  let quality = num(w.sleepQuality) ?? num(w.sleep_quality);
  if (quality === null && score !== null) quality = score >= 85 ? 1 : score >= 70 ? 2 : score >= 55 ? 3 : 4;
  return {
    date,
    sleepHours: sleepSecs !== null ? round1(sleepSecs / 3600) : null,
    sleepQuality: quality !== null ? Math.round(quality) : null,
    hrv: round1(num(w.hrv)),
    restingHr: round1(num(w.restingHR) ?? num(w.restingHr)),
    weightKg: round2(num(w.weight) ?? num(w.weightKg)),
    steps: num(w.steps),
    stress: num(w.stress),
    mood: num(w.mood),
    fatigue: num(w.fatigue),
    soreness: num(w.soreness),
    readiness: num(w.readiness),
    ctl: round1(num(w.ctl)),
    atl: round1(num(w.atl)),
    notes: w.comments ? String(w.comments).slice(0, 500) : null,
    source: 'intervals'
  };
}
function normActivity(a) {
  if (!a || typeof a !== 'object' || a.id === null || a.id === undefined || a.id === '') return null;
  const dt = String(a.start_date_local || a.start_date || '');
  const date = dt.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const type = String(a.type || a.sport_type || a.activity_type || '');
  return {
    id: `int-${String(a.id ?? '')}`,
    date,
    time: dt.length >= 16 ? dt.slice(11, 16) : '',
    type,
    sportGroup: sportGroup(type),
    name: String(a.name || 'Attività').slice(0, 140),
    distanceKm: round1((num(a.distance) ?? 0) / 1000),
    movingMin: round1((num(a.moving_time) ?? num(a.elapsed_time) ?? 0) / 60),
    elevationM: round1(num(a.total_elevation_gain) ?? num(a.elevation_gain) ?? num(a.elevation)),
    avgHr: round1(num(a.average_heartrate) ?? num(a.average_hr)),
    avgPower: round1(num(a.icu_average_watts) ?? num(a.average_watts)),
    load: Math.round(num(a.icu_training_load) ?? num(a.training_load) ?? 0),
    gear: a.gear ? String(a.gear.name || a.gear.id || '').slice(0, 60) || null : null,
    description: a.description ? String(a.description).slice(0, 500) : '',
    source: 'intervals',
    sourceId: String(a.id ?? '')
  };
}
function normEvent(e) {
  if (!e || typeof e !== 'object' || e.id === null || e.id === undefined || e.id === '') return null;
  const dt = String(e.start_date_local || e.start_date || '');
  const date = dt.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const type = String(e.type || e.sport_type || '');
  return {
    id: `int-${String(e.id ?? '')}`,
    date,
    startTime: dt.length >= 16 ? dt.slice(11, 16) : '',
    name: String(e.name || 'Evento').slice(0, 140),
    category: String(e.category || 'WORKOUT').toUpperCase(),
    type,
    sportGroup: sportGroup(type),
    load: Math.round(num(e.icu_training_load) ?? num(e.training_load) ?? 0),
    movingMin: round1((num(e.moving_time) ?? 0) / 60),
    description: e.description ? String(e.description).slice(0, 700) : '',
    source: 'intervals',
    sourceId: String(e.id ?? '')
  };
}

const isIsoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

export async function syncIntervals(athleteId, apiKey, options = {}) {
  const today = isoDate();
  const days = Math.max(7, Math.min(400, Number(options.days) || 30));
  const oldest = isIsoDate(options.oldest) ? String(options.oldest) : addDays(today, -days);
  const range = {
    wellness: { oldest, newest: today },
    activities: { oldest, newest: today },
    events: { oldest: addDays(today, -7), newest: addDays(today, 21) }
  };
  const results = await Promise.allSettled([
    intervalsGet(athleteId, apiKey, `/wellness?oldest=${range.wellness.oldest}&newest=${range.wellness.newest}`),
    intervalsGet(athleteId, apiKey, `/activities?oldest=${range.activities.oldest}&newest=${range.activities.newest}`),
    intervalsGet(athleteId, apiKey, `/events?oldest=${range.events.oldest}&newest=${range.events.newest}`)
  ]);
  const labels = ['wellness', 'activities', 'events'];
  const normalizers = [normWellness, normActivity, normEvent];
  const errors = [];
  const resources = {};
  const normalized = labels.map((label, i) => {
    const r = results[i];
    if (r.status === 'rejected') {
      const message = String(r.reason?.message || r.reason || 'Errore sconosciuto');
      errors.push(`${label}: ${message}`);
      resources[label] = { ok: false, imported: 0, skipped: 0, error: message };
      return [];
    }
    // Un 200 con forma inattesa (oggetto invece di elenco) è un errore della
    // risorsa, non un sync riuscito con zero importati.
    if (!Array.isArray(r.value)) {
      const message = 'Risposta Intervals.icu non valida: atteso un elenco.';
      errors.push(`${label}: ${message}`);
      resources[label] = { ok: false, imported: 0, skipped: 0, error: message };
      return [];
    }
    const rows = r.value.map(normalizers[i]).filter(Boolean);
    resources[label] = { ok: true, imported: rows.length, skipped: r.value.length - rows.length, error: null };
    return rows;
  });
  if (labels.every((label) => !resources[label].ok)) {
    const first = results.find((r) => r.status === 'rejected')?.reason;
    const err = new Error(errors.join('; ')); err.status = first?.status; throw err;
  }
  const [wellness, activities, events] = normalized;
  return { source: 'intervals', fetchedAt: new Date().toISOString(), range, incremental: isIsoDate(options.oldest), wellness, activities, events, errors, resources };
}

/**
 * Stream misurati dell’attività. L’endpoint è /activity/{id}/streams.json:
 * l’estensione è obbligatoria e l’API key identifica già l’atleta.
 */
export async function intervalsActivityStreams(apiKey, activityId) {
  const id = encodeURIComponent(String(activityId).replace(/^int-/, ''));
  return withRetry(() => intervalsFetchUrl(`${INTERVALS_BASE}/activity/${id}/streams.json`, apiKey));
}

/** Crea un evento nel calendario Intervals.icu (workout, gara o nota). */
export async function intervalsPushEvent(athleteId, apiKey, event) {
  const url = `${INTERVALS_BASE}/athlete/${encodeURIComponent(athleteId)}/events`;
  const auth = 'Basic ' + Buffer.from(`API_KEY:${apiKey}`, 'utf8').toString('base64');
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(event),
    redirect: 'error',
    signal: AbortSignal.timeout(20000)
  });
  const text = await readResponseText(res, { label: 'di Intervals.icu' });
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!res.ok) {
    const msg = data && (data.message || data.error) ? String(data.message || data.error) : res.statusText;
    const err = new Error(msg || 'Intervals.icu ha rifiutato l’evento');
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function intervalsDeleteEvent(athleteId, apiKey, eventId) {
  const url = `${INTERVALS_BASE}/athlete/${encodeURIComponent(athleteId)}/events/${encodeURIComponent(String(eventId).replace(/^int-/, ''))}`;
  const auth = 'Basic ' + Buffer.from(`API_KEY:${apiKey}`, 'utf8').toString('base64');
  const res = await fetch(url, { method: 'DELETE', headers: { Authorization: auth, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!res.ok && res.status !== 404) {
    const err = new Error(`Intervals.icu ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return { ok: true };
}

const WELLNESS_FIELDS = ['sleepHours', 'sleepQuality', 'sleepScore', 'hrv', 'restingHr', 'weightKg', 'steps', 'stress', 'bodyBattery', 'respiration', 'spo2', 'mood', 'fatigue', 'soreness', 'readiness', 'resilience', 'stressSummary', 'ctl', 'atl', 'notes'];

/**
 * Priorità di fonte dichiarata per i campi wellness (P1-04): Intervals.icu è
 * la fonte primaria, Garmin Connect (Personal API ufficiale) e Oura (API v2)
 * aggiornano i propri campi e riempiono i vuoti, i server MCP completano senza
 * sovrascrivere; a parità di priorità vince chi ha scritto per primo
 * (documentato, non implicito).
 */
export function sourcePriority(source) {
  const value = String(source || '');
  if (value === 'intervals') return 100;
  if (value === 'garmin') return 80;
  if (value === 'oura') return 70;
  if (value.startsWith('mcp')) return 50;
  if (value === 'demo') return 10;
  return 0;
}

/** Fonte di un singolo campo: le righe nuove la portano in fieldsSource, quelle vecchie in source. */
function fieldSource(row, field) {
  const owner = row?.fieldsSource?.[field];
  return owner || row?.source || null;
}

const isEmptyValue = (v) => v === null || v === undefined || v === '';

/**
 * Unisce un giorno di benessere secondo la priorità dichiarata: stessa fonte
 * aggiorna, priorità superiore sovrascrive, inferiore riempie solo i vuoti.
 * Un null cancella solo se il payload è autoritativo (sync Intervals completo
 * della risorsa) e il campo è di proprietà della fonte che lo azzera.
 */
function mergeWellnessRow(existing, incoming, { authoritative = false } = {}) {
  const incomingSource = incoming?.source || null;
  if (!existing) {
    const fieldsSource = {};
    WELLNESS_FIELDS.forEach((field) => {
      if (!isEmptyValue(incoming[field])) fieldsSource[field] = incomingSource;
    });
    return { ...incoming, fieldsSource };
  }
  const out = { ...existing };
  const fieldsSource = { ...(existing.fieldsSource || {}) };
  WELLNESS_FIELDS.forEach((field) => {
    const value = incoming[field];
    const owner = fieldSource(out, field);
    if (isEmptyValue(value)) {
      if (authoritative && owner === incomingSource && !isEmptyValue(out[field])) {
        out[field] = null;
        delete fieldsSource[field];
      }
      return;
    }
    const known = !isEmptyValue(out[field]);
    if (known && owner && incomingSource && owner !== incomingSource
      && sourcePriority(incomingSource) <= sourcePriority(owner)) return;
    out[field] = value;
    if (incomingSource) fieldsSource[field] = incomingSource;
  });
  out.fieldsSource = fieldsSource;
  // La fonte della riga è quella che possiede più campi, non solo il creatore.
  const owners = Object.values(fieldsSource).filter(Boolean);
  if (owners.length) {
    out.source = owners.sort((a, b) => sourcePriority(b) - sourcePriority(a))[0];
  }
  return out;
}

const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const TOMBSTONE_CAP = 1000;

/** Registra una cancellazione locale/autoritativa per bloccare resurrezioni da payload stale. */
export function addTombstone(intervals, { kind, key, date = null, plannedSteps = undefined, deletedAt = new Date().toISOString() }) {
  const list = Array.isArray(intervals.tombstones) ? intervals.tombstones : [];
  const entry = {
    kind, key, date, deletedAt,
    expiresAt: new Date(new Date(deletedAt).getTime() + TOMBSTONE_TTL_MS).toISOString(),
    ...(plannedSteps !== undefined ? { plannedSteps } : {})
  };
  intervals.tombstones = [...list.filter((t) => !(t.kind === kind && t.key === key)), entry].slice(-TOMBSTONE_CAP);
  return intervals.tombstones;
}

/**
 * Merge sync con riconciliazione delle cancellazioni (P1-04).
 * La riconciliazione (rimozione di righe assenti nella finestra scaricata)
 * avviene solo per payload Intervals autoritativi: risorsa ok, zero righe
 * scartate, range valido, fetchedAt non stale. In ogni altro caso (MCP,
 * parziale, fixture senza metadati) il merge resta additivo come prima.
 * Freno anti-svuotamento: oltre max(10, 50% delle righe in finestra) non si
 * cancella nulla e si segnala blockedDeletions nei counts.
 */
export async function mergeIntervals(state, data) {
  const iv = state.intervals || { fetchedAt: null, wellness: [], activities: [], events: [] };
  const counts = {};
  const keyOf = (x, kind) => (kind === 'wellness'
    ? String(x.date)
    : `${x.source || 'x'}:${x.sourceId || x.id}`);
  const fetchedAt = data.fetchedAt || new Date().toISOString();
  const lastReconciledAt = { ...(iv.lastReconciledAt || {}) };
  const tombstones = (Array.isArray(iv.tombstones) ? iv.tombstones : [])
    .filter((t) => t && t.expiresAt && t.expiresAt > fetchedAt);

  const authoritativeFor = (kind) => {
    if (data.source !== 'intervals') return false;
    const resource = data.resources?.[kind];
    const range = data.range?.[kind];
    if (!resource?.ok || resource.skipped !== 0) return false;
    if (!isIsoDate(range?.oldest) || !isIsoDate(range?.newest)) return false;
    if (lastReconciledAt[kind] && fetchedAt < lastReconciledAt[kind]) return false;
    return true;
  };
  const staleFor = (kind) => data.source === 'intervals'
    && lastReconciledAt[kind] && fetchedAt < lastReconciledAt[kind];

  const mergeKind = (kind, existing, incoming, sortFn) => {
    const authoritative = authoritativeFor(kind);
    const range = data.range?.[kind] || {};
    const inWindow = (row) => authoritative && row.date >= range.oldest && row.date <= range.newest;
    const map = new Map((existing || []).map((x) => [keyOf(x, kind), x]));
    let added = 0;
    let updated = 0;
    let removed = 0;
    let blockedDeletions = 0;

    if (!staleFor(kind)) {
      (incoming || []).forEach((x) => {
        const k = keyOf(x, kind);
        const tombIndex = tombstones.findIndex((t) => t.kind === kind && t.key === k);
        if (tombIndex >= 0) {
          const tomb = tombstones[tombIndex];
          if (fetchedAt <= tomb.deletedAt) return; // payload stale: niente resurrezione
          tombstones.splice(tombIndex, 1); // ricreata a monte: tombstone chiuso
          if (tomb.plannedSteps !== undefined && x.plannedSteps === undefined) x = { ...x, plannedSteps: tomb.plannedSteps };
        }
        if (map.has(k)) updated += 1; else added += 1;
        const previous = map.get(k);
        map.set(k, kind === 'wellness'
          ? mergeWellnessRow(previous, x, { authoritative })
          : { ...(previous || {}), ...x });
      });
    }

    if (authoritative) {
      const incomingKeys = new Set((incoming || []).map((x) => keyOf(x, kind)));
      const candidates = [...map.entries()].filter(([k, row]) => {
        if (incomingKeys.has(k) || !inWindow(row)) return false;
        if (kind === 'wellness') {
          return WELLNESS_FIELDS.some((f) => fieldSource(row, f) === 'intervals' && !isEmptyValue(row[f]));
        }
        return row.source === 'intervals';
      });
      const inWindowTotal = [...map.values()].filter((row) => inWindow(row)
        && (kind === 'wellness' || row.source === 'intervals')).length;
      if (candidates.length > Math.max(10, Math.ceil(inWindowTotal / 2))) {
        blockedDeletions = candidates.length;
      } else {
        for (const [k, row] of candidates) {
          if (kind === 'wellness') {
            const out = { ...row };
            const fieldsSource = { ...(row.fieldsSource || {}) };
            WELLNESS_FIELDS.forEach((f) => {
              if (fieldSource(row, f) === 'intervals') { out[f] = null; delete fieldsSource[f]; }
            });
            const remaining = WELLNESS_FIELDS.some((f) => !isEmptyValue(out[f]));
            if (remaining) {
              out.fieldsSource = fieldsSource;
              const owners = Object.values(fieldsSource).filter(Boolean);
              if (owners.length) out.source = owners.sort((a, b) => sourcePriority(b) - sourcePriority(a))[0];
              map.set(k, out);
            } else {
              map.delete(k);
            }
          } else {
            map.delete(k);
            const holder = { tombstones };
            addTombstone(holder, { kind, key: k, date: row.date || null, plannedSteps: row.plannedSteps, deletedAt: fetchedAt });
            tombstones.length = 0;
            tombstones.push(...holder.tombstones);
          }
          removed += 1;
        }
        lastReconciledAt[kind] = fetchedAt;
      }
    }

    counts[kind] = { fetched: (incoming || []).length, added, updated, removed, blockedDeletions, total: map.size };
    const list = [...map.values()];
    list.sort(sortFn);
    return list;
  };

  const wellnessList = mergeKind('wellness', iv.wellness, data.wellness, (a, b) => String(a.date).localeCompare(String(b.date)));
  const activityList = mergeKind('activities', iv.activities, data.activities, (a, b) => (String(b.date) + String(b.time || '')).localeCompare(String(a.date) + String(a.time || '')));
  const eventList = mergeKind('events', iv.events, data.events, (a, b) => (String(a.date) + String(a.startTime || '')).localeCompare(String(b.date) + String(b.startTime || '')));
  state.intervals = {
    ...iv,
    fetchedAt: !iv.fetchedAt || fetchedAt > iv.fetchedAt ? fetchedAt : iv.fetchedAt,
    wellness: wellnessList,
    activities: activityList,
    events: eventList,
    tombstones: tombstones.slice(-TOMBSTONE_CAP),
    lastReconciledAt
  };
  return { state, counts };
}

function productToFood(p) {
  if (!p || typeof p !== 'object') return null;
  const n = p.nutriments || {};
  const kcal = num(n['energy-kcal_100g']) ?? (num(n['energy-kj_100g']) !== null ? round1(num(n['energy-kj_100g']) / 4.184) : (num(n.energy_100g) !== null ? round1(num(n.energy_100g) / 4.184) : null));
  const name = String(p.product_name_it || p.product_name || p.generic_name || '').trim();
  if (!name) return null;
  return {
    name: name.slice(0, 100),
    brand: p.brands ? String(p.brands).slice(0, 80) : null,
    barcode: p.code ? String(p.code) : null,
    kcal: kcal === null ? 0 : Math.round(kcal),
    protein: round1(num(n.proteins_100g) ?? 0),
    carbs: round1(num(n.carbohydrates_100g) ?? 0),
    fat: round1(num(n.fat_100g) ?? 0),
    fiber: round1(num(n.fiber_100g) ?? null),
    sugar: round1(num(n.sugars_100g) ?? null),
    sodium: round1(num(n.sodium_100g) ?? null),
    saturatedFat: round1(num(n['saturated-fat_100g']) ?? null),
    caffeine: round1(num(n.caffeine_100g) ?? null),
    per: '100g',
    source: 'openfoodfacts'
  };
}

export async function foodLookup({ q, barcode }) {
  if (barcode) {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`, { headers: { 'User-Agent': 'HealthAthleteAIHub/0.2 (free personal dashboard)' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`Open Food Facts ${res.status}`);
    const data = await readResponseJson(res, { label: 'di Open Food Facts' });
    const food = data && data.status === 1 ? productToFood(data.product) : null;
    return { foods: food ? [food] : [], source: 'openfoodfacts' };
  }
  const term = String(q || '').trim();
  if (!term) return { foods: [], source: 'openfoodfacts' };
  const url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(term)}&search_simple=1&action=process&json=1&page_size=12&fields=code,product_name,product_name_it,brands,nutriments`;
  const res = await fetch(url, { headers: { 'User-Agent': 'HealthAthleteAIHub/0.2 (free personal dashboard)' }, redirect: 'error', signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Open Food Facts ${res.status}`);
  const data = await readResponseJson(res, { label: 'di Open Food Facts' });
  const foods = (Array.isArray(data.products) ? data.products : []).map(productToFood).filter(Boolean);
  return { foods, source: 'openfoodfacts' };
}

export async function weatherLookup(lat, lon) {
  const la = Number(lat); const lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) throw new Error('Coordinate non valide');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&current=temperature_2m,apparent_temperature,precipitation,wind_speed_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max&forecast_days=3&timezone=auto`;
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
  const data = await readResponseJson(res, { label: 'di Open-Meteo' });
  return { source: 'open-meteo', current: data.current || null, daily: data.daily || null, units: data.current_units || null };
}
