import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  initStore, upsertProfile, getMe, getState, saveState, updateProfile, saveRules,
  listConnections, getConnection, saveConnection, touchConnection, deleteConnection, addSyncRun,
  listIntervalsConnections, listProfiles,
  listAiProviders, getAiProvider, saveAiProvider, deleteAiProvider,
  listThreads, createThread, getMessages, addMessage,
  athleteLinks, createCoachInvite, acceptCoachInvite, updateConsent, revokeLink, coachRoster, getCoachAthlete,
  createTeam, joinTeam, myTeams, exportUser, demoLogin, audit, isGraphQLMode
} from './server/store.mjs';
import { encryptSecret, decryptSecret, encryptionStatus } from './server/security.mjs';
import { isAuthorizedCronRequest } from './server/cron-security.mjs';
import { isJsonContentType, isSameOriginRequest, requestOrigin } from './server/http-security.mjs';
import { withGraphQLContext, setGraphQLAccessToken, withGraphQLAdmin } from './server/nhost-graphql.mjs';
import { syncIntervals, mergeIntervals, foodLookup, weatherLookup, intervalsActivityStreams, intervalsPushEvent, intervalsDeleteEvent } from './server/providers.mjs';
import { buildContext, chatWithProvider, localCoach, validateProviderBase } from './server/llm.mjs';
import { activityAnalysis, analysisSummary } from './server/analysis.mjs';
import { buildWorkout, workoutLibrary, toIntervalsEvent, weekPlanVsActual, checkWeek, proposeWeek, gearStatus, COACH_RULES } from './server/planning.mjs';
import { dailyPlan, raceStrategy, adherence, nutritionInsights, focusProgress, FOCUS_PLANS, FOODS, aroundTraining } from './server/fueling.mjs';
import { strengthProgression, sessionVolume, normalizeSet, EXERCISES } from './server/strength.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'web', 'dist');
const PORT = Number(process.env.PORT || 8080);

const NHOST_SUBDOMAIN = process.env.NHOST_SUBDOMAIN || 'rvjmvzijhcbtxsudsevy';
const NHOST_REGION = process.env.NHOST_REGION || 'eu-central-1';
const AUTH_URL = (process.env.NHOST_AUTH_URL || (NHOST_SUBDOMAIN ? `https://${NHOST_SUBDOMAIN}.auth.${NHOST_REGION}.nhost.run/v1` : '')).replace(/\/+$/, '');
const APP_URL = (process.env.APP_URL || '').replace(/\/+$/, '');
const DEMO_ENABLED = process.env.NODE_ENV !== 'production' && process.env.DEMO_MODE === 'true' && !process.env.NHOST_AUTH_URL && !process.env.NHOST_SUBDOMAIN && !process.env.NHOST_GRAPHQL_URL;
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const RECAP_FROM = process.env.RECAP_FROM || 'Health Athlete AI Hub <onboarding@resend.dev>';
const SESSION_COOKIE = 'hah_session';
const SESSION_MAX_AGE = 30 * 24 * 60 * 60;
const ALLOWED_SCOPES = ['activities', 'wellness', 'nutrition', 'notes', 'chat', 'plans'];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json'
};

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'self'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'");
  }
}

function sendJson(res, status, payload) {
  if (res.headersSent) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(payload));
}
function sendError(res, status, code, message) {
  sendJson(res, status, { ok: false, error: { code, message } });
}
async function readJson(req, limit = 3 * 1024 * 1024) {
  if (!isJsonContentType(req)) { const err = new Error('Content-Type deve essere application/json'); err.status = 415; throw err; }
  let size = 0; const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) { const err = new Error('Payload troppo grande'); err.status = 413; throw err; }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text) return {};
  try { const obj = JSON.parse(text); return obj && typeof obj === 'object' ? obj : {}; }
  catch { const err = new Error('JSON non valido'); err.status = 400; throw err; }
}

function appUrlFromReq(req) {
  return APP_URL || requestOrigin(req) || 'http://localhost:8080';
}

