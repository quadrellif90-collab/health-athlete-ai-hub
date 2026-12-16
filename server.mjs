import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT || 8080);
const INTERVALS_BASE = 'https://intervals.icu/api/v1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

const numVal = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const round1 = (v) => {
  const n = numVal(v);
  return n === null ? null : Math.round(n * 10) / 10;
};
const round2 = (v) => {
  const n = numVal(v);
  return n === null ? null : Math.round(n * 100) / 100;
};

function sportGroup(type) {
  const t = String(type || '').toLowerCase();
  if (t.includes('swim')) return 'Nuoto';
  if (t.includes('run') || t.includes('jog')) return 'Corsa';
  if (t.includes('ride') || t.includes('cycl') || t.includes('bike') || t.includes('gravel') || t.includes('mountain')) return 'Bici';
  if (t.includes('weight') || t.includes('strength') || t.includes('workout') || t.includes('fitness')) return 'Forza';
  if (t.includes('walk') || t.includes('hike')) return 'Cammino';
  return 'Altro';
}

function normalizeWellness(w) {
  if (!w || typeof w !== 'object') return null;
  const date = String(w.id || w.date || '').slice(0, 10);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const sleepRaw = numVal(w.sleep);
  const sleepSecs = numVal(w.sleepSecs) ?? numVal(w.sleep_secs) ?? (sleepRaw !== null && sleepRaw < 24 ? sleepRaw * 3600 : sleepRaw);
  const sleepScore = numVal(w.sleepScore) ?? numVal(w.sleep_score);
  let sleepQuality = numVal(w.sleepQuality) ?? numVal(w.sleep_quality);
  if (sleepQuality === null && sleepScore !== null) {
    sleepQuality = sleepScore >= 85 ? 1 : sleepScore >= 70 ? 2 : sleepScore >= 55 ? 3 : 4;
  }
  return {
    date,
    sleepHours: sleepSecs !== null ? round1(sleepSecs / 3600) : null,
    sleepScore: sleepScore !== null ? Math.round(sleepScore) : null,
    sleepQuality: sleepQuality !== null ? Math.round(sleepQuality) : null,
    hrv: round1(numVal(w.hrv)),
    restingHr: round1(numVal(w.restingHR) ?? numVal(w.restingHr)),
    weightKg: round2(numVal(w.weight) ?? numVal(w.weightKg)),
    bodyFatPct: round1(numVal(w.bodyFat) ?? numVal(w.body_fat)),
    systolic: numVal(w.systolic),
    diastolic: numVal(w.diastolic),
    spo2: round1(numVal(w.spo2) ?? numVal(w.spO2)),
    steps: numVal(w.steps),
    stress: numVal(w.stress),
    mood: numVal(w.mood),
    fatigue: numVal(w.fatigue),
    soreness: numVal(w.soreness),
    motivation: numVal(w.motivation),
    injury: numVal(w.injury),
    readiness: numVal(w.readiness),
    ctl: round1(numVal(w.ctl)),
    atl: round1(numVal(w.atl)),
    rampRate: round1(numVal(w.rampRate)),
    notes: w.comments ? String(w.comments).slice(0, 500) : (w.notes ? String(w.notes).slice(0, 500) : null)
  };
}

function normalizeActivity(a) {
  if (!a || typeof a !== 'object') return null;
  const dt = String(a.start_date_local || a.start_date || '');
  const date = dt.slice(0, 10);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const type = String(a.type || a.sport_type || a.activity_type || '');
  return {
    id: String(a.id ?? ''),
    date,
    time: dt.length >= 16 ? dt.slice(11, 16) : '',
    type,
    group: sportGroup(type),
    name: String(a.name || 'Attività').slice(0, 140),
    distanceKm: round1((numVal(a.distance) ?? 0) / 1000),
    movingMin: round1((numVal(a.moving_time) ?? numVal(a.elapsed_time) ?? 0) / 60),
    elevationM: round1(numVal(a.total_elevation_gain) ?? numVal(a.elevation_gain) ?? numVal(a.elevation)),
    avgHr: round1(numVal(a.average_heartrate) ?? numVal(a.average_hr) ?? numVal(a.avg_hr)),
    avgPower: round1(numVal(a.icu_average_watts) ?? numVal(a.average_watts)),
    load: Math.round(numVal(a.icu_training_load) ?? numVal(a.training_load) ?? 0),
    intensity: round1(numVal(a.icu_intensity)),
    description: a.description ? String(a.description).slice(0, 600) : ''
  };
}

