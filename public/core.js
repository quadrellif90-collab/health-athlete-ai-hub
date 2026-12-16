const CFG = {
  supabaseUrl: 'https://yfevncleekmwuxxfvjja.supabase.co',
  supabaseKey: 'sb_publishable_aUuvEDIHaoGFsUqXU_2g-Q_-HFjK7jJ'
};
const LS = {
  state: 'siviglino.state.v1',
  settings: 'siviglino.settings.v1',
  workspace: 'siviglino.workspace.v1'
};
const MEALS = [
  { key: 'colazione', label: 'Colazione' },
  { key: 'pranzo', label: 'Pranzo' },
  { key: 'cena', label: 'Cena' },
  { key: 'spuntino', label: 'Spuntino' }
];
const SPORTS = {
  Bici: { color: '#0e5a44', label: 'Bici' },
  Corsa: { color: '#ff5233', label: 'Corsa' },
  Nuoto: { color: '#2a5fd0', label: 'Nuoto' },
  Forza: { color: '#6b4fa8', label: 'Forza' },
  Cammino: { color: '#a2741a', label: 'Cammino' },
  Altro: { color: '#66747e', label: 'Altro' }
};
const PRESET_FOODS = [
  { name: 'Pasta 80 g', kcal: 280, protein: 10, carbs: 56, fat: 2 },
  { name: 'Riso 80 g', kcal: 280, protein: 6, carbs: 62, fat: 1 },
  { name: 'Pane 60 g', kcal: 150, protein: 5, carbs: 30, fat: 1 },
  { name: 'Uova (2)', kcal: 150, protein: 13, carbs: 1, fat: 10 },
  { name: 'Yogurt greco 170 g', kcal: 100, protein: 17, carbs: 6, fat: 0 },
  { name: 'Pollo 150 g', kcal: 250, protein: 46, carbs: 0, fat: 6 },
  { name: 'Banana', kcal: 90, protein: 1, carbs: 23, fat: 0 },
  { name: 'Mela', kcal: 70, protein: 0, carbs: 18, fat: 0 },
  { name: 'Gel energetico', kcal: 100, protein: 0, carbs: 25, fat: 0 },
  { name: 'Barretta', kcal: 200, protein: 6, carbs: 30, fat: 7 },
  { name: 'Latte 200 ml', kcal: 95, protein: 6, carbs: 10, fat: 4 },
  { name: 'Bresaola 50 g', kcal: 75, protein: 16, carbs: 0, fat: 1 }
];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round1 = (v) => Math.round((Number(v) || 0) * 10) / 10;
const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const nf0 = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 });