function setSessionCookie(res, session) {
  const value = encodeURIComponent(encryptSecret(JSON.stringify(session)));
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${SESSION_MAX_AGE}; HttpOnly; SameSite=Lax${secure}`);
}
function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`);
}
function cookieValue(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const item = part.trim();
    if (!item.startsWith(`${name}=`)) continue;
    try { const value = decodeURIComponent(item.slice(name.length + 1)); return value.length <= 8192 ? value : null; }
    catch { return null; }
  }
  return null;
}
function authTokens(data) {
  const body = data?.body?.session || data?.session || data?.body || data || {};
  return { accessToken: body.accessToken || body.access_token || '', refreshToken: body.refreshToken || body.refresh_token || '' };
}
async function requestNhostToken(pathname, payload) {
  const res = await fetch(`${AUTH_URL}${pathname}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload), signal: AbortSignal.timeout(15000)
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) { const err = new Error('Nhost session request failed'); err.status = res.status; throw err; }
  return data;
}
async function fetchNhostUser(accessToken) {
  const res = await fetch(`${AUTH_URL}/user`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (res.status === 401 || res.status === 403) return null;
  if (!res.ok) { const err = new Error('Nhost session verification failed'); err.status = 503; throw err; }
  const data = await res.json();
  return data.user || data;
}

async function authenticate(req, res) {
  const header = String(req.headers.authorization || '');
  const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (bearer.startsWith('demo:')) {
    if (!DEMO_ENABLED) { const err = new Error('Login demo disponibile solo in sviluppo esplicito.'); err.status = 403; throw err; }
    const role = bearer.slice(5) || 'athlete';
    return upsertProfile(await demoLogin(role));
  }
  if (!AUTH_URL) { const err = new Error('Nhost non configurato'); err.status = 401; throw err; }
  if (!isGraphQLMode()) { const err = new Error('Nhost GraphQL non configurato: autenticazione disattivata.'); err.status = 503; throw err; }
  if (process.env.NODE_ENV === 'production' && !encryptionStatus().configured) { const err = new Error('TOKEN_ENCRYPTION_KEY obbligatoria in produzione.'); err.status = 503; throw err; }
  const encoded = cookieValue(req, SESSION_COOKIE);
  if (!encoded) return null;
  let session;
  try { session = JSON.parse(decryptSecret(encoded) || ''); } catch { return null; }
  if (!session?.accessToken || !session?.refreshToken) return null;
  try {
    let authUser = await fetchNhostUser(session.accessToken);
    if (!authUser) {
      let refreshed;
      try { refreshed = authTokens(await requestNhostToken('/token', { refreshToken: session.refreshToken })); }
      catch (err) {
        if (err.status === 400 || err.status === 401 || err.status === 403) return null;
        throw err;
      }
      if (!refreshed.accessToken || !refreshed.refreshToken) return null;
      session = { accessToken: refreshed.accessToken, refreshToken: refreshed.refreshToken };
      setSessionCookie(res, session);
      authUser = await fetchNhostUser(session.accessToken);
    }
    if (!authUser?.id) return null;
    setGraphQLAccessToken(session.accessToken);
    return upsertProfile({ id: authUser.id, email: authUser.email || null, displayName: authUser.displayName || authUser.display_name || (authUser.metadata && (authUser.metadata.displayName || authUser.metadata.fullName)) || authUser.email || 'Atleta' });
  } catch (err) {
    if (err.status) throw err;
    const e = new Error('Verifica sessione Nhost non riuscita.'); e.status = 503; throw e;
  }
}

function filteredState(state, scopes) {
  const out = {};
  if (scopes.includes('wellness')) {
    out.profile = { sex: state.profile?.sex || null, birthYear: state.profile?.birthYear || null, heightCm: state.profile?.heightCm || null, weightKg: state.profile?.weightKg || null };
    out.intervals = { fetchedAt: state.intervals?.fetchedAt || null, wellness: state.intervals?.wellness || [] };
    out.body = state.body || { measurements: [] };
  }
  if (scopes.includes('activities') || scopes.includes('plans')) {
    out.intervals = { ...(out.intervals || {}), activities: state.intervals?.activities || [], events: state.intervals?.events || [] };
  }
  if (scopes.includes('notes') || scopes.includes('plans')) out.rules = state.rules || '';
  if (scopes.includes('nutrition')) {
    out.nutrition = state.nutrition || {};
    out.diet = state.diet || {};
  }
  return out;
}

function isoDay(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

/** Macro della giornata: BMR, carico, obiettivo, check-in, TDEE adattivo dal diario. */
function adaptiveTdee(st, weight) {
  const nut = st.nutrition || {};
  const rows = Object.keys(nut).map((date) => {
    const meals = Array.isArray(nut[date]?.meals) ? nut[date].meals : [];
    if (!meals.length) return null;
    return { date, kcal: meals.reduce((s, m) => s + (Number(m.kcal) || 0), 0) };
  }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  const weights = [];
  (st.intervals?.wellness || []).forEach((w) => { const v = Number(w.weightKg); if (w.weightKg != null && Number.isFinite(v)) weights.push({ date: w.date, kg: v }); });
  (st.body?.measurements || []).forEach((m) => { const v = Number(m.weightKg); if (m.weightKg != null && Number.isFinite(v)) weights.push({ date: m.date, kg: v }); });
  weights.sort((a, b) => a.date.localeCompare(b.date));
  const cutoff = isoDay(-13);
  const w = weights.filter((x) => x.date >= cutoff);
  const k = rows.filter((x) => x.date >= cutoff);
  if (w.length < 3 || k.length < 4) return null;
  const span = Math.max(1, Math.round((new Date(`${w[w.length - 1].date}T12:00:00`).getTime() - new Date(`${w[0].date}T12:00:00`).getTime()) / 86400000));
  const delta = w[w.length - 1].kg - w[0].kg;
  const avg = k.reduce((s, x) => s + x.kcal, 0) / k.length;
  return { tdee: Math.round(avg - (delta * 7700) / span), avgIntake: Math.round(avg), deltaKg: Math.round(delta * 100) / 100, spanDays: span, samples: w.length, intakeDays: k.length, weightKg: weight };
}


function nutritionTargets(st, weight, load) {
  const height = Number(st.profile?.heightCm) || 175;
  const age = new Date().getFullYear() - (Number(st.profile?.birthYear) || 1990);
  const bmr = Math.max(900, Math.round(10 * weight + 6.25 * height - 5 * age + 5));
  const goal = st.diet?.goal || 'performance';
  const adj = goal === 'cut' ? -400 : goal === 'gain' ? 250 : goal === 'performance' ? 100 : 0;
  const ck = Array.isArray(st.diet?.checkins) ? st.diet.checkins.slice(-1)[0] : null;
  const ckAdj = Math.max(-300, Math.min(300, Number(ck?.deltaKcal) || 0));
  const ad = adaptiveTdee(st, weight);
  const base = ad ? ad.tdee : Math.round(bmr * 1.2 + (Number(load) || 0) * 8);
  const kcal = Math.max(1200, Math.round(base + adj + ckAdj));
  const protein = Math.round(weight * (Number(st.diet?.proteinPerKg) || 1.8));
  const fat = Math.round(weight * (Number(st.diet?.fatPerKg) || 0.9));
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { weight, bmr, load: Number(load) || 0, kcal, protein, fat, carbs, goal, tdee: ad?.tdee || null, checkin: ckAdj, source: ad ? 'TDEE adattivo (stima)' : 'BMR + carico (stima)' };
}
function weekRecapText(state, name) {
  const days = Array.from({ length: 7 }, (_, i) => isoDay(i - 6));
  const w = Array.isArray(state?.intervals?.wellness) ? state.intervals.wellness : [];
  const acts = Array.isArray(state?.intervals?.activities) ? state.intervals.activities : [];
  const weekActs = acts.filter((a) => days.includes(String(a.date)));
  const load = weekActs.reduce((s, a) => s + (Number(a.load) || 0), 0);
  const minutes = weekActs.reduce((s, a) => s + (Number(a.movingMin) || 0), 0);
  const sleep = w.filter((x) => days.includes(String(x.date))).map((x) => Number(x.sleepHours)).filter((v) => Number.isFinite(v) && v > 0);
  const sleepAvg = sleep.length ? (sleep.reduce((s, v) => s + v, 0) / sleep.length).toFixed(1) : null;
  const last = w.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).pop() || {};
  return [
    `Ciao ${name || 'Atleta'},`,
    '',
    `Settimana ${days[0]} → ${days[6]}:`,
    `- Attività: ${weekActs.length} (${Math.round(minutes)} min), carico ${Math.round(load)}`,
    sleepAvg ? `- Sonno medio: ${sleepAvg} h` : '',
    last.ctl != null ? `- Fitness ${Math.round(Number(last.ctl))} · Fatica ${Math.round(Number(last.atl))}` : '',
    '',
    'Apri Health Athlete AI Hub per il dettaglio. I numeri Intervals restano Intervals; le stime sono marcate come tali.'
  ].filter((x) => x !== '').join('\n');
}
async function sendRecapEmail(to, subject, text) {
  if (!RESEND_API_KEY) return { ok: false, error: 'RESEND_API_KEY non impostata' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: RECAP_FROM, to: [to], subject, text }),
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) return { ok: false, error: `Resend ${res.status}` };
    return { ok: true };
  } catch (err) { return { ok: false, error: String(err.message || err) }; }
}
async function runNightly() {
  if (!isGraphQLMode()) return { skipped: 'database', synced: 0, errors: 0 };
  const conns = await listIntervalsConnections();
  const out = { synced: 0, errors: 0 };
  for (const conn of conns) {
    try {
      const apiKey = decryptSecret(conn.encryptedSecret);
      if (!apiKey || !conn.athleteRef) continue;
      const data = await syncIntervals(conn.athleteRef, apiKey);
      const st = await getState(conn.userId);
      const merged = await mergeIntervals(st, data);
      await saveState(conn.userId, merged);
      await touchConnection(conn.userId, 'intervals', { status: 'connected', lastSyncAt: data.fetchedAt, lastError: data.errors.length ? data.errors.join('; ') : null });
      await addSyncRun(conn.userId, 'intervals', data.errors.length ? 'partial' : 'ok', { wellness: data.wellness.length, activities: data.activities.length, events: data.events.length }, data.errors.join('; ') || null);
      out.synced += 1;
      if (data.errors.length) out.errors += 1;
    } catch (err) {
      out.errors += 1;
      await touchConnection(conn.userId, 'intervals', { status: 'error', lastError: String(err.message || err) }).catch(() => {});
    }
  }
  return out;
}
async function runWeeklyRecap() {
  if (!isGraphQLMode()) return { skipped: 'database', sent: 0, failed: 0 };
  if (!RESEND_API_KEY) return { skipped: 'resend', sent: 0, failed: 0 };
  const profiles = await listProfiles();
  const out = { sent: 0, failed: 0 };
  for (const p of profiles) {
    if (!p.email) continue;
    try {
      const st = await getState(p.id);
      const r = await sendRecapEmail(p.email, 'Health Athlete AI Hub — recap settimana', weekRecapText(st, p.displayName));
      if (r.ok) out.sent += 1; else out.failed += 1;
    } catch { out.failed += 1; }
  }
  return out;
}
const MCP_SECRET = process.env.MCP_TOKEN_SECRET || process.env.TOKEN_ENCRYPTION_KEY || crypto.randomBytes(32).toString('hex');
function mcpKey() {
  return crypto.createHash('sha256').update(`hah-mcp:${MCP_SECRET}`).digest();
}
function mcpToken(userId) {
  const sig = crypto.createHmac('sha256', mcpKey()).update(String(userId)).digest('base64url');
  return `${userId}.${sig}`;
}
function mcpUserId(token) {
  const [uid, sig] = String(token || '').split('.');
  if (!uid || !sig) return null;
  const expect = crypto.createHmac('sha256', mcpKey()).update(uid).digest('base64url');
  return expect === sig ? uid : null;
}
const MCP_TOOLS = [
  { name: 'get_today', description: 'Riassunto di oggi: wellness, fitness/forma, eventi in calendario, pasti e acqua.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_week', description: 'Wellness, attività ed eventi degli ultimi giorni (1-30).', inputSchema: { type: 'object', properties: { days: { type: 'number', description: 'Giorni indietro (default 7, max 30)' } } } },
  { name: 'get_activities', description: 'Attività recenti con data, durata, distanza, FC, potenza e carico.', inputSchema: { type: 'object', properties: { limit: { type: 'number', description: 'Numero massimo (default 10)' } } } },
  { name: 'get_nutrition', description: 'Pasti e acqua di una data (AAAA-MM-GG, default oggi).', inputSchema: { type: 'object', properties: { date: { type: 'string' } } } },
  { name: 'get_plan', description: 'Eventi e workout pianificati da oggi in avanti.', inputSchema: { type: 'object', properties: { limit: { type: 'number' } } } },
  { name: 'get_week_plan', description: 'Piano contro fatto della settimana corrente: eventi, attività, stato e violazioni delle regole del coach.', inputSchema: { type: 'object', properties: { from: { type: 'string', description: 'Primo giorno AAAA-MM-GG (default oggi)' }, days: { type: 'number', description: 'Giorni (default 7, max 28)' } } } },
  { name: 'get_analysis', description: 'Sintesi delle analisi: curva potenza, potenza critica, W′, VO2max stimato e previsioni gara.', inputSchema: { type: 'object', properties: {} } },
  { name: 'get_strength', description: 'Sessioni di forza recenti, volume e progressione per esercizio.', inputSchema: { type: 'object', properties: { limit: { type: 'number' } } } }
];
async function mcpCall(uid, name, args) {
  const st = await getState(uid);
  const wl = (Array.isArray(st?.intervals?.wellness) ? st.intervals.wellness : []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const acts = Array.isArray(st?.intervals?.activities) ? st.intervals.activities : [];
  const evs = Array.isArray(st?.intervals?.events) ? st.intervals.events : [];
  const today = isoDay(0);
  if (name === 'get_today') {
    const w = wl[wl.length - 1] || {};
    const day = st?.nutrition?.[today] || {};
    return { date: today, wellness: w, events: evs.filter((e) => e.date === today), meals: Array.isArray(day.meals) ? day.meals.length : 0, waterMl: Number(day.waterMl) || 0 };
  }
  if (name === 'get_week') {
    const days = Math.max(1, Math.min(30, Number(args.days) || 7));
    const from = isoDay(-days + 1);
    return { from, to: today, wellness: wl.filter((x) => String(x.date) >= from), activities: acts.filter((a) => String(a.date) >= from), events: evs.filter((e) => String(e.date) >= from) };
  }
  if (name === 'get_activities') {
    const limit = Math.max(1, Math.min(60, Number(args.limit) || 10));
    return { activities: acts.slice(0, limit) };
  }
  if (name === 'get_nutrition') {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(args.date || '')) ? String(args.date) : today;
    return { date, ...(st?.nutrition?.[date] || { meals: [], waterMl: 0 }) };
  }
  if (name === 'get_plan') {
    const limit = Math.max(1, Math.min(60, Number(args.limit) || 10));
    return { events: evs.filter((e) => String(e.date) >= today).slice(0, limit) };
  }
  if (name === 'get_week_plan') {
    const raw = String(args.from || '');
    const from = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : today;
    const days = Math.max(1, Math.min(28, Number(args.days) || 7));
    const to = new Date(new Date(`${from}T12:00:00Z`).getTime() + (days - 1) * 86400000).toISOString().slice(0, 10);
    return {
      from, to,
      comparison: weekPlanVsActual(evs, acts, st.analyses, from, to),
      findings: checkWeek({ events: evs.filter((e) => e.date >= from && e.date <= to), activities: acts, wellness: wl, weightKg: st.profile?.weightKg, proteinPerKg: st.diet?.proteinPerKg }).findings,
      rules: COACH_RULES.map((r) => r.label)
    };
  }
  if (name === 'get_analysis') {
    return analysisSummary(st.analyses);
  }
  if (name === 'get_strength') {
    const limit = Math.max(1, Math.min(60, Number(args.limit) || 10));
    const sessions = (st.strength || []).slice(0, limit);
    return { sessions, progression: strengthProgression(st.strength) };
  }
  const err = new Error(`Strumento MCP sconosciuto: ${name}`);
  err.status = 404;
  throw err;
}
async function mcpHandle(res, msg, uid) {
  const id = msg && msg.id !== undefined ? msg.id : null;
  const method = String(msg?.method || '');
  if (method.startsWith('notifications/')) { res.writeHead(202); res.end(); return; }
  const reply = (result) => sendJson(res, 200, { jsonrpc: '2.0', id, result });
  if (method === 'initialize') {
    return reply({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'health-athlete-ai-hub', version: '0.3.0' } });
  }
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: MCP_TOOLS });
  if (method === 'tools/call') {
    const name = String(msg?.params?.name || '');
    const args = msg?.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {};
    try {
      const out = await mcpCall(uid, name, args);
      return reply({ content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], isError: false });
    } catch (err) {
      return reply({ content: [{ type: 'text', text: String(err.message || err) }], isError: true });
    }
  }
  return sendJson(res, 200, { jsonrpc: '2.0', id, error: { code: -32601, message: `Metodo non supportato: ${method}` } });
}

/** Invia un errore client a Sentry (DSN da env, nessuna dipendenza) se configurato. */
async function forwardSentry(dsn, payload) {
  try {
    const u = new URL(dsn);
    const key = u.username;
    const projectId = u.pathname.replace(/^\/+/, '');
    if (!key || !projectId) return;
    const eventId = crypto.randomBytes(16).toString('hex');
    const res = await fetch(`https://${u.host}/api/${projectId}/store/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${key}, sentry_client=health-athlete-ai-hub/0.4.0` },
      body: JSON.stringify({ event_id: eventId, timestamp: new Date().toISOString(), platform: 'javascript', level: 'error', logger: 'client', message: payload.message, tags: { app: payload.app }, extra: { where: payload.where, stack: payload.stack } }),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) console.error('[sentry]', res.status);
  } catch (err) { console.error('[sentry]', String(err.message || err).slice(0, 120)); }
}