function normalizeEvent(e) {
  if (!e || typeof e !== 'object') return null;
  const dt = String(e.start_date_local || e.start_date || '');
  const date = dt.slice(0, 10);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const type = String(e.type || e.sport_type || '');
  return {
    id: String(e.id ?? ''),
    date,
    time: dt.length >= 16 ? dt.slice(11, 16) : '',
    name: String(e.name || 'Evento').slice(0, 160),
    category: String(e.category || 'WORKOUT').toUpperCase(),
    type,
    group: sportGroup(type),
    description: e.description ? String(e.description).slice(0, 800) : '',
    load: Math.round(numVal(e.icu_training_load) ?? numVal(e.training_load) ?? 0),
    movingMin: round1((numVal(e.moving_time) ?? 0) / 60)
  };
}

function friendlyError(err) {
  const s = err?.status;
  if (s === 401 || s === 403) return { code: 'auth', message: 'API key non valida o accesso negato.' };
  if (s === 404) return { code: 'not_found', message: 'Atleta non trovato: controlla l’Athlete ID (inizia con i).' };
  if (s === 429) return { code: 'rate', message: 'Troppe richieste a Intervals.icu: riprova tra qualche minuto.' };
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return { code: 'timeout', message: 'Intervals.icu non ha risposto in tempo.' };
  return { code: 'upstream', message: 'Intervals.icu non ha risposto correttamente.' };
}

function localDateInTz(tz) {
  const safeTz = typeof tz === 'string' && tz ? tz : 'Europe/Rome';
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: safeTz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  }
}

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