function fmtNum(v, digits = 0) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return digits ? nf1.format(n) : nf0.format(Math.round(n));
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2);
}
function pad2(n) { return String(n).padStart(2, '0'); }
function todayStr(d = new Date()) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function parseDate(s) {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
function addDaysStr(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return todayStr(d);
}
function fmtDate(dateStr, opts) {
  const o = opts || { weekday: 'long', day: 'numeric', month: 'long' };
  try { return new Intl.DateTimeFormat('it-IT', o).format(parseDate(dateStr)); }
  catch { return String(dateStr); }
}
function dayShort(dateStr) {
  const s = fmtDate(dateStr, { weekday: 'short' }).replace('.', '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function dayNum(dateStr) { return String(parseDate(dateStr).getDate()); }
function fmtDur(min) {
  if (min === null || min === undefined || !Number.isFinite(Number(min))) return '—';
  const m = Math.round(Number(min));
  if (m < 60) return `${m}′`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}h ${r}′` : `${h}h`;
}
function timeAgo(iso) {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '';
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return 'ora';
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h`;
  return `${Math.floor(s / 86400)} g`;
}

const ICONS = {
  sun: '<circle cx="12" cy="12" r="3.7"/><path d="M12 2.6v2.5M12 18.9v2.5M4.4 4.4l1.8 1.8M17.8 17.8l1.8 1.8M2.6 12h2.5M18.9 12h2.5M4.4 19.6l1.8-1.8M17.8 6.2l1.8-1.8"/>',
  bolt: '<path d="M13 2.5 4.5 14H10l-1 7.5L18.5 10H13l0-7.5Z"/>',
  bowl: '<path d="M4 11.5h16a8 8 0 0 1-16 0Z"/><path d="M8.3 3.5v3M12 2.8v3.7M15.7 3.5v3"/>',
  heart: '<path d="M12 20.5S4.5 16 4.5 9.8A4 4 0 0 1 12 7.4a4 4 0 0 1 7.5 2.4c0 6.2-7.5 10.7-7.5 10.7Z"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 4.9-4.9 2 2-4.9 4.9-2Z"/>',
  settings: '<path d="M4 7h7M17 7h3M4 17h3M13 17h7M4 12h2M12 12h8"/><circle cx="14" cy="7" r="2"/><circle cx="10" cy="17" r="2"/><circle cx="8" cy="12" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  chevL: '<path d="m14.5 6-6 6 6 6"/>',
  chevR: '<path d="m9.5 6 6 6-6 6"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.7-3.4L4 9M4 4v5h5M4 13a8 8 0 0 0 14.7 3.4L20 15M20 20v-5h-5"/>',
  drop: '<path d="M12 3s6.2 6.7 6.2 11.1a6.2 6.2 0 0 1-12.4 0C5.8 9.7 12 3 12 3Z"/>',
  trash: '<path d="M4 7h16M9 7V5h6v2M7 7l1 13h8l1-13M10 11v6M14 11v6"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.2"/><path d="M5 15.5H4.2A2 2 0 0 1 2.2 13.5V5.2a2 2 0 0 1 2-2H12a2 2 0 0 1 2 2V6"/>',
  cloud: '<path d="M7 18.5h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 9.6 4.5 4.5 0 0 0 7 18.5Z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  down: '<path d="M12 4v15M6 13l6 6 6-6"/>'
};
function icon(name, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

function initials(group) {
  return ({ Bici: 'BI', Corsa: 'CO', Nuoto: 'NU', Forza: 'FO', Cammino: 'CA', Altro: 'AL' })[group] || 'AL';
}
function sportGroup(type) {
  const t = String(type || '').toLowerCase();
  if (t.includes('swim')) return 'Nuoto';
  if (t.includes('run') || t.includes('jog')) return 'Corsa';
  if (t.includes('ride') || t.includes('cycl') || t.includes('bike') || t.includes('gravel') || t.includes('mountain')) return 'Bici';
  if (t.includes('weight') || t.includes('strength') || t.includes('workout') || t.includes('fitness')) return 'Forza';
  if (t.includes('walk') || t.includes('hike')) return 'Cammino';
  return 'Altro';
}
function activityLabel(type) {
  const map = {
    Ride: 'Uscita in bici', VirtualRide: 'Rulli', MountainBikeRide: 'MTB', GravelRide: 'Gravel',
    Run: 'Corsa', TrailRun: 'Trail', Swim: 'Nuoto', WeightTraining: 'Forza',
    Walk: 'Cammino', Hike: 'Escursione', Workout: 'Allenamento', TreadmillRun: 'Tapirulan'
  };
  return map[type] || String(type || 'Attività');
}
function eventCategoryLabel(cat) {
  const c = String(cat || '').toUpperCase();
  if (c.startsWith('RACE')) return c === 'RACE_A' ? 'Gara A' : c === 'RACE_B' ? 'Gara B' : c === 'RACE_C' ? 'Gara C' : 'Gara';
  return ({ WORKOUT: 'Allenamento', NOTE: 'Nota', SICK: 'Malattia', HOLIDAY: 'Ferie', INJURED: 'Infortunio', TARGET: 'Obiettivo' })[c] || cat || 'Evento';
}
function isNoteEvent(e) {
  const c = String(e.category || '').toUpperCase();
  return c === 'NOTE' || c === 'SICK' || c === 'HOLIDAY' || c === 'INJURED';
}
function eventPillClass(e) {
  const c = String(e.category || '').toUpperCase();
  if (c.startsWith('RACE')) return 'coral';
  if (isNoteEvent(e)) return 'muted';
  if (c === 'WORKOUT') return 'good';
  return 'gold';
}

// ---------- settings & state ----------
function defaultSettings() {
  let tz = 'Europe/Rome';
  try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Rome'; } catch { /* ignore */ }
  return { athleteId: '', apiKey: '', tz };
}
function loadSettings() {
  try { return { ...defaultSettings(), ...JSON.parse(localStorage.getItem(LS.settings) || '{}') }; }
  catch { return defaultSettings(); }
}
function saveSettings() {
  try { localStorage.setItem(LS.settings, JSON.stringify(settings)); } catch { /* ignore */ }
}
function getWorkspace() {
  let w = null;
  try { w = localStorage.getItem(LS.workspace); } catch { /* ignore */ }
  if (!w) {
    w = uid();
    try { localStorage.setItem(LS.workspace, w); } catch { /* ignore */ }
  }
  return w;
}
function defaultState() {
  return {
    version: 1,
    demo: false,
    updatedAt: null,
    profile: { name: '', sex: 'M', birthYear: 1990, heightCm: 175, weightKg: 75, hrMax: null, ftp: null },
    diet: { goal: 'performance', proteinPerKg: 1.8, fatPerKg: 0.9, waterTargetMl: 2500, notes: '' },
    rules: '',
    nutrition: {},
    body: { measurements: [] },
    foods: [],
    intervals: { fetchedAt: null, timezone: null, profile: null, wellness: [], activities: [], events: [], range: null, errors: [] }
  };
}
function normalizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object' || raw.version !== 1) return base;
  const st = { ...base, ...raw };
  st.profile = { ...base.profile, ...(raw.profile || {}) };
  st.diet = { ...base.diet, ...(raw.diet || {}) };
  st.body = { ...base.body, ...(raw.body || {}) };
  if (!Array.isArray(st.body.measurements)) st.body.measurements = [];
  st.intervals = { ...base.intervals, ...(raw.intervals || {}) };
  ['wellness', 'activities', 'events', 'errors'].forEach((k) => {
    if (!Array.isArray(st.intervals[k])) st.intervals[k] = [];
  });
  st.nutrition = raw.nutrition && typeof raw.nutrition === 'object' && !Array.isArray(raw.nutrition) ? raw.nutrition : {};
  st.foods = Array.isArray(raw.foods) ? raw.foods : [];
  st.rules = typeof raw.rules === 'string' ? raw.rules : '';
  st.demo = !!raw.demo;
  st.version = 1;
  return st;
}
function loadState() {
  try { return normalizeState(JSON.parse(localStorage.getItem(LS.state) || 'null')); }
  catch { return defaultState(); }
}

// ---------- cloud (optional, capability workspace key) ----------
const cloud = { status: 'idle', last: null, error: null, disabled: false };

function isMissingTable(res) {
  const txt = String(res.text || '');
  return res.status === 404 || txt.includes('PGRST205') || txt.includes('Could not find the table') || txt.includes('does not exist');
}
async function cloudRequest(method, path, body, extraHeaders) {
  const ws = getWorkspace();
  const headers = {
    'apikey': CFG.supabaseKey,
    'Authorization': 'Bearer ' + CFG.supabaseKey,
    'x-workspace-key': ws
  };
  if (extraHeaders) Object.assign(headers, extraHeaders);
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${CFG.supabaseUrl}/rest/v1/${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { ok: res.ok, status: res.status, data, text };
}
async function pullCloud() {
  if (cloud.disabled) return;
  const ws = getWorkspace();
  try {
    const res = await cloudRequest('GET', `sc_state?id=eq.${encodeURIComponent(ws)}&select=data,updated_at`);
    if (!res.ok) {
      if (isMissingTable(res)) { cloud.disabled = true; cloud.status = 'off'; cloud.error = 'Tabella cloud non ancora creata.'; }
      else { cloud.status = 'error'; cloud.error = `Supabase ${res.status}.`; }
      if (typeof renderTopbar === 'function') renderTopbar();
      return;
    }
    const row = Array.isArray(res.data) ? res.data[0] : null;
    if (row) {
      const remote = normalizeState(row.data);
      const remoteUpdated = remote.updatedAt || (row.data && row.data.updatedAt) || null;
      const localUpdated = state.updatedAt || null;
      if (remoteUpdated && (!localUpdated || String(remoteUpdated) > String(localUpdated))) {
        state = remote;
        state.updatedAt = remoteUpdated;
        try { localStorage.setItem(LS.state, JSON.stringify(state)); } catch { /* ignore */ }
        if (typeof render === 'function') render();
      } else if (localUpdated && (!remoteUpdated || String(localUpdated) > String(remoteUpdated))) {
        await pushCloud();
      }
      cloud.status = 'ok';
      cloud.last = row.updated_at || remoteUpdated;
      cloud.error = null;
    } else {
      cloud.status = 'ok';
      cloud.last = null;
      await pushCloud();
    }
    if (typeof renderTopbar === 'function') renderTopbar();
  } catch (err) {
    cloud.status = 'error';
    cloud.error = String(err.message || err);
    if (typeof renderTopbar === 'function') renderTopbar();
  }
}
async function pushCloud() {
  if (cloud.disabled) return;
  cloud.status = 'saving';
  if (typeof renderTopbar === 'function') renderTopbar();
  try {
    const res = await cloudRequest(
      'POST',
      'sc_state?on_conflict=id',
      { id: getWorkspace(), data: state, updated_at: new Date().toISOString() },
      { 'Prefer': 'resolution=merge-duplicates,return=minimal' }
    );
    if (!res.ok) {
      if (isMissingTable(res)) { cloud.disabled = true; cloud.status = 'off'; cloud.error = 'Tabella cloud non ancora creata.'; }
      else { cloud.status = 'error'; cloud.error = `Supabase ${res.status}.`; }
      if (typeof renderTopbar === 'function') renderTopbar();
      return;
    }
    cloud.status = 'ok';
    cloud.error = null;
    cloud.last = new Date().toISOString();
    if (typeof renderTopbar === 'function') renderTopbar();
    if (typeof ui !== 'undefined' && ui.tab === 'integrazioni' && typeof render === 'function') render();
  } catch (err) {
    cloud.status = 'error';
    cloud.error = String(err.message || err);
    if (typeof renderTopbar === 'function') renderTopbar();
  }
}
let cloudTimer = null;
function saveState() {
  state.updatedAt = new Date().toISOString();
  try { localStorage.setItem(LS.state, JSON.stringify(state)); }
  catch { if (typeof toast === 'function') toast('Spazio locale pieno: salvataggio non riuscito'); }
  clearTimeout(cloudTimer);
  cloudTimer = setTimeout(() => { pushCloud(); }, 1200);
}

let settings = defaultSettings();
let state = defaultState();

// ---------- calculations ----------
let ctx = {};

function prepare() {
  const today = todayStr();
  const wellnessRaw = Array.isArray(state.intervals && state.intervals.wellness) ? state.intervals.wellness : [];
  const wellness = [...wellnessRaw].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const wByDate = new Map(wellness.map((w) => [w.date, w]));
  const activitiesRaw = Array.isArray(state.intervals && state.intervals.activities) ? state.intervals.activities : [];
  const activities = [...activitiesRaw].sort((a, b) =>
    (String(b.date || '') + String(b.time || '')).localeCompare(String(a.date || '') + String(a.time || ''))
  );
  const eventsRaw = Array.isArray(state.intervals && state.intervals.events) ? state.intervals.events : [];
  const events = [...eventsRaw].sort((a, b) =>
    (String(a.date || '') + String(a.time || '')).localeCompare(String(b.date || '') + String(b.time || ''))
  );
  const aByDate = new Map();
  activities.forEach((a) => {
    if (!aByDate.has(a.date)) aByDate.set(a.date, []);
    aByDate.get(a.date).push(a);
  });
  const eByDate = new Map();
  events.forEach((e) => {
    if (!eByDate.has(e.date)) eByDate.set(e.date, []);
    eByDate.get(e.date).push(e);
  });
  const loadByDate = new Map();
  activities.forEach((a) => loadByDate.set(a.date, (loadByDate.get(a.date) || 0) + (Number(a.load) || 0)));
  const fitness = new Map();
  let ctlModel = 0;
  let atlModel = 0;
  const start = addDaysStr(today, -89);
  for (let d = start; d <= today; d = addDaysStr(d, 1)) {
    const load = loadByDate.get(d) || 0;
    ctlModel += (load - ctlModel) / 42;
    atlModel += (load - atlModel) / 7;
    const w = wByDate.get(d);
    const wc = w && w.ctl != null && Number.isFinite(Number(w.ctl)) ? Number(w.ctl) : null;
    const wa = w && w.atl != null && Number.isFinite(Number(w.atl)) ? Number(w.atl) : null;
    const ctl = wc != null ? wc : ctlModel;
    const atl = wa != null ? wa : atlModel;
    fitness.set(d, { ctl, atl, form: ctl - atl, source: (wc != null || wa != null) ? 'intervals' : 'model' });
  }
  ctx = { today, wellness, wByDate, activities, events, aByDate, eByDate, fitness };
}

function getFitness(date) {
  return (ctx.fitness && ctx.fitness.get(date)) || { ctl: 0, atl: 0, form: 0, source: 'model' };
}
function fitnessSeries(n = 28) {
  const list = [];
  const today = ctx.today || todayStr();
  for (let i = n - 1; i >= 0; i--) {
    const d = addDaysStr(today, -i);
    const f = getFitness(d);
    list.push({ date: d, ctl: f.ctl, atl: f.atl, form: f.form });
  }
  return list;
}
function ramp7(date) {
  const a = getFitness(date);
  const b = getFitness(addDaysStr(date, -7));
  return a.ctl - b.ctl;
}
function dayLoadInfo(date) {
  const acts = (ctx.aByDate && ctx.aByDate.get(date)) || [];
  const evs = (ctx.eByDate && ctx.eByDate.get(date)) || [];
  const actual = acts.reduce((s, a) => s + (Number(a.load) || 0), 0);
  const workouts = evs.filter((e) => !isNoteEvent(e));
  const planned = workouts.reduce((s, e) => s + (Number(e.load) || 0), 0);
  const load = actual > 0 ? actual : planned;
  const movingMin = actual > 0
    ? acts.reduce((s, a) => s + (Number(a.movingMin) || 0), 0)
    : workouts.reduce((s, e) => s + (Number(e.movingMin) || 0), 0);
  return { actual, planned, load, movingMin, isActual: actual > 0, activities: acts, events: evs };
}
function sportTotals(days = 28) {
  const today = ctx.today || todayStr();
  const from = addDaysStr(today, -(days - 1));
  const map = new Map();
  for (const a of ctx.activities) {
    if (a.date < from || a.date > today) continue;
    const g = SPORTS[a.group] ? a.group : 'Altro';
    if (!map.has(g)) map.set(g, { group: g, load: 0, min: 0, km: 0 });
    const x = map.get(g);
    x.load += Number(a.load) || 0;
    x.min += Number(a.movingMin) || 0;
    x.km += Number(a.distanceKm) || 0;
  }
  return [...map.values()]
    .map((x) => ({ ...x, load: Math.round(x.load), min: Math.round(x.min), km: round1(x.km) }))
    .sort((a, b) => b.load - a.load);
}
function weightInfo() {
  const map = new Map();
  (state.intervals.wellness || []).forEach((w) => {
    if (w.weightKg != null && Number.isFinite(Number(w.weightKg))) map.set(w.date, Number(w.weightKg));
  });
  (state.body.measurements || []).forEach((m) => {
    if (m.weightKg != null && Number.isFinite(Number(m.weightKg))) map.set(m.date, Number(m.weightKg));
  });
  const series = [...map.entries()].map(([date, kg]) => ({ date, kg })).sort((a, b) => a.date.localeCompare(b.date));
  const latest = series[series.length - 1] || null;
  const today = (ctx.today || todayStr());
  const prior = [...series].reverse().find((s) => s.date <= addDaysStr(today, -7)) || null;
  const prior28 = [...series].reverse().find((s) => s.date <= addDaysStr(today, -28)) || null;
  return {
    series,
    latest,
    delta7: latest && prior ? round1(latest.kg - prior.kg) : null,
    delta28: latest && prior28 ? round1(latest.kg - prior28.kg) : null,
    weight: latest ? latest.kg : (Number(state.profile && state.profile.weightKg) || null)
  };
}
function currentWeight() {
  const wi = weightInfo();
  return wi.weight != null ? wi.weight : 75;
}
function profileAge() {
  const y = new Date().getFullYear();
  const by = Number(state.profile && state.profile.birthYear) || 1990;
  return clamp(y - by, 10, 100);
}
function computeBMR(weight) {
  const sex = state.profile && state.profile.sex === 'F' ? 'F' : 'M';
  const h = Number(state.profile && state.profile.heightCm) || 175;
  const w = Number(weight) || 75;
  const age = profileAge();
  const bmr = 10 * w + 6.25 * h - 5 * age + (sex === 'F' ? -161 : 5);
  return Math.max(900, Math.round(bmr));
}
function goalAdjust(goal) {
  return ({ cut: -400, maintain: 0, gain: 250, performance: 100 })[goal] ?? 0;
}
function targetsFor(date) {
  const w = (ctx.wByDate && ctx.wByDate.get(date)) || {};
  const info = dayLoadInfo(date);
  const wi = weightInfo();
  const weight = w.weightKg != null && Number.isFinite(Number(w.weightKg))
    ? Number(w.weightKg)
    : (wi.weight != null ? wi.weight : 75);
  const bmr = computeBMR(weight);
  const steps = Number(w.steps) || 0;
  const baseKcal = bmr * 1.2;
  const stepsKcal = steps * 0.04;
  const trainKcal = (info.load || 0) * 8;
  const adj = goalAdjust(state.diet && state.diet.goal);
  const targetKcal = Math.max(1200, Math.round(baseKcal + stepsKcal + trainKcal + adj));
  const pTarget = Math.max(0, Math.round(weight * (Number(state.diet && state.diet.proteinPerKg) || 1.8)));
  const fTarget = Math.max(0, Math.round(weight * (Number(state.diet && state.diet.fatPerKg) || 0.9)));
  const cTarget = Math.max(0, Math.round((targetKcal - pTarget * 4 - fTarget * 9) / 4));
  const baseTarget = Math.max(1200, Math.round(baseKcal + stepsKcal + adj));
  const cBase = Math.max(0, Math.round((baseTarget - pTarget * 4 - fTarget * 9) / 4));
  return {
    kcalTarget: targetKcal,
    proteinTarget: pTarget,
    fatTarget: fTarget,
    carbsTarget: cTarget,
    trainKcal: Math.round(trainKcal),
    extraCarbs: Math.max(0, cTarget - cBase),
    bmr,
    load: info.load,
    steps
  };
}
function nutritionTotals(date) {
  const day = (state.nutrition && state.nutrition[date]) || {};
  const meals = Array.isArray(day.meals) ? day.meals : [];
  let kcal = 0;
  let protein = 0;
  let carbs = 0;
  let fat = 0;
  meals.forEach((m) => {
    kcal += Number(m.kcal) || 0;
    protein += Number(m.protein) || 0;
    carbs += Number(m.carbs) || 0;
    fat += Number(m.fat) || 0;
  });
  return {
    meals,
    count: meals.length,
    waterMl: Number(day.waterMl) || 0,
    kcal: Math.round(kcal),
    protein: Math.round(protein),
    carbs: Math.round(carbs),
    fat: Math.round(fat)
  };
}
function avgBefore(field, date, days = 42) {
  const start = addDaysStr(date, -days);
  let sum = 0;
  let c = 0;
  for (const w of ctx.wellness) {
    if (w.date < date && w.date >= start) {
      const v = Number(w[field]);
      if (Number.isFinite(v) && v > 0) { sum += v; c++; }
    }
  }
  return c ? sum / c : null;
}
function estimateReadiness(w, date) {
  let s = 72;
  const sleep = Number(w.sleepHours);
  if (Number.isFinite(sleep) && sleep > 0) {
    if (sleep >= 7.5) s += 10;
    else if (sleep >= 6.5) s += 4;
    else if (sleep < 6) s -= 18;
    else s -= 6;
  }
  const q = Number(w.sleepQuality);
  if (Number.isFinite(q)) {
    if (q === 1) s += 8;
    else if (q === 2) s += 3;
    else if (q === 3) s -= 5;
    else if (q >= 4) s -= 14;
  }
  const hrv = Number(w.hrv);
  const hrvBase = avgBefore('hrv', date);
  if (Number.isFinite(hrv) && hrv > 0 && hrvBase) {
    const ratio = hrv / hrvBase;
    if (ratio >= 1.03) s += 8;
    else if (ratio <= 0.92) s -= 14;
    else s += (ratio - 1) * 50;
  }
  const rhr = Number(w.restingHr);
  const rhrBase = avgBefore('restingHr', date);
  if (Number.isFinite(rhr) && rhr > 0 && rhrBase) {
    const diff = rhr - rhrBase;
    if (diff >= 5) s -= 14;
    else if (diff <= -3) s += 5;
    else s -= diff * 1.5;
  }
  const fatigue = Number(w.fatigue);
  if (Number.isFinite(fatigue)) {
    if (fatigue === 1) s += 3;
    else if (fatigue === 3) s -= 5;
    else if (fatigue >= 4) s -= 12;
  }
  const soreness = Number(w.soreness);
  if (Number.isFinite(soreness)) {
    if (soreness === 1) s += 3;
    else if (soreness === 3) s -= 5;
    else if (soreness >= 4) s -= 12;
  }
  const stress = Number(w.stress);
  if (Number.isFinite(stress)) {
    if (stress >= 4) s -= 9;
    else if (stress === 3) s -= 4;
  }
  const mood = Number(w.mood);
  if (Number.isFinite(mood)) {
    if (mood >= 4) s -= 6;
    else if (mood === 3) s -= 2;
  }
  const fit = getFitness(date);
  if (fit.form < -15) s -= 8;
  else if (fit.form < -5) s -= 3;
  else if (fit.form > 8) s += 6;
  return clamp(Math.round(s), 15, 98);
}
function readinessInfo(date) {
  const w = (ctx.wByDate && ctx.wByDate.get(date)) || {};
  const raw = Number(w.readiness);
  if (Number.isFinite(raw) && raw >= 20 && raw <= 100) {
    return { score: Math.round(raw), source: 'intervals', raw };
  }
  return { score: estimateReadiness(w, date), source: 'stima', raw: Number.isFinite(raw) ? raw : null };
}
function readinessLabel(score) {
  if (score >= 80) return 'Pronto';
  if (score >= 65) return 'Bene';
  if (score >= 50) return 'Nella media';
  if (score >= 35) return 'Scarico';
  return 'Recupera';
}
function formLabel(form) {
  if (form >= 10) return 'Fresco';
  if (form >= 3) return 'Leggero';
  if (form > -10) return 'Neutro';
  if (form > -20) return 'Carico';
  return 'Molto carico';
}
function hasData() {
  if (state.demo) return true;
  const iv = state.intervals || {};
  if (iv.fetchedAt) return true;
  if ((iv.activities && iv.activities.length) || (iv.wellness && iv.wellness.length)) return true;
  if ((state.body && state.body.measurements && state.body.measurements.length)) return true;
  return Object.values(state.nutrition || {}).some((d) => d && Array.isArray(d.meals) && d.meals.length > 0);
}
function weekStart(dateStr, offsetWeeks = 0) {
  const d = parseDate(dateStr);
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow + offsetWeeks * 7);
  return todayStr(d);
}
function defaultMealForNow() {
  const h = new Date().getHours();
  if (h < 11) return 'colazione';
  if (h < 15) return 'pranzo';
  if (h < 21) return 'cena';
  return 'spuntino';
}
function ensureDay(date) {
  if (!state.nutrition[date]) state.nutrition[date] = { meals: [], waterMl: 0 };
  if (!Array.isArray(state.nutrition[date].meals)) state.nutrition[date].meals = [];
  return state.nutrition[date];
}
function findFood(id) {
  if (!id) return null;
  if (id.startsWith('preset-')) return PRESET_FOODS[Number(id.slice(7))] || null;
  if (id.startsWith('custom-')) return (state.foods || []).find((f) => String(f.id) === id.slice(7)) || null;
  return null;
}
function buildSignals() {
  const list = [];
  const today = (ctx.today || todayStr());
  const w = (ctx.wByDate && ctx.wByDate.get(today)) || {};
  const r = readinessInfo(today);
  const fit = getFitness(today);
  const info = dayLoadInfo(today);
  const t = targetsFor(today);
  const nut = nutritionTotals(today);
  if (!state.intervals.fetchedAt && !state.demo) {
    list.push({ tone: 'neutral', title: 'Dati da sincronizzare', text: 'Collega Intervals.icu per portare allenamenti, sonno e wellness.' });
  }
  if (r.score < 55) list.push({ tone: 'alert', title: 'Recupero', text: `Pronto a ${r.score}/100: oggi meglio scarico o Z2.` });
  else if (r.score >= 80) list.push({ tone: 'good', title: 'Pronto a spingere', text: `Pronto a ${r.score}/100: buon giorno per la qualità.` });
  if (fit.form < -15) list.push({ tone: 'alert', title: 'Forma molto negativa', text: `Forma a ${fmtNum(fit.form, 1)}: il carico è alto, attenzione ad accumulare.` });
  else if (fit.form > 10) list.push({ tone: 'neutral', title: 'Fresco', text: 'Forma positiva: puoi permetterti una seduta di qualità.' });
  const plannedWorkouts = (info.events || []).filter((e) => !isNoteEvent(e));
  if (info.activities && info.activities.length && !plannedWorkouts.length) {
    list.push({ tone: 'good', title: 'Sessione fatta', text: `Oggi hai già registrato ${info.activities.length} attività.` });
  }
  if (nut.count === 0) {
    list.push({ tone: 'neutral', title: 'Diario vuoto', text: 'Ancora niente in diario oggi: inizia da colazione.' });
  } else if (nut.kcal > t.kcalTarget * 1.1) {
    list.push({ tone: 'warn', title: 'Oltre il target', text: `${fmtNum(nut.kcal - t.kcalTarget)} kcal oltre l’obiettivo di oggi.` });
  } else if (nut.kcal > 200 && nut.protein < t.proteinTarget * 0.7) {
    list.push({ tone: 'warn', title: 'Proteine basse', text: `${fmtNum(nut.protein)} g su ${fmtNum(t.proteinTarget)} g: aggiungi una fonte proteica.` });
  }
  const sleep = Number(w.sleepHours);
  if (Number.isFinite(sleep) && sleep > 0 && sleep < 6 && r.score >= 60) {
    list.push({ tone: 'warn', title: 'Poco sonno', text: `${fmtNum(sleep, 1)} h: recupera stanotte.` });
  }
  const wi = weightInfo();
  if (wi.delta7 != null && Math.abs(wi.delta7) > 0.7) {
    list.push({ tone: 'neutral', title: 'Peso', text: `${wi.delta7 > 0 ? '+' : ''}${fmtNum(wi.delta7, 1)} kg in 7 giorni, controlla che sia in linea con la dieta.` });
  }
  if (!list.length) list.push({ tone: 'good', title: 'Tutto in linea', text: 'Nessun segnale da segnalare. Guarda la sessione di oggi e il diario.' });
  return list.slice(0, 4);
}
function coachPromptText() {
  const today = (ctx.today || todayStr());
  const w = (ctx.wByDate && ctx.wByDate.get(today)) || {};
  const r = readinessInfo(today);
  const fit = getFitness(today);
  const info = dayLoadInfo(today);
  const t = targetsFor(today);
  const nut = nutritionTotals(today);
  const wi = weightInfo();
  const recent = (ctx.activities || []).slice(0, 7).map((a) =>
    `${a.date} ${a.name}, ${a.group}${a.load ? `, carico ${fmtNum(a.load)}` : ''}${a.distanceKm ? `, ${fmtNum(a.distanceKm, 1)} km` : ''}`);
  const upcoming = (ctx.events || [])
    .filter((e) => e.date >= today && e.date <= addDaysStr(today, 7))
    .map((e) => `${e.date} ${e.name}, ${eventCategoryLabel(e.category)}${e.load ? `, carico ${fmtNum(e.load)}` : ''}`);
  const todaySession = info.activities.length
    ? info.activities.map((a) => `${a.name} ${fmtNum(a.load)}`).join('; ')
    : ((info.events || []).filter((e) => !isNoteEvent(e)).map((e) => `${e.name} ${fmtNum(e.load || 0)}`).join('; ') || 'riposo');
  return [
    'Sei il mio coach. Questo è il mio stato di oggi da Siviglino Cycling.',
    `Data: ${today} (${fmtDate(today)}).`,
    `Pronto: ${r.score}/100 (${r.source === 'intervals' ? 'Intervals' : 'stima plancia'}). Sonno ${w.sleepHours != null ? fmtNum(w.sleepHours, 1) + ' h' : 'n/d'}, HRV ${w.hrv != null ? fmtNum(w.hrv) + ' ms' : 'n/d'}, FC riposo ${w.restingHr != null ? fmtNum(w.restingHr) + ' bpm' : 'n/d'}.`,
    `Forma: fitness ${fmtNum(fit.ctl, 1)}, fatica ${fmtNum(fit.atl, 1)}, forma ${fit.form > 0 ? '+' : ''}${fmtNum(fit.form, 1)}.`,
    `Sessione di oggi: ${todaySession}.`,
    `Nutrizione: ${fmtNum(nut.kcal)}/${fmtNum(t.kcalTarget)} kcal, P ${fmtNum(nut.protein)}/${fmtNum(t.proteinTarget)} g, C ${fmtNum(nut.carbs)}/${fmtNum(t.carbsTarget)} g, G ${fmtNum(nut.fat)}/${fmtNum(t.fatTarget)} g, acqua ${fmtNum(nut.waterMl)} ml.`,
    `Peso: ${wi.weight != null ? fmtNum(wi.weight, 1) + ' kg' : 'n/d'}${wi.delta7 != null ? ` (${wi.delta7 > 0 ? '+' : ''}${fmtNum(wi.delta7, 1)} kg in 7 g)` : ''}.`,
    `Ultimi allenamenti: ${recent.length ? recent.join('; ') : 'nessuno'}.`,
    `Prossimi 7 giorni: ${upcoming.length ? upcoming.join('; ') : 'niente in calendario'}.`,
    `Regole di coaching: ${(state.rules && state.rules.trim()) || '(nessuna)'}`,
    'Dimmi cosa cambiare oggi e domani, con numeri concreti e senza esagerare.'
  ].join('\n');
}

function normalizeWellness(w) {
  if (!w || typeof w !== 'object') return null;
  const date = String(w.id || w.date || '').slice(0, 10);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return {
    date,
    sleepHours: w.sleepHours != null ? Number(w.sleepHours) : null,
    sleepScore: w.sleepScore != null ? Number(w.sleepScore) : null,
    sleepQuality: w.sleepQuality != null ? Number(w.sleepQuality) : null,
    hrv: w.hrv != null ? Number(w.hrv) : null,
    restingHr: w.restingHr != null ? Number(w.restingHr) : null,
    weightKg: w.weightKg != null ? Number(w.weightKg) : null,
    bodyFatPct: w.bodyFatPct != null ? Number(w.bodyFatPct) : null,
    systolic: w.systolic != null ? Number(w.systolic) : null,
    diastolic: w.diastolic != null ? Number(w.diastolic) : null,
    spo2: w.spo2 != null ? Number(w.spo2) : null,
    steps: w.steps != null ? Number(w.steps) : null,
    stress: w.stress != null ? Number(w.stress) : null,
    mood: w.mood != null ? Number(w.mood) : null,
    fatigue: w.fatigue != null ? Number(w.fatigue) : null,
    soreness: w.soreness != null ? Number(w.soreness) : null,
    motivation: w.motivation != null ? Number(w.motivation) : null,
    injury: w.injury != null ? Number(w.injury) : null,
    readiness: w.readiness != null ? Number(w.readiness) : null,
    ctl: w.ctl != null ? Number(w.ctl) : null,
    atl: w.atl != null ? Number(w.atl) : null,
    rampRate: w.rampRate != null ? Number(w.rampRate) : null,
    notes: w.notes != null ? String(w.notes).slice(0, 500) : null
  };
}
function normalizeActivity(a) {
  if (!a || typeof a !== 'object') return null;
  return {
    id: String(a.id ?? ''),
    date: String(a.date || ''),
    time: String(a.time || ''),
    type: String(a.type || ''),
    group: SPORTS[a.group] ? a.group : 'Altro',
    name: String(a.name || 'Attività').slice(0, 140),
    distanceKm: a.distanceKm != null ? Number(a.distanceKm) : 0,
    movingMin: a.movingMin != null ? Number(a.movingMin) : 0,
    elevationM: a.elevationM != null ? Number(a.elevationM) : null,
    avgHr: a.avgHr != null ? Number(a.avgHr) : null,
    avgPower: a.avgPower != null ? Number(a.avgPower) : null,
    load: a.load != null ? Number(a.load) : 0,
    intensity: a.intensity != null ? Number(a.intensity) : null,
    description: String(a.description || '').slice(0, 600)
  };
}
function normalizeEvent(e) {
  if (!e || typeof e !== 'object') return null;
  return {
    id: String(e.id ?? ''),
    date: String(e.date || ''),
    time: String(e.time || ''),
    name: String(e.name || 'Evento').slice(0, 160),
    category: String(e.category || 'WORKOUT').toUpperCase(),
    type: String(e.type || ''),
    group: SPORTS[e.group] ? e.group : 'Altro',
    description: String(e.description || '').slice(0, 800),
    load: e.load != null ? Number(e.load) : 0,
    movingMin: e.movingMin != null ? Number(e.movingMin) : 0
  };
}