async function handleRequest(req, res) {
  const url = new URL(req.url || '/', appUrlFromReq(req));
  const p = url.pathname;
  const method = req.method || 'GET';
  const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  if (p.startsWith('/api/') && mutating && p !== '/api/cron' && !isSameOriginRequest(req, APP_URL)) {
    return sendError(res, 403, 'origin', 'Richiesta non consentita.');
  }

  if (p === '/api/health') return sendJson(res, 200, { ok: true, app: 'Health Athlete AI Hub', graphql: isGraphQLMode(), version: '0.4.0' });

  if (p === '/api/client-error' && method === 'POST') {
    let body;
    try { body = await readJson(req, 16 * 1024); } catch (err) { return sendError(res, err.status || 400, 'body', 'Corpo non valido.'); }
    const message = String(body.message || 'Errore client').slice(0, 500);
    const where = String(body.where || '').slice(0, 200);
    const stack = String(body.stack || '').slice(0, 2000);
    console.error('[client-error]', message, where);
    const dsn = process.env.SENTRY_DSN || '';
    if (dsn) void forwardSentry(dsn, { message, where, stack, app: 'health-athlete-ai-hub' });
    return sendJson(res, 200, { ok: true, forwarded: !!dsn });
  }

  if (p === '/api/config' && method === 'GET') {
    const databaseReady = isGraphQLMode();
    const encryption = encryptionStatus();
    const adminReady = !!String(process.env.NHOST_GRAPHQL_ADMIN_SECRET || '').trim();
    const authReady = !!AUTH_URL && databaseReady && adminReady && (process.env.NODE_ENV !== 'production' || encryption.configured);
    return sendJson(res, 200, {
      appName: 'Health Athlete AI Hub', authUrl: AUTH_URL && databaseReady ? AUTH_URL : null,
      backendReady: databaseReady || DEMO_ENABLED, authReady, adminReady, demo: DEMO_ENABLED, nhostConfigured: authReady,
      encryption, freeProviders: ['openfoodfacts', 'open-meteo', 'intervals', 'local-coach', 'wellness-project', 'ai-vitals']
    });
  }

  if (p === '/api/auth/callback' && method === 'POST') {
    if (!AUTH_URL) return sendError(res, 503, 'auth_config', 'Nhost Auth non configurato.');
    if (!isGraphQLMode()) return sendError(res, 503, 'graphql', 'Nhost GraphQL non configurato: autenticazione disattivata.');
    if (process.env.NODE_ENV === 'production' && !encryptionStatus().configured) return sendError(res, 503, 'encryption', 'TOKEN_ENCRYPTION_KEY obbligatoria in produzione.');
    const body = await readJson(req, 16 * 1024);
    const code = typeof body.code === 'string' ? body.code : '';
    const codeVerifier = typeof body.codeVerifier === 'string' ? body.codeVerifier : '';
    if (!code || code.length > 2048 || !/^[A-Za-z0-9_-]{43,128}$/.test(codeVerifier)) return sendError(res, 400, 'pkce', 'Codice OAuth o verifier PKCE non valido.');
    let session;
    try { session = authTokens(await requestNhostToken('/token/exchange', { code, codeVerifier })); }
    catch (err) {
      const status = [400, 401, 403].includes(err.status) ? 401 : 502;
      return sendError(res, status, 'oauth_exchange', 'Accesso Google non riuscito. Riprova.');
    }
    if (!session.accessToken || !session.refreshToken) return sendError(res, 502, 'oauth_session', 'Nhost non ha restituito una sessione valida.');
    let authUser;
    try { authUser = await fetchNhostUser(session.accessToken); }
    catch { return sendError(res, 502, 'oauth_verify', 'Verifica della sessione Google non riuscita.'); }
    if (!authUser?.id) return sendError(res, 401, 'oauth_verify', 'Sessione Google non valida.');
    setSessionCookie(res, session);
    return sendJson(res, 200, { ok: true });
  }
  if (p === '/api/auth/logout' && method === 'POST') {
    clearSessionCookie(res);
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/demo-login' && method === 'POST') {
    if (!DEMO_ENABLED) return sendError(res, 403, 'demo_disabled', 'Demo disattivata: abilitala solo in sviluppo locale.');
    const body = await readJson(req);
    const role = ['athlete', 'coach', 'owner'].includes(body.role) ? body.role : 'athlete';
    const user = await demoLogin(role);
    return sendJson(res, 200, { ok: true, accessToken: `demo:${role}`, user });
  }

  if (p === '/mcp' && method === 'POST') {
    const header = String(req.headers.authorization || '');
    const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const token = bearer || String(req.headers['x-api-key'] || '').trim();
    const uid = mcpUserId(token);
    if (!uid) return sendJson(res, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Token MCP non valido.' } });
    const msg = await readJson(req, 256 * 1024);
    return await withGraphQLAdmin(() => mcpHandle(res, msg, uid));
  }
  if (p === '/mcp' && method === 'GET') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }

  if (!p.startsWith('/api/')) return await serveStatic(req, res, p);

  if (p === '/api/cron') {
    if (method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendError(res, 405, 'method', 'Metodo non consentito.');
    }
    if (!isAuthorizedCronRequest(req, process.env.CRON_SECRET)) return sendError(res, 403, 'cron', 'Chiave cron non valida.');
    const nightly = await withGraphQLAdmin(() => runNightly());
    const weekly = url.searchParams.get('weekly') === '1' ? await withGraphQLAdmin(() => runWeeklyRecap()) : null;
    return sendJson(res, 200, { ok: true, nightly, weekly });
  }

  let user = null;
  try { user = await authenticate(req, res); } catch (err) { return sendError(res, err.status || 401, 'auth', err.message || 'Non autenticato'); }
  if (!user) return sendError(res, 401, 'auth', 'Accedi per usare Health Athlete AI Hub.');

  if (p === '/api/me' && method === 'GET') {
    const me = await getMe(user.id);
    return sendJson(res, 200, { ok: true, ...me, encryption: encryptionStatus(), demo: DEMO_ENABLED, mcp: { url: `${appUrlFromReq(req).replace(/\/+$/, '')}/mcp`, token: mcpToken(user.id) } });
  }
  if (p === '/api/profile' && method === 'PATCH') {
    const body = await readJson(req);
    if (body.displayName !== undefined || body.mode !== undefined) await updateProfile(user.id, { displayName: body.displayName, mode: body.mode });
    if (body.profile && typeof body.profile === 'object') {
      const st = await getState(user.id);
      st.profile = { ...(st.profile || {}), ...body.profile };
      await saveState(user.id, st);
    }
    if (body.rules !== undefined) {
      const st = await getState(user.id);
      st.rules = String(body.rules || '').slice(0, 4000);
      await saveState(user.id, st);
      await saveRules(user.id, st.rules);
    }
    return sendJson(res, 200, { ok: true, ...(await getMe(user.id)) });
  }
  if (p === '/api/state' && method === 'GET') return sendJson(res, 200, { ok: true, state: await getState(user.id) });
  if (p === '/api/state' && method === 'PUT') {
    const body = await readJson(req);
    if (!body.state || typeof body.state !== 'object') return sendError(res, 400, 'state', 'Stato non valido');
    await saveState(user.id, body.state);
    return sendJson(res, 200, { ok: true, state: body.state });
  }

  if (p === '/api/connections' && method === 'GET') return sendJson(res, 200, { ok: true, connections: await listConnections(user.id) });

  if (p === '/api/connections/intervals' && method === 'POST') {
    const body = await readJson(req);
    const athleteId = String(body.athleteId || '').trim();
    const apiKey = String(body.apiKey || '').trim();
    if (!athleteId || !apiKey) return sendError(res, 400, 'missing', 'Inserisci Athlete ID e API key di Intervals.icu.');
    if (athleteId.length > 64 || !/^[A-Za-z0-9_.-]+$/.test(athleteId)) return sendError(res, 400, 'bad_athlete', 'Athlete ID non valido.');
    try {
      const data = await syncIntervals(athleteId, apiKey);
      const st = await getState(user.id);
      const merged = await mergeIntervals(st, data);
      await saveState(user.id, merged);
      const conn = await saveConnection(user.id, 'intervals', {
        category: 'training', authType: 'api_key', athleteRef: athleteId,
        encryptedSecret: encryptSecret(apiKey), encryptedToken: null, encryptedRefresh: null,
        scopes: ['wellness', 'activities', 'calendar'], status: 'connected',
        lastSyncAt: data.fetchedAt, lastError: data.errors.length ? data.errors.join('; ') : null
      });
      await addSyncRun(user.id, 'intervals', data.errors.length ? 'partial' : 'ok', { wellness: data.wellness.length, activities: data.activities.length, events: data.events.length }, data.errors.join('; ') || null);
      await audit(user.id, 'connection.sync', 'intervals', conn?.id, { activities: data.activities.length });
      return sendJson(res, 200, { ok: true, connection: conn, state: merged, errors: data.errors });
    } catch (err) {
      const status = err.status === 401 || err.status === 403 ? 400 : 502;
      return sendError(res, status, 'intervals', err.message || 'Sync Intervals.icu non riuscita.');
    }
  }
  if (p === '/api/connections/intervals/sync' && method === 'POST') {
    const conn = await getConnection(user.id, 'intervals');
    if (!conn) return sendError(res, 404, 'not_found', 'Collega prima Intervals.icu.');
    if (conn.demo) return sendJson(res, 200, { ok: true, demo: true, state: await getState(user.id) });
    const apiKey = decryptSecret(conn.encryptedSecret);
    if (!apiKey) return sendError(res, 400, 'secret', 'API key non leggibile: ricollega Intervals.icu.');
    try {
      const data = await syncIntervals(conn.athleteRef, apiKey);
      const st = await getState(user.id);
      const merged = await mergeIntervals(st, data);
      await saveState(user.id, merged);
      await touchConnection(user.id, 'intervals', { status: 'connected', lastSyncAt: data.fetchedAt, lastError: data.errors.length ? data.errors.join('; ') : null });
      await addSyncRun(user.id, 'intervals', data.errors.length ? 'partial' : 'ok', { wellness: data.wellness.length, activities: data.activities.length, events: data.events.length }, data.errors.join('; ') || null);
      return sendJson(res, 200, { ok: true, state: merged, errors: data.errors, fetchedAt: data.fetchedAt });
    } catch (err) {
      await touchConnection(user.id, 'intervals', { status: 'error', lastError: String(err.message || err) });
      return sendError(res, 502, 'intervals', err.message || 'Sync Intervals.icu non riuscita.');
    }
  }
  if (p.startsWith('/api/connections/') && method === 'DELETE') {
    const provider = decodeURIComponent(p.slice('/api/connections/'.length));
    await deleteConnection(user.id, provider);
    await audit(user.id, 'connection.delete', provider, null, null);
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/foods/search' && method === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim();
    const local = q ? FOODS.filter((f) => f.name.toLowerCase().includes(q.toLowerCase())).slice(0, 5).map((f) => ({ name: f.name, brand: 'Libreria interna', barcode: null, kcal: f.kcal, protein: f.p, carbs: f.c, fat: f.f, fiber: f.fiber, sugar: null, sodium: null, saturatedFat: null, caffeine: null, per: '100g', source: 'libreria' })) : [];
    try {
      const data = await foodLookup({ q, barcode: url.searchParams.get('barcode') || '' });
      const merged = [...local, ...(data.foods || []).filter((f) => !local.some((l) => l.name.toLowerCase() === String(f.name).toLowerCase()))];
      return sendJson(res, 200, { ok: true, ...data, foods: merged, local: local.length });
    } catch (err) {
      if (local.length) return sendJson(res, 200, { ok: true, foods: local, source: 'libreria', degraded: String(err.message || err) });
      return sendError(res, 502, 'food', err.message || 'Ricerca cibo non riuscita.');
    }
  }
  if (p === '/api/weather' && method === 'GET') {
    try {
      const data = await weatherLookup(url.searchParams.get('lat'), url.searchParams.get('lon'));
      const st = await getState(user.id);
      st.weather = { ...data, fetchedAt: new Date().toISOString() };
      await saveState(user.id, st);
      return sendJson(res, 200, { ok: true, ...data });
    } catch (err) { return sendError(res, 502, 'weather', err.message || 'Meteo non disponibile.'); }
  }
  if (p === '/api/foods/library' && method === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const foods = q ? FOODS.filter((f) => f.name.toLowerCase().includes(q) || f.group.includes(q)) : FOODS;
    return sendJson(res, 200, { ok: true, foods, source: 'libreria interna (valori medi per 100 g)' });
  }

  if (p === '/api/workouts' && method === 'GET') {
    const st = await getState(user.id);
    return sendJson(res, 200, { ok: true, saved: st.workouts || [], library: workoutLibrary(st.profile || {}), steps: true });
  }
  if (p === '/api/workouts' && method === 'POST') {
    const body = await readJson(req);
    const st = await getState(user.id);
    let workout;
    try { workout = buildWorkout(body, st.profile || {}); }
    catch (err) { return sendError(res, err.status || 400, 'workout', err.message || 'Seduta non valida.'); }
    workout.id = workout.id || crypto.randomUUID();
    workout.createdAt = new Date().toISOString();
    st.workouts = [workout, ...(st.workouts || []).filter((w) => w.id !== workout.id)].slice(0, 60);
    await saveState(user.id, st);
    await audit(user.id, 'workout.save', 'workout', workout.id, { minutes: workout.minutes, load: workout.load });
    return sendJson(res, 200, { ok: true, workout });
  }
  if (p.startsWith('/api/workouts/') && method === 'DELETE') {
    const id = decodeURIComponent(p.slice('/api/workouts/'.length));
    const st = await getState(user.id);
    st.workouts = (st.workouts || []).filter((w) => w.id !== id);
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/plan/push' && method === 'POST') {
    const body = await readJson(req);
    const connector = await getConnection(user.id, 'intervals');
    if (!connector) return sendError(res, 400, 'no_connection', 'Collega Intervals.icu per scrivere in calendario.');
    const apiKey = decryptSecret(connector.encryptedSecret);
    if (!apiKey || !connector.athleteRef) return sendError(res, 400, 'no_key', 'API key Intervals.icu non disponibile: ricollega.');
    const st = await getState(user.id);
    let workout = null;
    if (body.workoutId) workout = (st.workouts || []).find((w) => w.id === body.workoutId) || null;
    try { if (!workout) workout = buildWorkout(body.workout || body, st.profile || {}); }
    catch (err) { return sendError(res, err.status || 400, 'workout', err.message); }
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : isoDay(0);
    if (!body.approved) return sendJson(res, 200, { ok: true, preview: toIntervalsEvent(workout, date, { startTime: body.startTime }), needApproval: true, description: workout.description });
    try {
      const created = await intervalsPushEvent(connector.athleteRef, apiKey, toIntervalsEvent(workout, date, { startTime: body.startTime }));
      st.intervals.events = [...(st.intervals.events || []).filter((e) => String(e.sourceId) !== String(created?.id)), ...(created && created.id ? [{ id: `int-${created.id}`, date, startTime: body.startTime || '', name: workout.name, category: 'WORKOUT', type: workout.type, sportGroup: workout.sportGroup || null, load: workout.load, movingMin: workout.minutes, description: workout.description, source: 'intervals', sourceId: String(created.id) }] : [])];
      await saveState(user.id, st);
      await audit(user.id, 'plan.push', 'event', String(created?.id || ''), { date, name: workout.name });
      return sendJson(res, 200, { ok: true, created: created || null, state: st });
    } catch (err) { return sendError(res, 502, 'intervals', err.message || 'Intervals.icu non ha accettato l’evento.'); }
  }
  if (p === '/api/plan/event' && method === 'POST') {
    const body = await readJson(req);
    const connector = await getConnection(user.id, 'intervals');
    if (!connector) return sendError(res, 400, 'no_connection', 'Collega Intervals.icu per modificare il calendario.');
    const apiKey = decryptSecret(connector.encryptedSecret);
    if (!apiKey || !connector.athleteRef) return sendError(res, 400, 'no_key', 'API key Intervals.icu non disponibile.');
    const category = ['WORKOUT', 'RACE_A', 'RACE_B', 'RACE_C', 'NOTE', 'SICK', 'INJURED', 'HOLIDAY'].includes(String(body.category || '').toUpperCase()) ? String(body.category).toUpperCase() : 'WORKOUT';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : isoDay(0);
    const name = String(body.name || '').slice(0, 120);
    if (!name) return sendError(res, 400, 'name', 'Serve un nome per l’evento.');
    const payload = {
      category, name, type: String(body.type || 'Ride').slice(0, 40),
      start_date_local: body.startTime ? `${date}T${String(body.startTime).slice(0, 5)}:00` : `${date}T00:00:00`,
      moving_time: Math.max(0, Math.round(Number(body.movingMin || 0) * 60)),
      description: String(body.description || '').slice(0, 2000),
      external_id: `hah-${category}-${date}-${name}`.replace(/\s+/g, '-').slice(0, 120)
    };
    try {
      const created = await intervalsPushEvent(connector.athleteRef, apiKey, payload);
      const st = await getState(user.id);
      if (created?.id) {
        st.intervals.events = [...(st.intervals.events || []), { id: `int-${created.id}`, date, startTime: body.startTime || '', name, category, type: payload.type, sportGroup: null, load: Math.round(Number(body.load || 0)), movingMin: Number(body.movingMin || 0), description: payload.description, source: 'intervals', sourceId: String(created.id) }];
        await saveState(user.id, st);
      }
      await audit(user.id, 'calendar.create', 'event', String(created?.id || ''), { category, date });
      return sendJson(res, 200, { ok: true, created: created || null });
    } catch (err) { return sendError(res, 502, 'intervals', err.message || 'Evento rifiutato da Intervals.icu.'); }
  }
  if (p.startsWith('/api/plan/event/') && method === 'DELETE') {
    const eventId = decodeURIComponent(p.slice('/api/plan/event/'.length));
    const connector = await getConnection(user.id, 'intervals');
    if (!connector) return sendError(res, 400, 'no_connection', 'Collega Intervals.icu per modificare il calendario.');
    const apiKey = decryptSecret(connector.encryptedSecret);
    if (!apiKey || !connector.athleteRef) return sendError(res, 400, 'no_key', 'API key Intervals.icu non disponibile.');
    try {
      await intervalsDeleteEvent(connector.athleteRef, apiKey, eventId);
      const st = await getState(user.id);
      st.intervals.events = (st.intervals.events || []).filter((e) => String(e.sourceId) !== String(eventId) && String(e.id) !== `int-${eventId}`);
      await saveState(user.id, st);
      return sendJson(res, 200, { ok: true });
    } catch (err) { return sendError(res, 502, 'intervals', err.message || 'Cancellazione non riuscita.'); }
  }

  if (p === '/api/analyze' && method === 'POST') {
    const body = await readJson(req);
    const activityId = String(body.activityId || '').slice(0, 60);
    if (!activityId) return sendError(res, 400, 'activity', 'Indica l’attività da analizzare.');
    const connector = await getConnection(user.id, 'intervals');
    const apiKey = connector ? decryptSecret(connector.encryptedSecret) : null;
    const st = await getState(user.id);
    const activity = (st.intervals.activities || []).find((a) => String(a.id) === activityId || String(a.sourceId) === activityId) || null;
    if (!connector || !apiKey || !connector.athleteRef) return sendError(res, 400, 'no_connection', 'Per gli stream serve Intervals.icu collegato con la tua API key.');
    let streams;
    try { streams = await intervalsActivityStreams(connector.athleteRef, apiKey, activity?.sourceId || activityId); }
    catch (err) { return sendError(res, err.status === 404 ? 404 : 502, 'streams', err.status === 404 ? 'Stream non disponibili per questa attività.' : (err.message || 'Stream non disponibili.')); }
    const analysis = activityAnalysis(activity || { id: activityId }, streams, st.profile || {});
    st.analyses = [analysis, ...(st.analyses || []).filter((a) => a.activityId !== analysis.activityId)].slice(0, 60);
    await saveState(user.id, st);
    await audit(user.id, 'activity.analyze', 'activity', activityId, { bests: analysis.powerBests.length });
    return sendJson(res, 200, { ok: true, analysis, summary: analysisSummary(st.analyses) });
  }
  if (p === '/api/analysis' && method === 'GET') {
    const st = await getState(user.id);
    return sendJson(res, 200, { ok: true, summary: analysisSummary(st.analyses), sessions: st.analyses || [] });
  }

  if (p === '/api/plan/week' && method === 'GET') {
    const days = Math.max(1, Math.min(28, Number(url.searchParams.get('days')) || 7));
    const raw = String(url.searchParams.get('from') || '');
    const from = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : isoDay(0);
    const start = new Date(`${from}T12:00:00Z`);
    const to = Number.isNaN(start.getTime()) ? from : new Date(start.getTime() + (days - 1) * 86400000).toISOString().slice(0, 10);
    const st = await getState(user.id);
    return sendJson(res, 200, {
      ok: true,
      from, to,
      comparison: weekPlanVsActual(st.intervals.events, st.intervals.activities, st.analyses, from, to),
      check: checkWeek({ events: st.intervals.events.filter((e) => e.date >= from && e.date <= to), activities: st.intervals.activities, wellness: st.intervals.wellness, weightKg: st.profile?.weightKg, proteinPerKg: st.diet?.proteinPerKg }),
      rules: COACH_RULES
    });
  }
  if (p === '/api/plan/propose' && method === 'POST') {
    const body = await readJson(req);
    const st = await getState(user.id);
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(body.from || '')) ? String(body.from) : isoDay(0);
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(body.to || '')) ? String(body.to) : isoDay(6);
    const check = checkWeek({ events: (st.intervals.events || []).filter((e) => e.date >= from && e.date <= to), activities: st.intervals.activities, wellness: st.intervals.wellness, weightKg: st.profile?.weightKg, proteinPerKg: st.diet?.proteinPerKg });
    const proposal = proposeWeek({ events: (st.intervals.events || []).filter((e) => e.date >= from && e.date <= to), findings: check.findings });
    st.coach = { ...(st.coach || {}), proposals: [...((st.coach || {}).proposals || []), { from, to, changes: proposal.changes, createdAt: new Date().toISOString() }].slice(-20) };
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true, findings: check.findings, ...proposal });
  }

  if (p === '/api/gear' && method === 'GET') {
    const st = await getState(user.id);
    return sendJson(res, 200, { ok: true, ...gearStatus(st.gear, st.intervals.activities) });
  }
  if (p === '/api/gear' && method === 'POST') {
    const body = await readJson(req);
    const st = await getState(user.id);
    const item = {
      id: body.id || crypto.randomUUID(),
      name: String(body.name || 'Componente').slice(0, 60),
      kind: ['bike', 'shoes', 'chain', 'tires', 'brakes', 'other'].includes(body.kind) ? body.kind : 'bike',
      match: String(body.match || body.name || '').slice(0, 60),
      serviceEveryKm: Number.isFinite(Number(body.serviceEveryKm)) ? Math.max(0, Number(body.serviceEveryKm)) : null,
      offsetKm: Number.isFinite(Number(body.offsetKm)) ? Math.max(0, Number(body.offsetKm)) : 0,
      sinceServiceKm: Number.isFinite(Number(body.sinceServiceKm)) ? Math.max(0, Number(body.sinceServiceKm)) : 0,
      note: body.note ? String(body.note).slice(0, 200) : null
    };
    st.gear = [item, ...(st.gear || []).filter((g) => g.id !== item.id)].slice(0, 40);
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true, gear: st.gear, ...gearStatus(st.gear, st.intervals.activities) });
  }
  if (p.startsWith('/api/gear/') && method === 'DELETE') {
    const id = decodeURIComponent(p.slice('/api/gear/'.length));
    const st = await getState(user.id);
    st.gear = (st.gear || []).filter((g) => g.id !== id);
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/strength' && method === 'GET') {
    const st = await getState(user.id);
    return sendJson(res, 200, { ok: true, sessions: st.strength || [], progression: strengthProgression(st.strength), exercises: EXERCISES });
  }
  if (p === '/api/strength' && method === 'POST') {
    const body = await readJson(req);
    const st = await getState(user.id);
    const sets = (Array.isArray(body.sets) ? body.sets : []).map(normalizeSet).filter(Boolean);
    if (!sets.length) return sendError(res, 400, 'sets', 'Aggiungi almeno una serie con ripetizioni o durata.');
    const session = {
      id: crypto.randomUUID(),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : isoDay(0),
      name: String(body.name || 'Forza').slice(0, 80),
      sets,
      ...sessionVolume(sets),
      note: body.note ? String(body.note).slice(0, 300) : null,
      source: body.source === 'garmin' ? 'garmin mcp' : 'manuale'
    };
    st.strength = [session, ...(st.strength || [])].slice(0, 200);
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true, session, progression: strengthProgression(st.strength) });
  }
  if (p.startsWith('/api/strength/') && method === 'DELETE') {
    const id = decodeURIComponent(p.slice('/api/strength/'.length));
    const st = await getState(user.id);
    st.strength = (st.strength || []).filter((s) => s.id !== id);
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/nutrition/plan' && method === 'GET') {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(url.searchParams.get('date') || '')) ? String(url.searchParams.get('date')) : isoDay(0);
    const st = await getState(user.id);
    const day = st.nutrition?.[date] || {};
    const meals = Array.isArray(day.meals) ? day.meals : [];
    const intake = {
      kcal: meals.reduce((s, m) => s + (Number(m.kcal) || 0), 0),
      protein: meals.reduce((s, m) => s + (Number(m.protein) || 0), 0),
      carbs: meals.reduce((s, m) => s + (Number(m.carbs) || 0), 0),
      fat: meals.reduce((s, m) => s + (Number(m.fat) || 0), 0),
      meals: meals.length
    };
    const events = (st.intervals.events || []).filter((e) => e.date === date);
    const load = events.reduce((s, e) => s + (Number(e.load) || 0), 0);
    const weight = Number(st.profile?.weightKg) || 75;
    const tg = nutritionTargets(st, weight, load);
    const plan = { date, ...dailyPlan({ targets: tg, weightKg: weight, load, events, intake, goal: st.diet?.goal || 'performance', phase: st.diet?.phase || 'normal' }) };
    return sendJson(res, 200, { ok: true, plan, targets: tg, insights: nutritionInsights({ plan, adherence: adherence(st), weightTrendKg: null, goal: st.diet?.goal || 'performance' }) });
  }
  if (p === '/api/nutrition/race' && method === 'POST') {
    const body = await readJson(req);
    const st = await getState(user.id);
    const strategy = raceStrategy({
      raceDate: /^\d{4}-\d{2}-\d{2}$/.test(String(body.raceDate || '')) ? String(body.raceDate) : null,
      distanceKm: body.distanceKm, durationMin: body.durationMin,
      weightKg: Number(st.profile?.weightKg) || 75, startTime: body.startTime
    });
    return sendJson(res, 200, { ok: true, strategy });
  }
  if (p === '/api/nutrition/adherence' && method === 'GET') {
    const st = await getState(user.id);
    const ad = adherence(st, Math.max(3, Math.min(30, Number(url.searchParams.get('days')) || 7)));
    return sendJson(res, 200, { ok: true, adherence: ad, insights: nutritionInsights({ adherence: ad, goal: st.diet?.goal || 'performance', plan: null, weightTrendKg: null }) });
  }
  if (p === '/api/focus' && method === 'GET') {
    const st = await getState(user.id);
    const done = st.focuses || [];
    return sendJson(res, 200, { ok: true, plans: FOCUS_PLANS.map((plan) => focusProgress(plan, done.filter((d) => d.planId === plan.id).map((d) => d.stepId))) });
  }
  if (p === '/api/focus' && method === 'POST') {
    const body = await readJson(req);
    const plan = FOCUS_PLANS.find((x) => x.id === String(body.planId || ''));
    if (!plan) return sendError(res, 404, 'plan', 'Piano non trovato.');
    const step = plan.steps.find((s) => s.id === String(body.stepId || ''));
    if (!step) return sendError(res, 404, 'step', 'Passo non trovato.');
    const st = await getState(user.id);
    const key = `${plan.id}:${step.id}`;
    const exists = (st.focuses || []).some((d) => `${d.planId}:${d.stepId}` === key);
    st.focuses = exists ? (st.focuses || []).filter((d) => `${d.planId}:${d.stepId}` !== key) : [...(st.focuses || []), { planId: plan.id, stepId: step.id, at: new Date().toISOString() }];
    if (!exists && plan.goal && plan.goal !== st.diet?.goal) st.diet = { ...(st.diet || {}), goal: plan.goal };
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true, done: !exists, plans: FOCUS_PLANS.map((p) => focusProgress(p, (st.focuses || []).filter((d) => d.planId === p.id).map((d) => d.stepId))) });
  }

  if (p === '/api/races' && method === 'GET') {
    const st = await getState(user.id);
    return sendJson(res, 200, { ok: true, races: st.races || [], availability: st.availability || {} });
  }
  if (p === '/api/races' && method === 'POST') {
    const body = await readJson(req);
    const st = await getState(user.id);
    const race = {
      id: body.id || crypto.randomUUID(),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : isoDay(0),
      name: String(body.name || 'Gara').slice(0, 80),
      priority: ['A', 'B', 'C'].includes(String(body.priority || '').toUpperCase()) ? String(body.priority).toUpperCase() : 'C',
      distanceKm: Number.isFinite(Number(body.distanceKm)) ? Number(body.distanceKm) : null,
      durationMin: Number.isFinite(Number(body.durationMin)) ? Number(body.durationMin) : null,
      type: String(body.type || 'Ride').slice(0, 40),
      note: body.note ? String(body.note).slice(0, 200) : null
    };
    st.races = [race, ...(st.races || []).filter((r) => r.id !== race.id)].sort((a, b) => String(a.date).localeCompare(String(b.date))).slice(0, 40);
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true, race, races: st.races });
  }
  if (p.startsWith('/api/races/') && method === 'DELETE') {
    const id = decodeURIComponent(p.slice('/api/races/'.length));
    const st = await getState(user.id);
    st.races = (st.races || []).filter((r) => r.id !== id);
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true });
  }
  if (p === '/api/availability' && method === 'PUT') {
    const body = await readJson(req, 8 * 1024);
    const st = await getState(user.id);
    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    const next = {};
    for (const d of days) {
      const v = body.availability?.[d];
      next[d] = v && typeof v === 'object' ? { available: !!v.available, minutes: Math.max(0, Math.min(600, Number(v.minutes) || 0)) } : { available: true, minutes: 0 };
    }
    st.availability = next;
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true, availability: next });
  }

  if (p === '/api/ai/providers' && method === 'GET') return sendJson(res, 200, { ok: true, providers: await listAiProviders(user.id) });
  if (p === '/api/ai/providers' && method === 'POST') {
    const body = await readJson(req);
    const name = String(body.name || '').trim();
    const kind = String(body.kind || 'openai').trim().toLowerCase();
    if (!name) return sendError(res, 400, 'name', 'Dai un nome al provider.');
    if (!['local', 'openai', 'anthropic', 'google', 'openrouter', 'groq', 'mistral'].includes(kind)) return sendError(res, 400, 'kind', 'Provider non supportato. Il server accetta solo endpoint hosted ufficiali.');
    const apiKey = String(body.apiKey || '').trim();
    const baseUrl = String(body.baseUrl || '').trim();
    const model = String(body.model || '').trim();
    if (kind !== 'local' && !apiKey && !body.keepKey) return sendError(res, 400, 'key', 'Inserisci la API key del provider.');
    if (apiKey.length > 4096 || baseUrl.length > 300 || model.length > 120) return sendError(res, 400, 'provider_input', 'Campo provider troppo lungo.');
    if (baseUrl) {
      try { validateProviderBase(kind, baseUrl); }
      catch (err) { return sendError(res, 400, 'provider_url', err.message || 'URL provider non consentito.'); }
    }
    const provider = await saveAiProvider(user.id, { name: name.slice(0, 60), kind, baseUrl: baseUrl || null, model: model || null, encryptedApiKey: apiKey ? encryptSecret(apiKey) : null });
    await audit(user.id, 'ai.provider.save', 'ai_provider', provider.id, { kind });
    return sendJson(res, 200, { ok: true, provider });
  }
  if (p.startsWith('/api/ai/providers/') && method === 'DELETE') {
    await deleteAiProvider(user.id, decodeURIComponent(p.slice('/api/ai/providers/'.length)));
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/chat/threads' && method === 'GET') return sendJson(res, 200, { ok: true, threads: await listThreads(user.id) });
  if (p === '/api/chat/threads' && method === 'POST') {
    const body = await readJson(req);
    const t = await createThread(user.id, String(body.title || 'Coach').slice(0, 80), body.providerId || null);
    return sendJson(res, 200, { ok: true, thread: t });
  }
  if (p.startsWith('/api/chat/threads/') && p.endsWith('/messages') && method === 'POST') {
    const threadId = p.slice('/api/chat/threads/'.length, -'/messages'.length);
    const body = await readJson(req);
    const content = String(body.content || '').trim();
    if (!content) return sendError(res, 400, 'content', 'Scrivi un messaggio.');
    const threads = await listThreads(user.id);
    const thread = threads.find((t) => t.id === threadId);
    if (!thread) return sendError(res, 404, 'thread', 'Thread non trovato.');
    await addMessage(user.id, threadId, 'user', content.slice(0, 8000));
    const st = await getState(user.id);
    const ctx = buildContext(st, user.displayName);
    let reply;
    try {
      const pid = body.providerId || thread.providerId;
      const provider = pid ? await getAiProvider(user.id, pid) : null;
      if (provider && provider.kind !== 'local') {
        const key = decryptSecret(provider.encryptedApiKey);
        reply = await chatWithProvider(provider, key, [{ role: 'user', content }], ctx);
      } else {
        reply = localCoach(ctx);
      }
    } catch (err) {
      reply = `Coach locale: il provider AI non ha risposto (${err.message || 'errore'}).\n\n${localCoach(ctx)}`;
    }
    await addMessage(user.id, threadId, 'assistant', reply.slice(0, 12000));
    return sendJson(res, 200, { ok: true, reply, messages: await getMessages(user.id, threadId) });
  }
  if (p.startsWith('/api/chat/threads/') && method === 'GET') {
    const threadId = p.slice('/api/chat/threads/'.length);
    const messages = await getMessages(user.id, threadId);
    return sendJson(res, 200, { ok: true, messages });
  }

  if (p === '/api/coach/links' && method === 'GET') return sendJson(res, 200, { ok: true, links: await athleteLinks(user.id) });
  if (p === '/api/coach/invite' && method === 'POST') {
    const r = await createCoachInvite(user.id);
    if (r.existing) return sendJson(res, 200, { ok: true, existing: true, link: r.link });
    await audit(user.id, 'coach.invite', 'link', r.link.id, null);
    return sendJson(res, 200, { ok: true, existing: false, link: { ...r.link, scopes: [] } });
  }
  if (p === '/api/coach/accept' && method === 'POST') {
    const body = await readJson(req);
    const code = String(body.code || '').trim().toUpperCase();
    if (!code) return sendError(res, 400, 'code', 'Inserisci il codice invito.');
    const r = await acceptCoachInvite(user.id, code);
    if (!r) return sendError(res, 404, 'code', 'Codice non valido o scaduto.');
    if (r.error === 'self') return sendError(res, 400, 'self', 'Non puoi essere coach di te stesso.');
    await audit(user.id, 'coach.accept', 'link', r.id, null);
    return sendJson(res, 200, { ok: true, link: r });
  }
  if (p === '/api/coach/roster' && method === 'GET') return sendJson(res, 200, { ok: true, roster: await coachRoster(user.id) });
  if (p.startsWith('/api/coach/consent/') && method === 'POST') {
    const linkId = p.slice('/api/coach/consent/'.length);
    const body = await readJson(req);
    const scopes = (Array.isArray(body.scopes) ? body.scopes : []).filter((s) => ALLOWED_SCOPES.includes(s));
    const c = await updateConsent(user.id, linkId, scopes);
    if (!c) return sendError(res, 404, 'link', 'Consenso non trovato.');
    await audit(user.id, 'coach.consent', 'link', linkId, { scopes });
    return sendJson(res, 200, { ok: true, consent: c });
  }
  if (p.startsWith('/api/coach/revoke/') && method === 'POST') {
    const linkId = p.slice('/api/coach/revoke/'.length);
    const ok = await revokeLink(user.id, linkId);
    if (!ok) return sendError(res, 404, 'link', 'Link non trovato.');
    await audit(user.id, 'coach.revoke', 'link', linkId, null);
    return sendJson(res, 200, { ok: true });
  }
  if (p.startsWith('/api/coach/athlete/') && method === 'GET') {
    const athleteId = p.slice('/api/coach/athlete/'.length);
    const r = await getCoachAthlete(user.id, athleteId);
    if (!r) return sendError(res, 403, 'consent', 'Nessun consenso attivo per questo atleta.');
    return sendJson(res, 200, { ok: true, profile: { displayName: r.profile?.displayName || 'Atleta' }, scopes: r.scopes, state: filteredState(r.state, r.scopes) });
  }

  if (p === '/api/teams' && method === 'GET') return sendJson(res, 200, { ok: true, teams: await myTeams(user.id) });
  if (p === '/api/teams' && method === 'POST') {
    const body = await readJson(req);
    const t = await createTeam(user.id, String(body.name || 'Squadra').slice(0, 60));
    await audit(user.id, 'team.create', 'team', t.id, null);
    return sendJson(res, 200, { ok: true, team: t });
  }
  if (p === '/api/teams/join' && method === 'POST') {
    const body = await readJson(req);
    const code = String(body.code || '').trim().toUpperCase();
    const t = await joinTeam(user.id, code);
    if (!t) return sendError(res, 404, 'code', 'Codice squadra non valido.');
    return sendJson(res, 200, { ok: true, team: t });
  }

  if (p === '/api/export' && method === 'GET') return sendJson(res, 200, { ok: true, export: await exportUser(user.id) });
  if (p === '/api/account' && method === 'DELETE') {
    return sendError(res, 501, 'account_deletion_unavailable', 'Nhost non espone un endpoint documentato per eliminare l’identità Auth. Nessun dato è stato cancellato.');
  }

  return sendError(res, 404, 'not_found', 'Endpoint non trovato.');
}