async function intervalsGet(athleteId, apiKey, suffix) {
  const url = `${INTERVALS_BASE}/athlete/${encodeURIComponent(athleteId)}${suffix}`;
  const auth = 'Basic ' + Buffer.from(`API_KEY:${apiKey}`, 'utf8').toString('base64');
  const res = await fetch(url, {
    headers: { 'Authorization': auth, 'Accept': 'application/json' },
    signal: AbortSignal.timeout(20000)
  });
  const text = await res.text();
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

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

function sendError(res, status, code, message) {
  sendJson(res, status, { ok: false, error: { code, message } });
}

async function readJson(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) {
      const err = new Error('Richiesta troppo grande.');
      err.status = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {};
  try {
    const obj = JSON.parse(text);
    return obj && typeof obj === 'object' ? obj : {};
  } catch {
    const err = new Error('JSON non valido.');
    err.status = 400;
    throw err;
  }
}

async function handleSync(req, res) {
  let body;
  try { body = await readJson(req); }
  catch (err) { return sendError(res, err.status || 400, 'bad_request', err.message || 'Richiesta non valida.'); }

  const athleteId = String(body.athleteId || '').trim();
  const apiKey = String(body.apiKey || '').trim();
  if (!athleteId || !apiKey) {
    return sendError(res, 400, 'missing', 'Inserisci Athlete ID e API key.');
  }
  if (athleteId.length > 64 || !/^[A-Za-z0-9_.-]+$/.test(athleteId)) {
    return sendError(res, 400, 'bad_athlete', 'Athlete ID non valido.');
  }
  if (apiKey.length < 8 || apiKey.length > 200) {
    return sendError(res, 400, 'bad_key', 'API key non valida.');
  }

  const tz = typeof body.tz === 'string' && body.tz ? body.tz : 'Europe/Rome';
  const today = localDateInTz(tz);

  if (body.test) {
    try {
      const wellness = await intervalsGet(athleteId, apiKey, `/wellness?oldest=${today}&newest=${today}`);
      let athleteName = null;
      try {
        const p = await intervalsGet(athleteId, apiKey, '');
        const prof = p?.athlete || p || null;
        athleteName = prof?.name || prof?.displayName || null;
      } catch { /* optional */ }
      return sendJson(res, 200, {
        ok: true,
        test: true,
        date: today,
        wellnessCount: Array.isArray(wellness) ? wellness.length : 0,
        athleteName
      });
    } catch (err) {
      const fe = friendlyError(err);
      const status = err?.status === 401 || err?.status === 403 ? 401 : err?.status === 404 ? 404 : err?.status === 429 ? 429 : 502;
      return sendError(res, status, fe.code, fe.message);
    }
  }

  const range = {
    wellness: { oldest: addDays(today, -89), newest: today },
    activities: { oldest: addDays(today, -59), newest: today },
    events: { oldest: addDays(today, -14), newest: addDays(today, 30) }
  };

  const results = await Promise.allSettled([
    intervalsGet(athleteId, apiKey, `/wellness?oldest=${range.wellness.oldest}&newest=${range.wellness.newest}`),
    intervalsGet(athleteId, apiKey, `/activities?oldest=${range.activities.oldest}&newest=${range.activities.newest}`),
    intervalsGet(athleteId, apiKey, `/events?oldest=${range.events.oldest}&newest=${range.events.newest}`)
  ]);

  const labels = ['wellness', 'activities', 'events'];
  const errors = [];
  results.forEach((r, i) => {
    if (r.status === 'rejected') errors.push(`${labels[i]}: ${friendlyError(r.reason).message}`);
  });
  const allFailed = results.every((r) => r.status === 'rejected');
  if (allFailed) {
    const firstReason = results.find((r) => r.status === 'rejected')?.reason;
    const fe = friendlyError(firstReason);
    const status = firstReason?.status === 401 || firstReason?.status === 403 ? 401 : firstReason?.status === 404 ? 404 : firstReason?.status === 429 ? 429 : 502;
    return sendError(res, status, fe.code, fe.message);
  }

  let profile = null;
  try {
    const p = await intervalsGet(athleteId, apiKey, '');
    profile = p?.athlete || p || null;
  } catch { /* optional */ }

  const normalizeList = (raw, fn) => (Array.isArray(raw) ? raw.map(fn).filter(Boolean) : []);
  const wellness = normalizeList(results[0].status === 'fulfilled' ? results[0].value : [], normalizeWellness);
  const activities = normalizeList(results[1].status === 'fulfilled' ? results[1].value : [], normalizeActivity);
  const events = normalizeList(results[2].status === 'fulfilled' ? results[2].value : [], normalizeEvent);

  return sendJson(res, 200, {
    ok: true,
    fetchedAt: new Date().toISOString(),
    today,
    timezone: tz,
    range,
    profile: profile ? {
      name: profile.name || profile.displayName || null,
      timezone: profile.timezone || null
    } : null,
    wellness,
    activities,
    events,
    errors
  });
}

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendError(res, 405, 'method', 'Metodo non consentito.');
  }
  let decoded;
  try {
    decoded = decodeURIComponent(pathname === '/' ? '/index.html' : pathname);
  } catch {
    return sendError(res, 400, 'path', 'Percorso non valido.');
  }
  const filePath = path.resolve(PUBLIC_DIR, '.' + decoded);
  if (!(filePath === PUBLIC_DIR || filePath.startsWith(PUBLIC_DIR + path.sep))) {
    return sendError(res, 403, 'forbidden', 'Accesso negato.');
  }
  let target = filePath;
  try {
    let stat = await fs.stat(target);
    if (stat.isDirectory()) {
      target = path.join(target, 'index.html');
      stat = await fs.stat(target);
    }
    const data = await fs.readFile(target);
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer'
    });
    if (req.method === 'HEAD') res.end();
    else res.end(data);
  } catch (err) {
    if (err && err.code === 'ENOENT') return sendError(res, 404, 'not_found', 'File non trovato.');
    throw err;
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname === '/api/health') return sendJson(res, 200, { ok: true, name: 'Siviglino Cycling' });
    if (url.pathname === '/api/config' && req.method === 'GET') {
      return sendJson(res, 200, {
        supabaseUrl: 'https://yfevncleekmwuxxfvjja.supabase.co',
        supabaseKey: 'sb_publishable_aUuvEDIHaoGFsUqXU_2g-Q_-HFjK7jJ'
      });
    }
    if (url.pathname === '/api/sync') {
      if (req.method !== 'POST') return sendError(res, 405, 'method', 'Usa POST.');
      return await handleSync(req, res);
    }
    if (url.pathname.startsWith('/api/')) {
      return sendError(res, 404, 'not_found', 'Endpoint non trovato.');
    }
    return await serveStatic(req, res, url.pathname);
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, err?.status || 500, {
        ok: false,
        error: { code: 'server', message: err?.status && err.status < 500 ? String(err.message || 'Errore.') : 'Errore interno del server.' }
      });
    } else {
      try { res.end(); } catch { /* ignore */ }
    }
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Siviglino Cycling in ascolto su :${PORT}`);
});