async function handle(req, res) {
  return withGraphQLContext(() => handleRequest(req, res));
}

async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendError(res, 405, 'method', 'Metodo non consentito.');
  let rel = pathname === '/' ? '/index.html' : pathname;
  let decoded;
  try { decoded = decodeURIComponent(rel); } catch { return sendError(res, 400, 'path', 'Percorso non valido.'); }
  const isAsset = /\.[a-z0-9]+$/i.test(decoded);
  const file = path.resolve(DIST_DIR, '.' + (isAsset ? decoded : '/index.html'));
  if (!(file === DIST_DIR || file.startsWith(DIST_DIR + path.sep))) return sendError(res, 403, 'forbidden', 'Accesso negato.');
  try {
    const data = await fs.readFile(file);
    const ext = path.extname(file).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    try {
      const html = await fs.readFile(path.join(DIST_DIR, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
    } catch {
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><title>Health Athlete AI Hub</title><body style="font-family:system-ui;padding:32px"><h1>Health Athlete AI Hub</h1><p>Build web non trovata. Esegui Run per costruire l\'app.</p></body>');
    }
  }
}

try { await initStore(); }
catch (err) { console.error('[store]', String((err && err.message) || 'Avvio storage fallito.').slice(0, 300)); }

const cronMarks = { nightly: '', weekly: '' };
setInterval(async () => {
  try {
    if (!isGraphQLMode()) return;
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    if (now.getHours() >= 3 && now.getHours() < 5 && cronMarks.nightly !== day) {
      cronMarks.nightly = day;
      const r = await withGraphQLAdmin(() => runNightly());
      console.log('[cron] sync notturno', r.synced, 'ok,', r.errors, 'errori');
    }
    if (now.getDay() === 0 && now.getHours() >= 18 && cronMarks.weekly !== day) {
      cronMarks.weekly = day;
      const r = await withGraphQLAdmin(() => runWeeklyRecap());
      console.log('[cron] recap settimanale', r.sent, 'inviati,', r.failed, 'falliti');
    }
  } catch (err) { console.error('[cron] errore', err.message); }
}, 20 * 60 * 1000);

const server = http.createServer(async (req, res) => {
  applySecurityHeaders(res);
  try { await handle(req, res); }
  catch (err) {
    if (!res.headersSent) sendError(res, err.status || 500, 'server', err.status && err.status < 500 ? String(err.message || 'Errore') : 'Errore interno del server.');
    else { try { res.end(); } catch { /* ignore */ } }
  }
});
server.listen(PORT, '0.0.0.0', () => console.log(`Health Athlete AI Hub in ascolto su :${PORT} (${AUTH_URL ? 'Nhost + Google' : 'demo locale'})`));
