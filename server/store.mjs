import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { inviteCode, decryptSecret } from './security.mjs';
import { parseTokenBlob } from './mcp-oauth.mjs';
import { graphQLRequest, graphqlEndpoint, isGraphQLAdminContext } from './nhost-graphql.mjs';
import { demoEnabled } from './runtime-config.mjs';
import { DEFAULT_TRAINING_ALERT_PREFERENCES, normalizeTrainingAlertPreferences, normalizePushSubscriptions, normalizePushLast } from './training-alerts.mjs';
import { normalizeWeeklySessionGoal } from './week-insights.mjs';
import { logEvent } from './observability.mjs';
import { normalizeStateVersion, isMissingStateVersionColumn, isUniqueConstraintError, stateConflictError } from './state-cas.mjs';

const DEMO = {
  athlete: '00000000-0000-4000-8000-000000000001',
  coach: '00000000-0000-4000-8000-000000000002',
  owner: '00000000-0000-4000-8000-000000000003'
};

let isGraphQL = false;
let mem = null;
// CAS stato (P1-03): null = non ancora provato, true = colonna version
// presente, false = migrazione/metadata non ancora applicati su Nhost
// (fallback legacy fino al riavvio). Vedi server/state-cas.mjs.
let stateVersionSupport = null;
// Versione letta per utente nella richiesta corrente: saveState la usa come
// atteso CAS senza dover cambiare ogni chiamante getState->saveState.
const stateVersionContext = new AsyncLocalStorage();
export function withStateVersionContext(callback) {
  return stateVersionContext.run(new Map(), callback);
}
function recordStateVersion(userId, version) {
  stateVersionContext.getStore()?.set(String(userId), version);
}
function recordedStateVersion(userId) {
  const store = stateVersionContext.getStore();
  return store?.has(String(userId)) ? store.get(String(userId)) : undefined;
}
const iso = (d = new Date()) => d.toISOString();
const day = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};
const id = () => crypto.randomUUID();
const rnd = (i, salt = 1) => {
  const x = Math.sin((i + 1) * 12.9898 * salt) * 43758.5453;
  return x - Math.floor(x);
};
const round1 = (v) => Math.round(Number(v) * 10) / 10;
const rows = (data, key) => Array.isArray(data?.[key]) ? data[key] : [];

export function isGraphQLMode() { return isGraphQL; }

function defaultState() {
  return {
    profile: { name: '', sex: null, birthYear: null, heightCm: null, weightKg: null, hrMax: null, ftp: null, lthr: null, thresholdPaceSecPerKm: null, lt1Watts: null, timezone: null },
    diet: { goal: 'performance', proteinPerKg: 1.8, fatPerKg: 0.9, waterTargetMl: 2500, phase: 'normal', dietStyle: 'onnivoro', caffeinePerDayMg: 0, weeklyWeighIns: 4 },
    rules: '', nutrition: {}, body: { measurements: [] }, foods: [], recipes: [], savedMeals: [], checkins: [],
    intervals: { fetchedAt: null, wellness: [], activities: [], events: [] },
    preferences: { units: 'metric', weekStart: 'monday', weeklySessionGoal: null, trainingAlerts: { ...DEFAULT_TRAINING_ALERT_PREFERENCES } }, workouts: [], analyses: [], gear: [], strength: [],
    races: [], focuses: [], weather: null, availability: {}, coach: { customRules: [], proposals: [] },
    trainingAlerts: { weeklyRecap: null, monthlyRecap: null, diaryReminder: null, deliveries: [], pushSubscriptions: [], pushLast: null }, records: []
  };
}

function clampInt(v, a, b) { return Math.max(a, Math.min(b, Math.round(Number(v) || a))); }
function demoState() {
  const st = defaultState();
  st.profile = { name: 'Siviglino', sex: 'M', birthYear: 1988, heightCm: 178, weightKg: 75, hrMax: 188, ftp: 285 };
  st.diet = { goal: 'performance', proteinPerKg: 1.9, fatPerKg: 0.9, waterTargetMl: 2800 };
  st.rules = 'Domenica uscita lunga in Z2. Mai due giorni duri di fila. Mercoledì qualità: soglia o intervalli. Venerdì facile o riposo se la forma è sotto -10.';
  const wellness = [];
  const activities = [];
  for (let i = 13; i >= 0; i--) {
    const d = day(-i);
    const dow = new Date(d + 'T12:00:00').getDay();
    let load = 0; let type = 'Ride'; let name = 'Recupero Z1'; let distanceKm = 28; let movingMin = 60; let elevationM = 180; let avgHr = 126; let avgPower = 145;
    if (i > 0) {
      if (dow === 0) { load = 112; name = 'Lungo Z2'; distanceKm = 76; movingMin = 190; elevationM = 520; avgHr = 131; avgPower = 168; }
      else if (dow === 3) { load = 82; name = 'Soglia 3 × 10'; distanceKm = 42; movingMin = 84; elevationM = 140; avgHr = 154; avgPower = 222; }
      else if (dow === 6) { load = 48; type = 'Run'; name = 'Corsa facile'; distanceKm = 9; movingMin = 48; elevationM = 70; avgHr = 144; avgPower = null; }
      else if (dow === 2 || dow === 4) { load = 30; name = 'Recupero Z1'; distanceKm = 22; movingMin = 48; elevationM = 90; avgHr = 118; avgPower = 126; }
      else { load = 0; name = ''; }
    }
    const ctl = 44 + i * 0.16; const atl = 46 + Math.sin(i / 2) * 5;
    wellness.push({ date: d, sleepHours: round1(7.1 + (rnd(i, 11) - 0.5) * 1.4), sleepQuality: rnd(i, 12) < 0.32 ? 1 : rnd(i, 12) < 0.62 ? 2 : rnd(i, 12) < 0.85 ? 3 : 4, hrv: Math.round(61 + (rnd(i, 13) - 0.5) * 13), restingHr: Math.round(49 + (rnd(i, 14) - 0.5) * 5), weightKg: round1(75.6 - i * 0.015 + (rnd(i, 15) - 0.5) * 0.25), steps: 6800 + Math.round(rnd(i, 16) * 5200), ctl: round1(ctl), atl: round1(atl), readiness: null, fatigue: clampInt(1 + Math.round(rnd(i, 17) * 2), 1, 4), soreness: clampInt(1 + Math.round(rnd(i, 18) * 2), 1, 4), stress: 1 + Math.round(rnd(i, 19) * 2), mood: 1, notes: null, source: 'demo' });
    if (load > 0 && i > 0) activities.push({ id: 'demo-a-' + i, date: d, time: dow === 0 ? '08:30' : '07:30', type, sportGroup: type === 'Run' ? 'Corsa' : 'Bici', name, distanceKm, movingMin, elevationM, avgHr, avgPower, load, description: '', source: 'demo', sourceId: 'demo-' + i });
  }
  st.intervals = { fetchedAt: iso(), wellness, activities, events: [
    { id: 'demo-e-1', date: day(0), startTime: '18:00', name: 'Soglia 3 × 10', category: 'WORKOUT', type: 'Ride', load: 82, movingMin: 80, description: 'Riscaldamento 20′, 3 × 10′ a soglia con 5′ recupero.', source: 'demo', sourceId: 'demo-e-1' },
    { id: 'demo-e-2', date: day(2), startTime: '08:30', name: 'Lungo Z2', category: 'WORKOUT', type: 'Ride', load: 115, movingMin: 180, description: '3 ore in Z2, cadenza 85–90.', source: 'demo', sourceId: 'demo-e-2' },
    { id: 'demo-e-3', date: day(4), startTime: '18:30', name: 'Forza, gambe', category: 'WORKOUT', type: 'WeightTraining', load: 38, movingMin: 50, description: 'Squat, affondi, hip thrust, core. Serie 4 × 6.', source: 'demo', sourceId: 'demo-e-3' }
  ] };
  st.nutrition[day(0)] = { meals: [
    { id: 'dm1', meal: 'colazione', name: 'Yogurt greco 170 g', kcal: 100, protein: 17, carbs: 6, fat: 0 },
    { id: 'dm2', meal: 'colazione', name: 'Banana', kcal: 90, protein: 1, carbs: 23, fat: 0 },
    { id: 'dm3', meal: 'pranzo', name: 'Pasta 80 g', kcal: 280, protein: 10, carbs: 56, fat: 2 },
    { id: 'dm4', meal: 'pranzo', name: 'Pollo 150 g', kcal: 250, protein: 46, carbs: 0, fat: 6 }
  ], waterMl: 1500 };
  st.body.measurements = [{ id: 'dbm1', date: day(0), weightKg: round1(75.6 - 13 * 0.015), waistCm: 82, chestCm: 98, hipsCm: 95, notes: 'mattino, a digiuno' }];
  return st;
}

function seedMemory() {
  mem = { profiles: new Map(), states: new Map(), stateVersions: new Map(), connections: new Map(), links: new Map(), consents: new Map(), teams: new Map(), members: [], ai: new Map(), threads: new Map(), analysisNotes: new Map(), weekNotes: new Map(), weekTags: new Map(), messages: [], audit: [] };
  mem.profiles.set(DEMO.athlete, { id: DEMO.athlete, email: 'atleta@demo.local', displayName: 'Siviglino', mode: 'coach', locale: 'it' });
  mem.profiles.set(DEMO.coach, { id: DEMO.coach, email: 'coach@demo.local', displayName: 'Coach Elena', mode: 'coach', locale: 'it' });
  mem.profiles.set(DEMO.owner, { id: DEMO.owner, email: 'owner@demo.local', displayName: 'Riso Cycling Lab', mode: 'team', locale: 'it' });
  mem.states.set(DEMO.athlete, demoState()); mem.states.set(DEMO.coach, defaultState()); mem.states.set(DEMO.owner, defaultState());
  for (const uid of Object.values(DEMO)) mem.stateVersions.set(uid, 1);
  const linkId = 'link-demo-1';
  mem.links.set(linkId, { id: linkId, coachId: DEMO.coach, athleteId: DEMO.athlete, status: 'active', inviteCode: null, createdAt: iso(), acceptedAt: iso(), revokedAt: null });
  mem.consents.set(linkId, { linkId, scopes: [] });
  const teamId = 'team-demo-1';
  mem.teams.set(teamId, { id: teamId, name: 'Riso Cycling Lab', ownerId: DEMO.owner, inviteCode: 'DEMO2026', createdAt: iso() });
  mem.members.push({ teamId, userId: DEMO.owner, role: 'owner' }, { teamId, userId: DEMO.coach, role: 'coach' }, { teamId, userId: DEMO.athlete, role: 'athlete' });
  mem.connections.set(`${DEMO.athlete}:intervals`, { id: 'conn-demo-1', userId: DEMO.athlete, provider: 'intervals', category: 'training', authType: 'api_key', athleteRef: 'demo', encryptedSecret: null, encryptedToken: null, encryptedRefresh: null, scopes: ['WELLNESS_WRITE', 'ACTIVITIES_READ', 'CALENDAR_WRITE'], status: 'connected', lastSyncAt: iso(), lastError: null, demo: true });
  mem.ai.set('ai-demo-local', { id: 'ai-demo-local', userId: DEMO.athlete, name: 'Coach locale', kind: 'local', baseUrl: null, model: 'rules', encryptedApiKey: null });
}

export async function initStore() {
  stateVersionSupport = null;
  if (graphqlEndpoint()) {
    isGraphQL = true;
    mem = null;
    logEvent('info', 'store-graphql-configurato');
    return;
  }
  if (demoEnabled()) {
    seedMemory();
    logEvent('info', 'store-demo-locale');
    return;
  }
  isGraphQL = false;
  mem = null;
  logEvent('warn', 'store-non-configurato', { message: 'Nhost GraphQL non configurato; API dati disattivate.' });
}

function requireMem() {
  if (!mem) throw new Error('Memoria demo non attiva; configura Nhost GraphQL.');
  return mem;
}
function requireGraphQL() {
  if (!isGraphQL) throw new Error('Nhost GraphQL non configurato.');
}
function mapProfile(row) { return { id: row.id, email: row.email, displayName: row.display_name, mode: row.mode, locale: row.locale }; }
function mapConnection(x) {
  return { id: x.id, provider: x.provider, category: x.category, authType: x.auth_type, athleteRef: x.athlete_ref, encryptedSecret: x.encrypted_secret, encryptedToken: x.encrypted_token, encryptedRefresh: x.encrypted_refresh, scopes: x.scopes || [], status: x.status, lastSyncAt: x.last_sync_at, lastError: x.last_error };
}
function publicConnection(c) {
  return { id: c.id, provider: c.provider, category: c.category, authType: c.authType, athleteRef: c.athleteRef, scopes: c.scopes || [], status: c.status, lastSyncAt: c.lastSyncAt, lastError: c.lastError, demo: !!c.demo };
}
function mapLink(x) {
  return { id: x.id, coachId: x.coach_id, athleteId: x.athlete_id, status: x.status, inviteCode: x.invite_code, createdAt: x.created_at, acceptedAt: x.accepted_at, revokedAt: x.revoked_at };
}

export async function upsertProfile(user) {
  const userId = String(user.id); const email = user.email || null; const name = user.displayName || user.name || email || 'Atleta';
  if (!isGraphQL) {
    const m = requireMem(); const old = m.profiles.get(userId);
    const p = old ? { ...old, email: email || old.email, displayName: name || old.displayName } : { id: userId, email, displayName: name, mode: 'solo', locale: 'it' };
    m.profiles.set(userId, p); if (!m.states.has(userId)) { m.states.set(userId, defaultState()); m.stateVersions.set(userId, 1); } return p;
  }
  requireGraphQL();
  const data = await graphQLRequest(`mutation($object: profiles_insert_input!) { insert_profiles_one(object: $object, on_conflict: {constraint: profiles_pkey, update_columns: [email, display_name]}) { id email display_name mode locale } }`, { object: { email, display_name: name } });
  return mapProfile(data.insert_profiles_one);
}

export function withDefaults(data) {
  const base = defaultState();
  if (!data || typeof data !== 'object') return base;
  const out = { ...base, ...data };
  out.profile = { ...base.profile, ...(data.profile || {}) }; out.diet = { ...base.diet, ...(data.diet || {}) };
  out.body = { ...base.body, ...(data.body || {}) }; out.intervals = { ...base.intervals, ...(data.intervals || {}) };
  out.preferences = { ...base.preferences, ...(data.preferences || {}) };
  out.preferences.trainingAlerts = normalizeTrainingAlertPreferences(data.preferences?.trainingAlerts);
  out.preferences.weeklySessionGoal = normalizeWeeklySessionGoal(data.preferences?.weeklySessionGoal);
  out.coach = { ...base.coach, ...(data.coach || {}) };
  const storedAlerts = data.trainingAlerts && typeof data.trainingAlerts === 'object' ? data.trainingAlerts : {};
  const recapRecord = (value, periodPattern) => value && typeof value === 'object'
    && periodPattern.test(String(value.period || ''))
    && ['sending', 'sent', 'simulated', 'failed'].includes(value.status)
    && typeof value.attemptedAt === 'string'
    ? { period: value.period, status: value.status, attemptedAt: value.attemptedAt }
    : null;
  out.trainingAlerts = {
    weeklyRecap: recapRecord(storedAlerts.weeklyRecap, /^\d{4}-\d{2}-\d{2}$/),
    monthlyRecap: recapRecord(storedAlerts.monthlyRecap, /^\d{4}-\d{2}$/),
    diaryReminder: recapRecord(storedAlerts.diaryReminder, /^\d{4}-\d{2}-\d{2}$/),
    deliveries: Array.isArray(storedAlerts.deliveries) ? storedAlerts.deliveries
      .filter((item) => item && typeof item.key === 'string' && item.key.length <= 120
        && ['sending', 'sent', 'simulated', 'failed'].includes(item.status) && typeof item.attemptedAt === 'string')
      .slice(-60) : [],
    pushSubscriptions: normalizePushSubscriptions(storedAlerts.pushSubscriptions),
    pushLast: normalizePushLast(storedAlerts.pushLast)
  };
  out.nutrition = data.nutrition && typeof data.nutrition === 'object' ? data.nutrition : {};
  for (const key of ['workouts', 'analyses', 'gear', 'strength', 'races', 'focuses', 'recipes', 'savedMeals', 'foods', 'checkins', 'records']) if (!Array.isArray(out[key])) out[key] = [];
  return out;
}

/**
 * Stato + versione CAS. `version` è un intero >= 1, 0 se la riga non esiste
 * ancora, null nel percorso legacy (migrazione/metadata CAS non ancora
 * applicati su Nhost: comportamento attuale, nessun controllo).
 */
export async function getStateWithVersion(userId) {
  if (!isGraphQL) {
    const m = requireMem();
    const version = m.states.has(userId) ? (normalizeStateVersion(m.stateVersions.get(userId)) ?? 1) : 0;
    recordStateVersion(userId, version);
    return { state: withDefaults(m.states.get(userId)), version };
  }
  if (stateVersionSupport !== false) {
    try {
      const data = await graphQLRequest('query($userId: uuid!) { user_state(where: {user_id: {_eq: $userId}}, limit: 1) { data version } }', { userId });
      stateVersionSupport = true;
      const row = rows(data, 'user_state')[0];
      const version = row ? (normalizeStateVersion(row.version) ?? 1) : 0;
      recordStateVersion(userId, version);
      return { state: withDefaults(row?.data), version };
    } catch (err) {
      // Fallback totale: qualunque errore sulla query con `version` (colonna o
      // metadata non applicati, permessi, formato messaggio ignoto) ripiega
      // sulla query legacy; se anche quella fallisce, l'errore vero emerge lì.
      stateVersionSupport = false;
      logEvent('warn', 'state-cas-non-attivo', { message: 'Query user_state.version fallita: fallback legacy finché migrazione e metadata CAS non sono applicati su Nhost e il server riavviato.', cause: (err.graphqlMessages || []).join(' | ').slice(0, 300) || String(err.message || err) });
    }
  }
  const data = await graphQLRequest('query($userId: uuid!) { user_state(where: {user_id: {_eq: $userId}}, limit: 1) { data } }', { userId });
  recordStateVersion(userId, null);
  return { state: withDefaults(rows(data, 'user_state')[0]?.data), version: null };
}

export async function getState(userId) {
  return (await getStateWithVersion(userId)).state;
}

async function saveStateLegacy(userId, next) {
  // In contesto admin i preset Hasura del ruolo user non riempiono user_id (PK senza
  // default): va passato esplicito. Nel contesto utente resta il preset.
  const object = isGraphQLAdminContext() ? { user_id: userId, data: next } : { data: next };
  await graphQLRequest(`mutation($object: user_state_insert_input!) { insert_user_state_one(object: $object, on_conflict: {constraint: user_state_pkey, update_columns: [data]}) { user_id } }`, { object });
  recordStateVersion(userId, null);
  return null;
}

/**
 * Salva lo stato con CAS se la versione è disponibile.
 * - `options.expectedVersion` esplicito (mutateState, PUT con versione
 *   client) o versione registrata dall'ultima lettura nella richiesta:
 *   scrittura condizionata, conflitto = errore 409 senza scrivere nulla.
 * - Nessun atteso noto: update con `_inc version` (o insert a 1), così anche
 *   le scritture senza lettura precedente fanno avanzare la versione e le
 *   altre sessioni CAS rilevano il cambiamento.
 * - Colonna/metadata assenti: fallback legacy (upsert attuale), dichiarato
 *   nei log; si attiva da solo dopo applicazione su Nhost + riavvio.
 * Ritorna la nuova versione, o null nel percorso legacy.
 */
export async function saveState(userId, data, options = {}) {
  const next = withDefaults(data);
  const expected = options.expectedVersion !== undefined
    ? normalizeStateVersion(options.expectedVersion)
    : recordedStateVersion(userId);
  if (!isGraphQL) {
    const m = requireMem();
    const current = m.states.has(userId) ? (normalizeStateVersion(m.stateVersions.get(userId)) ?? 1) : 0;
    if (typeof expected === 'number' && expected !== current) throw stateConflictError();
    const version = current + 1;
    m.states.set(userId, next);
    m.stateVersions.set(userId, version);
    recordStateVersion(userId, version);
    return version;
  }
  if (expected === null || stateVersionSupport === false) return saveStateLegacy(userId, next);
  try {
    if (typeof expected === 'number' && expected > 0) {
      const result = await graphQLRequest(
        'mutation($userId: uuid!, $expected: bigint!, $set: user_state_set_input!) { update_user_state(where: {user_id: {_eq: $userId}, version: {_eq: $expected}}, _set: $set) { affected_rows } }',
        { userId, expected, set: { data: next, version: expected + 1, updated_at: iso() } }
      );
      if (Number(result.update_user_state?.affected_rows || 0) === 0) throw stateConflictError();
      stateVersionSupport = true;
      recordStateVersion(userId, expected + 1);
      return expected + 1;
    }
    if (expected === 0) {
      const object = isGraphQLAdminContext() ? { user_id: userId, data: next, version: 1 } : { data: next, version: 1 };
      try {
        await graphQLRequest('mutation($object: user_state_insert_input!) { insert_user_state_one(object: $object) { user_id version } }', { object });
      } catch (err) {
        if (isUniqueConstraintError(err)) throw stateConflictError();
        throw err;
      }
      stateVersionSupport = true;
      recordStateVersion(userId, 1);
      return 1;
    }
    // Nessun atteso: bump atomico, insert se la riga non esiste ancora.
    const bumped = await graphQLRequest(
      'mutation($userId: uuid!, $set: user_state_set_input!) { update_user_state(where: {user_id: {_eq: $userId}}, _set: $set, _inc: {version: 1}) { affected_rows returning { version } } }',
      { userId, set: { data: next, updated_at: iso() } }
    );
    if (Number(bumped.update_user_state?.affected_rows || 0) > 0) {
      stateVersionSupport = true;
      const version = normalizeStateVersion(rows(bumped.update_user_state, 'returning')[0]?.version);
      recordStateVersion(userId, version);
      return version;
    }
    const object = isGraphQLAdminContext() ? { user_id: userId, data: next, version: 1 } : { data: next, version: 1 };
    try {
      await graphQLRequest('mutation($object: user_state_insert_input!) { insert_user_state_one(object: $object) { user_id version } }', { object });
      stateVersionSupport = true;
      recordStateVersion(userId, 1);
      return 1;
    } catch (err) {
      if (!isUniqueConstraintError(err)) throw err;
      // Riga creata in concorrenza tra update e insert: riprova il bump una volta.
      const retry = await graphQLRequest(
        'mutation($userId: uuid!, $set: user_state_set_input!) { update_user_state(where: {user_id: {_eq: $userId}}, _set: $set, _inc: {version: 1}) { affected_rows returning { version } } }',
        { userId, set: { data: next, updated_at: iso() } }
      );
      if (Number(retry.update_user_state?.affected_rows || 0) === 0) throw stateConflictError();
      stateVersionSupport = true;
      const version = normalizeStateVersion(rows(retry.update_user_state, 'returning')[0]?.version);
      recordStateVersion(userId, version);
      return version;
    }
  } catch (err) {
    if (err?.code === 'state_conflict') throw err;
    // Fallback totale come in lettura: mai 502 per CAS non ancora applicato.
    // Se anche la scrittura legacy fallisce, riemerge l'errore legacy vero.
    stateVersionSupport = false;
    logEvent('warn', 'state-cas-non-attivo', { message: 'Scrittura CAS fallita: fallback legacy finché migrazione e metadata CAS non sono applicati su Nhost e il server riavviato.', cause: (err.graphqlMessages || []).join(' | ').slice(0, 300) || String(err.message || err) });
    return saveStateLegacy(userId, next);
  }
}

export async function listAnalysisNotes(userId, activityIds = null) {
  const ids = Array.isArray(activityIds) ? [...new Set(activityIds.map((activityId) => String(activityId)))] : null;
  if (ids?.length === 0) return {};
  if (!isGraphQL) {
    const allowed = ids ? new Set(ids) : null;
    const notes = [...requireMem().analysisNotes.values()]
      .filter((entry) => entry.userId === userId && (!allowed || allowed.has(entry.activityId)));
    return Object.fromEntries(notes.map((entry) => [entry.activityId, entry.note]));
  }

  try {
    const data = ids
      ? await graphQLRequest('query($userId: uuid!, $activityIds: [String!]!) { analysis_notes(where: {user_id: {_eq: $userId}, activity_id: {_in: $activityIds}}) { activity_id note } }', { userId, activityIds: ids })
      : await graphQLRequest('query($userId: uuid!) { analysis_notes(where: {user_id: {_eq: $userId}}, order_by: {activity_id: asc}) { activity_id note } }', { userId });
    return Object.fromEntries(rows(data, 'analysis_notes').map((entry) => [entry.activity_id, entry.note]));
  } catch (err) {
    // Tabella/metadata non ancora applicati su Nhost: le analisi si caricano
    // senza note personali, mai 502. Causa sanitizzata nei log.
    logEvent('warn', 'analysis-notes-non-disponibili', { cause: (err.graphqlMessages || []).join(' | ').slice(0, 300) || String(err.message || err) });
    return {};
  }
}

export async function saveAnalysisNote(userId, activityId, note) {
  if (!isGraphQL) {
    const key = `${userId}\u0000${activityId}`;
    requireMem().analysisNotes.set(key, { userId, activityId, note });
    return { activityId, note };
  }
  const data = await graphQLRequest(`mutation($object: analysis_notes_insert_input!) { insert_analysis_notes_one(object: $object, on_conflict: {constraint: analysis_notes_pkey, update_columns: [note]}) { activity_id note } }`, {
    object: { activity_id: activityId, note }
  });
  const saved = data.insert_analysis_notes_one;
  return { activityId: saved.activity_id, note: saved.note };
}

export async function deleteAnalysisNote(userId, activityId) {
  if (!isGraphQL) { requireMem().analysisNotes.delete(`${userId}\u0000${activityId}`); return; }
  await graphQLRequest('mutation($userId: uuid!, $activityId: String!) { delete_analysis_notes(where: {user_id: {_eq: $userId}, activity_id: {_eq: $activityId}}) { affected_rows } }', { userId, activityId });
}

export async function listWeekNotes(userId, periodStarts = null) {
  const periods = Array.isArray(periodStarts) ? [...new Set(periodStarts.map((period) => String(period)))] : null;
  if (periods?.length === 0) return {};
  if (!isGraphQL) {
    const allowed = periods ? new Set(periods) : null;
    const notes = [...requireMem().weekNotes.values()]
      .filter((entry) => entry.userId === userId && (!allowed || allowed.has(entry.periodStart)));
    return Object.fromEntries(notes.map((entry) => [entry.periodStart, entry.note]));
  }

  try {
    const data = periods
      ? await graphQLRequest('query($userId: uuid!, $periodStarts: [date!]!) { week_notes(where: {user_id: {_eq: $userId}, period_start: {_in: $periodStarts}}) { period_start note } }', { userId, periodStarts: periods })
      : await graphQLRequest('query($userId: uuid!) { week_notes(where: {user_id: {_eq: $userId}}, order_by: {period_start: asc}) { period_start note } }', { userId });
    return Object.fromEntries(rows(data, 'week_notes').map((entry) => [entry.period_start, entry.note]));
  } catch (err) {
    // Tabella/metadata non ancora applicati su Nhost: la settimana si carica
    // senza note, mai 502. Causa sanitizzata nei log.
    logEvent('warn', 'week-notes-non-disponibili', { cause: (err.graphqlMessages || []).join(' | ').slice(0, 300) || String(err.message || err) });
    return {};
  }
}

export async function saveWeekNote(userId, periodStart, note) {
  if (!isGraphQL) {
    requireMem().weekNotes.set(`${userId}\u0000${periodStart}`, { userId, periodStart, note });
    return { periodStart, note };
  }
  const data = await graphQLRequest(`mutation($object: week_notes_insert_input!) { insert_week_notes_one(object: $object, on_conflict: {constraint: week_notes_pkey, update_columns: [note]}) { period_start note } }`, {
    object: { period_start: periodStart, note }
  });
  const saved = data.insert_week_notes_one;
  return { periodStart: saved.period_start, note: saved.note };
}

export async function deleteWeekNote(userId, periodStart) {
  if (!isGraphQL) { requireMem().weekNotes.delete(`${userId}\u0000${periodStart}`); return; }
  await graphQLRequest('mutation($userId: uuid!, $periodStart: date!) { delete_week_notes(where: {user_id: {_eq: $userId}, period_start: {_eq: $periodStart}}) { affected_rows } }', { userId, periodStart });
}

export async function listWeekTags(userId, periodStarts = null) {
  const periods = Array.isArray(periodStarts) ? [...new Set(periodStarts.map((period) => String(period)))] : null;
  if (periods?.length === 0) return {};
  if (!isGraphQL) {
    const allowed = periods ? new Set(periods) : null;
    const tags = [...requireMem().weekTags.values()]
      .filter((entry) => entry.userId === userId && (!allowed || allowed.has(entry.periodStart)));
    return Object.fromEntries(tags.map((entry) => [entry.periodStart, entry.tag]));
  }

  try {
    const data = periods
      ? await graphQLRequest('query($userId: uuid!, $periodStarts: [date!]!) { week_tags(where: {user_id: {_eq: $userId}, period_start: {_in: $periodStarts}}) { period_start tag } }', { userId, periodStarts: periods })
      : await graphQLRequest('query($userId: uuid!) { week_tags(where: {user_id: {_eq: $userId}}, order_by: {period_start: asc}) { period_start tag } }', { userId });
    return Object.fromEntries(rows(data, 'week_tags').map((entry) => [entry.period_start, entry.tag]));
  } catch (err) {
    logEvent('warn', 'week-tags-non-disponibili', { cause: (err.graphqlMessages || []).join(' | ').slice(0, 300) || String(err.message || err) });
    return {};
  }
}

export async function saveWeekTag(userId, periodStart, tag) {
  if (!isGraphQL) {
    requireMem().weekTags.set(`${userId}\u0000${periodStart}`, { userId, periodStart, tag });
    return { periodStart, tag };
  }
  const data = await graphQLRequest(`mutation($object: week_tags_insert_input!) { insert_week_tags_one(object: $object, on_conflict: {constraint: week_tags_pkey, update_columns: [tag]}) { period_start tag } }`, {
    object: { period_start: periodStart, tag }
  });
  const saved = data.insert_week_tags_one;
  return { periodStart: saved.period_start, tag: saved.tag };
}

export async function deleteWeekTag(userId, periodStart) {
  if (!isGraphQL) { requireMem().weekTags.delete(`${userId}\u0000${periodStart}`); return; }
  await graphQLRequest('mutation($userId: uuid!, $periodStart: date!) { delete_week_tags(where: {user_id: {_eq: $userId}, period_start: {_eq: $periodStart}}) { affected_rows } }', { userId, periodStart });
}

/**
 * Ripristino backup di note ed etichette: sostituisce le categorie presenti
 * nel payload solo per l'utente. Se le tabelle non sono disponibili in GraphQL
 * non scrive nulla e ritorna ok: false; lo stato non viene toccato dal chiamante.
 */
export async function restoreBackupNotes(userId, payload) {
  const data = payload && typeof payload === 'object' ? payload : {};
  const counts = {
    analysisNotes: data.analysisNotes && typeof data.analysisNotes === 'object' ? Object.keys(data.analysisNotes).length : 0,
    weekNotes: data.weekNotes && typeof data.weekNotes === 'object' ? Object.keys(data.weekNotes).length : 0,
    weekTags: data.weekTags && typeof data.weekTags === 'object' ? Object.keys(data.weekTags).length : 0
  };
  if (!isGraphQL) {
    const m = requireMem();
    if (data.analysisNotes !== undefined) {
      for (const [key, entry] of [...m.analysisNotes.entries()]) if (entry.userId === userId) m.analysisNotes.delete(key);
      for (const [activityId, note] of Object.entries(data.analysisNotes)) m.analysisNotes.set(`${userId}\u0000${activityId}`, { userId, activityId, note });
    }
    if (data.weekNotes !== undefined) {
      for (const [key, entry] of [...m.weekNotes.entries()]) if (entry.userId === userId) m.weekNotes.delete(key);
      for (const [periodStart, note] of Object.entries(data.weekNotes)) m.weekNotes.set(`${userId}\u0000${periodStart}`, { userId, periodStart, note });
    }
    if (data.weekTags !== undefined) {
      for (const [key, entry] of [...m.weekTags.entries()]) if (entry.userId === userId) m.weekTags.delete(key);
      for (const [periodStart, tag] of Object.entries(data.weekTags)) m.weekTags.set(`${userId}\u0000${periodStart}`, { userId, periodStart, tag });
    }
    return { ok: true, counts };
  }

  const wantsAnalysis = data.analysisNotes !== undefined;
  const wantsWeekNotes = data.weekNotes !== undefined;
  const wantsWeekTags = data.weekTags !== undefined;
  const selections = [];
  if (wantsAnalysis) selections.push('analysis_notes(where: {user_id: {_eq: $userId}}, limit: 1) { activity_id }');
  if (wantsWeekNotes) selections.push('week_notes(where: {user_id: {_eq: $userId}}, limit: 1) { period_start }');
  if (wantsWeekTags) selections.push('week_tags(where: {user_id: {_eq: $userId}}, limit: 1) { period_start }');
  if (!selections.length) return { ok: true, counts };
  try {
    await graphQLRequest(`query($userId: uuid!) { ${selections.join(' ')} }`, { userId });
  } catch (err) {
    logEvent('warn', 'backup-note-tabelle-non-disponibili', { cause: (err?.graphqlMessages || []).join(' | ').slice(0, 300) || String(err?.message || err) });
    return { ok: false, unavailable: true, counts };
  }
  try {
    if (wantsAnalysis) {
      await graphQLRequest('mutation($userId: uuid!) { delete_analysis_notes(where: {user_id: {_eq: $userId}}) { affected_rows } }', { userId });
      const objects = Object.entries(data.analysisNotes).map(([activityId, note]) => ({ activity_id: activityId, note }));
      if (objects.length) await graphQLRequest('mutation($objects: [analysis_notes_insert_input!]!) { insert_analysis_notes(objects: $objects) { affected_rows } }', { objects });
    }
    if (wantsWeekNotes) {
      await graphQLRequest('mutation($userId: uuid!) { delete_week_notes(where: {user_id: {_eq: $userId}}) { affected_rows } }', { userId });
      const objects = Object.entries(data.weekNotes).map(([periodStart, note]) => ({ period_start: periodStart, note }));
      if (objects.length) await graphQLRequest('mutation($objects: [week_notes_insert_input!]!) { insert_week_notes(objects: $objects) { affected_rows } }', { objects });
    }
    if (wantsWeekTags) {
      await graphQLRequest('mutation($userId: uuid!) { delete_week_tags(where: {user_id: {_eq: $userId}}) { affected_rows } }', { userId });
      const objects = Object.entries(data.weekTags).map(([periodStart, tag]) => ({ period_start: periodStart, tag }));
      if (objects.length) await graphQLRequest('mutation($objects: [week_tags_insert_input!]!) { insert_week_tags(objects: $objects) { affected_rows } }', { objects });
    }
    return { ok: true, counts };
  } catch (err) {
    logEvent('warn', 'backup-note-ripristino-fallito', { cause: (err?.graphqlMessages || []).join(' | ').slice(0, 300) || String(err?.message || err) });
    return { ok: false, unavailable: false, counts };
  }
}

export async function updateProfile(userId, patch) {
  if (!isGraphQL) {
    const m = requireMem(); const p = m.profiles.get(userId) || { id: userId, displayName: 'Atleta', mode: 'solo', locale: 'it' };
    const next = { ...p, ...(patch.displayName !== undefined ? { displayName: String(patch.displayName || '').slice(0, 80) } : {}), ...(patch.mode !== undefined ? { mode: String(patch.mode || 'solo') } : {}) };
    m.profiles.set(userId, next); return next;
  }
  const set = {};
  if (patch.displayName !== undefined) set.display_name = String(patch.displayName || '').slice(0, 80);
  if (patch.mode !== undefined) set.mode = String(patch.mode || 'solo');
  if (!Object.keys(set).length) return null;
  const data = await graphQLRequest('mutation($userId: uuid!, $set: profiles_set_input!) { update_profiles(where: {id: {_eq: $userId}}, _set: $set) { returning { id email display_name mode locale } } }', { userId, set });
  const row = rows(data.update_profiles, 'returning')[0]; return row ? mapProfile(row) : null;
}

export async function listConnections(userId) {
  if (!isGraphQL) return [...requireMem().connections.values()].filter((c) => c.userId === userId).map(publicConnection);
  const data = await graphQLRequest('query($userId: uuid!) { integration_connections(where: {user_id: {_eq: $userId}}, order_by: {provider: asc}) { id provider category auth_type athlete_ref scopes status last_sync_at last_error } }', { userId });
  return rows(data, 'integration_connections').map((x) => ({ id: x.id, provider: x.provider, category: x.category, authType: x.auth_type, athleteRef: x.athlete_ref, scopes: x.scopes || [], status: x.status, lastSyncAt: x.last_sync_at, lastError: x.last_error }));
}
export async function getConnection(userId, provider) {
  if (!isGraphQL) { const c = requireMem().connections.get(`${userId}:${provider}`); return c ? { ...c } : null; }
  const data = await graphQLRequest('query($userId: uuid!, $provider: String!) { integration_connections(where: {user_id: {_eq: $userId}, provider: {_eq: $provider}}, limit: 1) { id user_id provider category auth_type athlete_ref encrypted_secret encrypted_token encrypted_refresh scopes status last_sync_at last_error } }', { userId, provider }, { admin: true });
  const x = rows(data, 'integration_connections')[0]; return x ? { ...mapConnection(x), userId: x.user_id } : null;
}
export async function saveConnection(userId, provider, data) {
  if (!isGraphQL) {
    const m = requireMem(); const old = m.connections.get(`${userId}:${provider}`);
    const c = { ...(old || {}), ...data, id: old?.id || id(), userId, provider };
    m.connections.set(`${userId}:${provider}`, c); return publicConnection(c);
  }
  const old = await getConnection(userId, provider);
  const object = { user_id: userId, provider, category: data.category || 'training', auth_type: data.authType || 'api_key', athlete_ref: data.athleteRef || null, encrypted_secret: data.encryptedSecret || old?.encryptedSecret || null, encrypted_token: data.encryptedToken || null, encrypted_refresh: data.encryptedRefresh || null, scopes: data.scopes || [], status: data.status || 'connected', last_sync_at: data.lastSyncAt || null, last_error: data.lastError || null };
  await graphQLRequest(`mutation($object: integration_connections_insert_input!) { insert_integration_connections_one(object: $object, on_conflict: {constraint: integration_connections_user_id_provider_key, update_columns: [category, auth_type, athlete_ref, encrypted_secret, encrypted_token, encrypted_refresh, scopes, status, last_sync_at, last_error, updated_at] }) { id } }`, { object }, { admin: true });
  return (await listConnections(userId)).find((x) => x.provider === provider);
}
export async function touchConnection(userId, provider, patch) {
  if (!isGraphQL) { const m = requireMem(); const c = m.connections.get(`${userId}:${provider}`); if (c) { Object.assign(c, patch); m.connections.set(`${userId}:${provider}`, c); } return c ? publicConnection(c) : null; }
  const set = { last_error: patch.lastError ?? null };
  if (patch.status !== undefined) set.status = patch.status;
  if (patch.lastSyncAt !== undefined) set.last_sync_at = patch.lastSyncAt;
  await graphQLRequest('mutation($userId: uuid!, $provider: String!, $set: integration_connections_set_input!) { update_integration_connections(where: {user_id: {_eq: $userId}, provider: {_eq: $provider}}, _set: $set) { affected_rows } }', { userId, provider, set });
  return (await listConnections(userId)).find((x) => x.provider === provider) || null;
}
export async function deleteConnection(userId, provider) {
  if (!isGraphQL) { requireMem().connections.delete(`${userId}:${provider}`); return; }
  await graphQLRequest('mutation($userId: uuid!, $provider: String!) { delete_integration_connections(where: {user_id: {_eq: $userId}, provider: {_eq: $provider}}) { affected_rows } }', { userId, provider });
}
function syncRunCounts(counts, extra) {
  const out = { ...(counts || {}) };
  if (extra.trigger) out.trigger = extra.trigger;
  if (extra.range) out.range = extra.range;
  if (Array.isArray(extra.resources) && extra.resources.length) out.resources = extra.resources;
  return out;
}
export async function addSyncRun(userId, provider, status, counts, error, extra = {}) {
  if (!isGraphQL) return null;
  try {
    const data = await graphQLRequest('mutation($object: sync_runs_insert_input!) { insert_sync_runs_one(object: $object) { id } }', {
      object: {
        user_id: userId,
        provider,
        status,
        started_at: extra.startedAt || iso(),
        finished_at: iso(),
        error: error || null,
        counts: syncRunCounts(counts, extra)
      }
    }, { admin: true });
    return data?.insert_sync_runs_one?.id || null;
  } catch { return null; }
}
export async function listSyncRuns(userId, limit = 12) {
  if (!isGraphQL) return [];
  const capped = Math.max(1, Math.min(50, Number(limit) || 12));
  const data = await graphQLRequest('query($userId: uuid!, $limit: Int!) { sync_runs(where: {user_id: {_eq: $userId}}, order_by: {started_at: desc}, limit: $limit) { id provider status started_at finished_at error counts } }', { userId, limit: capped }, { admin: true });
  return rows(data, 'sync_runs').map((r) => {
    const counts = r.counts && typeof r.counts === 'object' ? r.counts : {};
    return {
      id: r.id,
      provider: r.provider,
      status: r.status,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      error: r.error,
      trigger: counts.trigger || 'manual',
      range: counts.range || null,
      resources: Array.isArray(counts.resources) ? counts.resources : null,
      counts: {
        wellness: Number(counts.wellness) || 0,
        activities: Number(counts.activities) || 0,
        events: Number(counts.events) || 0
      }
    };
  });
}
export async function listIntervalsConnections() {
  if (!isGraphQL) return [...requireMem().connections.values()].filter((c) => c.provider === 'intervals' && !c.demo).map((c) => ({ ...c }));
  const data = await graphQLRequest('query { integration_connections(where: {provider: {_eq: "intervals"}}) { id user_id provider athlete_ref encrypted_secret status last_sync_at } }', {}, { admin: true });
  return rows(data, 'integration_connections').map((x) => ({ id: x.id, userId: x.user_id, provider: x.provider, athleteRef: x.athlete_ref, encryptedSecret: x.encrypted_secret, status: x.status, lastSyncAt: x.last_sync_at }));
}
/** Tutte le sorgenti Garmin collegate, per il sync notturno. */
export async function listGarminConnections() {
  if (!isGraphQL) return [...requireMem().connections.values()].filter((c) => c.provider === 'garmin' && !c.demo).map((c) => ({ ...c }));
  const data = await graphQLRequest('query { integration_connections(where: {provider: {_eq: "garmin"}}) { id user_id provider athlete_ref encrypted_secret status last_sync_at } }', {}, { admin: true });
  return rows(data, 'integration_connections').map((x) => ({ id: x.id, userId: x.user_id, provider: x.provider, athleteRef: x.athlete_ref, encryptedSecret: x.encrypted_secret, status: x.status, lastSyncAt: x.last_sync_at }));
}
/** Tutte le sorgenti Oura collegate, per il sync notturno. */
export async function listOuraConnections() {
  if (!isGraphQL) return [...requireMem().connections.values()].filter((c) => c.provider === 'oura' && !c.demo).map((c) => ({ ...c }));
  const data = await graphQLRequest('query { integration_connections(where: {provider: {_eq: "oura"}}) { id user_id provider athlete_ref encrypted_secret status last_sync_at } }', {}, { admin: true });
  return rows(data, 'integration_connections').map((x) => ({ id: x.id, userId: x.user_id, provider: x.provider, athleteRef: x.athlete_ref, encryptedSecret: x.encrypted_secret, status: x.status, lastSyncAt: x.last_sync_at }));
}
/** Tutte le sorgenti MCP collegate, per il sync notturno. */
export async function listMcpConnections() {
  if (!isGraphQL) return [...requireMem().connections.values()].filter((c) => String(c.provider || '').startsWith('mcp:') && !c.demo).map((c) => ({ ...c }));
  const data = await graphQLRequest('query { integration_connections(where: {provider: {_like: "mcp:%"}}) { id user_id provider athlete_ref scopes status } }', {}, { admin: true });
  return rows(data, 'integration_connections').map((x) => ({ id: x.id, userId: x.user_id, provider: x.provider, athleteRef: x.athlete_ref, scopes: x.scopes || [], status: x.status }));
}
export async function listProfiles() {
  if (!isGraphQL) return [...requireMem().profiles.values()].map((p) => ({ ...p }));
  const data = await graphQLRequest('query { profiles { id email display_name } }', {}, { admin: true });
  return rows(data, 'profiles').map((x) => ({ id: x.id, email: x.email, displayName: x.display_name }));
}

// Vero se la chiave cifrata contiene un blob OAuth (access + refresh) invece
// di una semplice API key: la distinzione serve alla UI, il segreto non esce.
function isOAuthSecret(encrypted) {
  return parseTokenBlob(decryptSecret(encrypted))?.kind === 'oauth';
}

export async function listAiProviders(userId) {
  if (!isGraphQL) return [...requireMem().ai.values()].filter((p) => p.userId === userId).map((p) => ({ id: p.id, name: p.name, kind: p.kind, baseUrl: p.baseUrl, model: p.model, hasKey: !!p.encryptedApiKey, oauth: isOAuthSecret(p.encryptedApiKey) }));
  const data = await graphQLRequest('query($userId: uuid!) { ai_providers(where: {user_id: {_eq: $userId}}, order_by: {created_at: asc}) { id name kind base_url model encrypted_api_key } }', { userId }, { admin: true });
  return rows(data, 'ai_providers').map((x) => ({ id: x.id, name: x.name, kind: x.kind, baseUrl: x.base_url, model: x.model, hasKey: !!x.encrypted_api_key, oauth: isOAuthSecret(x.encrypted_api_key) }));
}
export async function getAiProvider(userId, providerId) {
  if (!isGraphQL) { const p = requireMem().ai.get(providerId); return p && p.userId === userId ? { ...p } : null; }
  const data = await graphQLRequest('query($userId: uuid!, $id: uuid!) { ai_providers(where: {id: {_eq: $id}, user_id: {_eq: $userId}}, limit: 1) { id user_id name kind base_url model encrypted_api_key } }', { userId, id: providerId }, { admin: true });
  const x = rows(data, 'ai_providers')[0]; return x ? { id: x.id, userId: x.user_id, name: x.name, kind: x.kind, baseUrl: x.base_url, model: x.model, encryptedApiKey: x.encrypted_api_key } : null;
}
export async function saveAiProvider(userId, data) {
  if (!isGraphQL) {
    const m = requireMem();
    // Stesso nome = stesso provider (upsert come su Nhost): aggiorna la riga
    // esistente e, senza nuova chiave (keepKey), conserva quella salvata.
    const existing = data.id ? m.ai.get(data.id) : [...m.ai.values()].find((p) => p.userId === userId && p.name === data.name);
    const encryptedApiKey = data.encryptedApiKey || existing?.encryptedApiKey || null;
    const p = { id: existing?.id || data.id || id(), userId, name: data.name, kind: data.kind, baseUrl: data.baseUrl || null, model: data.model || null, encryptedApiKey };
    m.ai.set(p.id, p);
    return { id: p.id, name: p.name, kind: p.kind, baseUrl: p.baseUrl, model: p.model, hasKey: !!p.encryptedApiKey, oauth: isOAuthSecret(p.encryptedApiKey) };
  }
  const oldData = await graphQLRequest('query($userId: uuid!, $name: String!) { ai_providers(where: {user_id: {_eq: $userId}, name: {_eq: $name}}, limit: 1) { encrypted_api_key } }', { userId, name: data.name }, { admin: true });
  const encryptedApiKey = data.encryptedApiKey || rows(oldData, 'ai_providers')[0]?.encrypted_api_key || null;
  const object = { user_id: userId, name: data.name, kind: data.kind, base_url: data.baseUrl || null, model: data.model || null, encrypted_api_key: encryptedApiKey };
  const result = await graphQLRequest(`mutation($object: ai_providers_insert_input!) { insert_ai_providers_one(object: $object, on_conflict: {constraint: ai_providers_user_id_name_key, update_columns: [kind, base_url, model, encrypted_api_key]}) { id name kind base_url model encrypted_api_key } }`, { object }, { admin: true });
  const x = result.insert_ai_providers_one; return { id: x.id, name: x.name, kind: x.kind, baseUrl: x.base_url, model: x.model, hasKey: !!x.encrypted_api_key, oauth: isOAuthSecret(x.encrypted_api_key) };
}
export async function deleteAiProvider(userId, providerId) {
  if (!isGraphQL) { const m = requireMem(); const p = m.ai.get(providerId); if (p && p.userId === userId) m.ai.delete(providerId); return; }
  await graphQLRequest('mutation($userId: uuid!, $id: uuid!) { delete_ai_providers(where: {id: {_eq: $id}, user_id: {_eq: $userId}}) { affected_rows } }', { userId, id: providerId });
}

export async function listThreads(userId) {
  if (!isGraphQL) return [...requireMem().threads.values()].filter((t) => t.userId === userId).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const data = await graphQLRequest('query($userId: uuid!) { chat_threads(where: {user_id: {_eq: $userId}}, order_by: {updated_at: desc}, limit: 20) { id title provider_id created_at updated_at } }', { userId });
  return rows(data, 'chat_threads').map((x) => ({ id: x.id, title: x.title, providerId: x.provider_id, createdAt: x.created_at, updatedAt: x.updated_at }));
}
export async function createThread(userId, title, providerId) {
  if (!isGraphQL) { const m = requireMem(); const t = { id: id(), userId, title: title || 'Coach', providerId: providerId || null, createdAt: iso(), updatedAt: iso() }; m.threads.set(t.id, t); return t; }
  const data = await graphQLRequest('mutation($object: chat_threads_insert_input!) { insert_chat_threads_one(object: $object) { id title provider_id created_at updated_at } }', { object: { title: title || 'Coach', provider_id: providerId || null } });
  const x = data.insert_chat_threads_one; return { id: x.id, userId, title: x.title, providerId: x.provider_id, createdAt: x.created_at, updatedAt: x.updated_at };
}
export async function getMessages(userId, threadId) {
  if (!isGraphQL) { const m = requireMem(); const t = m.threads.get(threadId); if (!t || t.userId !== userId) return []; return m.messages.filter((x) => x.threadId === threadId).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))); }
  const data = await graphQLRequest('query($userId: uuid!, $threadId: uuid!) { chat_messages(where: {user_id: {_eq: $userId}, thread_id: {_eq: $threadId}}, order_by: {created_at: asc}, limit: 80) { id thread_id user_id role content created_at } }', { userId, threadId });
  return rows(data, 'chat_messages').map((x) => ({ id: x.id, threadId: x.thread_id, userId: x.user_id, role: x.role, content: x.content, createdAt: x.created_at }));
}
export async function addMessage(userId, threadId, role, content) {
  if (!isGraphQL) { const m = requireMem(); const x = { id: id(), threadId, userId, role, content, createdAt: iso() }; m.messages.push(x); const t = m.threads.get(threadId); if (t) { t.updatedAt = iso(); m.threads.set(threadId, t); } return x; }
  const owned = await graphQLRequest('query($userId: uuid!, $threadId: uuid!) { chat_threads(where: {id: {_eq: $threadId}, user_id: {_eq: $userId}}, limit: 1) { id } }', { userId, threadId });
  if (!rows(owned, 'chat_threads').length) return null;
  const data = await graphQLRequest('mutation($object: chat_messages_insert_input!) { insert_chat_messages_one(object: $object) { id thread_id user_id role content created_at } }', { object: { thread_id: threadId, role, content } });
  await graphQLRequest('mutation($threadId: uuid!, $updatedAt: timestamptz!) { update_chat_threads(where: {id: {_eq: $threadId}}, _set: {updated_at: $updatedAt}) { affected_rows } }', { threadId, updatedAt: iso() });
  const x = data.insert_chat_messages_one; return { id: x.id, threadId: x.thread_id, userId: x.user_id, role: x.role, content: x.content, createdAt: x.created_at };
}

export async function createCoachInvite(athleteId) {
  const code = inviteCode();
  if (!isGraphQL) {
    const m = requireMem(); const existing = [...m.links.values()].find((l) => l.athleteId === athleteId && l.status === 'active');
    if (existing) return { existing: true, link: existing };
    const l = { id: id(), coachId: null, athleteId, status: 'pending', inviteCode: code, createdAt: iso(), acceptedAt: null, revokedAt: null }; m.links.set(l.id, l); return { existing: false, link: l };
  }
  const current = await graphQLRequest('query($athleteId: uuid!) { coach_athlete_links(where: {athlete_id: {_eq: $athleteId}, status: {_eq: "active"}}, limit: 1) { id coach_id athlete_id status invite_code created_at accepted_at revoked_at } }', { athleteId }, { admin: true });
  const existing = rows(current, 'coach_athlete_links')[0]; if (existing) return { existing: true, link: mapLink(existing) };
  const data = await graphQLRequest('mutation($object: coach_athlete_links_insert_input!) { insert_coach_athlete_links_one(object: $object) { id coach_id athlete_id status invite_code created_at accepted_at revoked_at } }', { object: { athlete_id: athleteId, status: 'pending', invite_code: code } }, { admin: true });
  return { existing: false, link: mapLink(data.insert_coach_athlete_links_one) };
}
export async function acceptCoachInvite(coachId, code) {
  if (!isGraphQL) {
    const m = requireMem(); const l = [...m.links.values()].find((x) => x.inviteCode === code && x.status === 'pending');
    if (!l) return null; if (l.athleteId === coachId) return { error: 'self' };
    l.coachId = coachId; l.status = 'active'; l.acceptedAt = iso(); l.inviteCode = null; m.links.set(l.id, l); m.consents.set(l.id, { linkId: l.id, scopes: [] }); return l;
  }
  const found = await graphQLRequest('query($code: String!) { coach_athlete_links(where: {invite_code: {_eq: $code}, status: {_eq: "pending"}}, limit: 1) { id coach_id athlete_id status invite_code created_at accepted_at revoked_at } }', { code }, { admin: true });
  const link = rows(found, 'coach_athlete_links')[0]; if (!link) return null; if (link.athlete_id === coachId) return { error: 'self' };
  const changed = await graphQLRequest('mutation($id: uuid!, $coachId: uuid!, $acceptedAt: timestamptz!) { update_coach_athlete_links(where: {id: {_eq: $id}, status: {_eq: "pending"}}, _set: {coach_id: $coachId, status: "active", accepted_at: $acceptedAt, invite_code: null}) { returning { id coach_id athlete_id status invite_code created_at accepted_at revoked_at } } }', { id: link.id, coachId, acceptedAt: iso() }, { admin: true });
  const updated = rows(changed.update_coach_athlete_links, 'returning')[0]; if (!updated) return null;
  await graphQLRequest('mutation($object: consents_insert_input!) { insert_consents_one(object: $object) { link_id } }', { object: { link_id: link.id, scopes: [] } }, { admin: true });
  return mapLink(updated);
}
export async function athleteLinks(athleteId) {
  if (!isGraphQL) { const m = requireMem(); return [...m.links.values()].filter((l) => l.athleteId === athleteId).map((l) => ({ ...l, coach: l.coachId ? (m.profiles.get(l.coachId) || null) : null, scopes: m.consents.get(l.id)?.scopes || [] })); }
  const data = await graphQLRequest('query($athleteId: uuid!) { coach_athlete_links(where: {athlete_id: {_eq: $athleteId}}, order_by: {created_at: desc}) { id coach_id athlete_id status invite_code created_at accepted_at revoked_at } }', { athleteId }, { admin: true });
  const links = rows(data, 'coach_athlete_links'); const output = [];
  for (const link of links) {
    const [p, c] = await Promise.all([
      link.coach_id ? graphQLRequest('query($id: uuid!) { profiles(where: {id: {_eq: $id}}, limit: 1) { id email display_name } }', { id: link.coach_id }, { admin: true }) : Promise.resolve({ profiles: [] }),
      graphQLRequest('query($linkId: uuid!) { consents(where: {link_id: {_eq: $linkId}}, limit: 1) { scopes } }', { linkId: link.id }, { admin: true })
    ]);
    const coach = rows(p, 'profiles')[0]; output.push({ ...mapLink(link), coach: coach ? { id: coach.id, displayName: coach.display_name, email: coach.email } : null, scopes: rows(c, 'consents')[0]?.scopes || [] });
  }
  return output;
}
export async function coachRoster(coachId) {
  if (!isGraphQL) { const m = requireMem(); return [...m.links.values()].filter((l) => l.coachId === coachId && l.status === 'active').map((l) => ({ ...l, athlete: m.profiles.get(l.athleteId) || null, scopes: m.consents.get(l.id)?.scopes || [] })); }
  const data = await graphQLRequest('query($coachId: uuid!) { coach_athlete_links(where: {coach_id: {_eq: $coachId}, status: {_eq: "active"}}, order_by: {accepted_at: desc}) { id coach_id athlete_id status invite_code created_at accepted_at revoked_at } }', { coachId }, { admin: true });
  const output = [];
  for (const link of rows(data, 'coach_athlete_links')) {
    const [p, c] = await Promise.all([
      graphQLRequest('query($id: uuid!) { profiles(where: {id: {_eq: $id}}, limit: 1) { id email display_name } }', { id: link.athlete_id }, { admin: true }),
      graphQLRequest('query($linkId: uuid!) { consents(where: {link_id: {_eq: $linkId}}, limit: 1) { scopes } }', { linkId: link.id }, { admin: true })
    ]);
    const athlete = rows(p, 'profiles')[0]; output.push({ ...mapLink(link), athlete: athlete ? { id: athlete.id, displayName: athlete.display_name, email: athlete.email } : null, scopes: rows(c, 'consents')[0]?.scopes || [] });
  }
  return output;
}
export async function updateConsent(actorId, linkId, scopes) {
  if (!isGraphQL) { const m = requireMem(); const l = m.links.get(linkId); if (!l || l.status !== 'active' || l.athleteId !== actorId) return null; const c = { linkId, scopes: Array.isArray(scopes) ? scopes : [] }; m.consents.set(linkId, c); return c; }
  const checked = await graphQLRequest('query($linkId: uuid!, $actorId: uuid!) { coach_athlete_links(where: {id: {_eq: $linkId}, athlete_id: {_eq: $actorId}, status: {_eq: "active"}}, limit: 1) { id } }', { linkId, actorId }, { admin: true });
  if (!rows(checked, 'coach_athlete_links').length) return null;
  const data = await graphQLRequest('mutation($object: consents_insert_input!) { insert_consents_one(object: $object, on_conflict: {constraint: consents_pkey, update_columns: [scopes, updated_at]}) { link_id scopes } }', { object: { link_id: linkId, scopes: Array.isArray(scopes) ? scopes : [] } }, { admin: true });
  return { linkId: data.insert_consents_one.link_id, scopes: data.insert_consents_one.scopes || [] };
}
export async function revokeLink(actorId, linkId) {
  if (!isGraphQL) { const m = requireMem(); const l = m.links.get(linkId); if (!l || l.athleteId !== actorId) return false; l.status = 'revoked'; l.revokedAt = iso(); l.coachId = null; l.inviteCode = null; m.links.set(linkId, l); m.consents.delete(linkId); return true; }
  const data = await graphQLRequest('mutation($linkId: uuid!, $actorId: uuid!, $revokedAt: timestamptz!) { update_coach_athlete_links(where: {id: {_eq: $linkId}, athlete_id: {_eq: $actorId}}, _set: {status: "revoked", revoked_at: $revokedAt, invite_code: null, coach_id: null}) { affected_rows } }', { linkId, actorId, revokedAt: iso() }, { admin: true });
  if (Number(data.update_coach_athlete_links?.affected_rows || 0) === 0) return false;
  await graphQLRequest('mutation($linkId: uuid!) { delete_consents(where: {link_id: {_eq: $linkId}}) { affected_rows } }', { linkId }, { admin: true });
  return true;
}
export async function getCoachAthlete(coachId, athleteId) {
  if (!isGraphQL) { const m = requireMem(); const l = [...m.links.values()].find((x) => x.coachId === coachId && x.athleteId === athleteId && x.status === 'active'); if (!l) return null; return { link: l, scopes: m.consents.get(l.id)?.scopes || [], profile: m.profiles.get(athleteId) || null, state: m.states.get(athleteId) || defaultState() }; }
  const data = await graphQLRequest('query($coachId: uuid!, $athleteId: uuid!) { coach_athlete_links(where: {coach_id: {_eq: $coachId}, athlete_id: {_eq: $athleteId}, status: {_eq: "active"}}, limit: 1) { id coach_id athlete_id status invite_code created_at accepted_at revoked_at } }', { coachId, athleteId }, { admin: true });
  const link = rows(data, 'coach_athlete_links')[0]; if (!link) return null;
  const [p, c, s] = await Promise.all([
    graphQLRequest('query($id: uuid!) { profiles(where: {id: {_eq: $id}}, limit: 1) { id email display_name mode locale } }', { id: athleteId }, { admin: true }),
    graphQLRequest('query($linkId: uuid!) { consents(where: {link_id: {_eq: $linkId}}, limit: 1) { scopes } }', { linkId: link.id }, { admin: true }),
    graphQLRequest('query($userId: uuid!) { user_state(where: {user_id: {_eq: $userId}}, limit: 1) { data } }', { userId: athleteId }, { admin: true })
  ]);
  const profile = rows(p, 'profiles')[0]; return { link: mapLink(link), scopes: rows(c, 'consents')[0]?.scopes || [], profile: profile ? mapProfile(profile) : null, state: withDefaults(rows(s, 'user_state')[0]?.data) };
}

export async function createTeam(ownerId, name) {
  const safeName = String(name || 'Squadra').slice(0, 60); const code = inviteCode();
  if (!isGraphQL) { const m = requireMem(); const t = { id: id(), name: safeName, ownerId, inviteCode: code, createdAt: iso() }; m.teams.set(t.id, t); m.members.push({ teamId: t.id, userId: ownerId, role: 'owner' }); return t; }
  const data = await graphQLRequest('mutation($object: teams_insert_input!) { insert_teams_one(object: $object) { id name owner_id invite_code created_at } }', { object: { name: safeName, owner_id: ownerId, invite_code: code } }, { admin: true });
  const team = data.insert_teams_one;
  await graphQLRequest('mutation($object: team_members_insert_input!) { insert_team_members_one(object: $object) { team_id } }', { object: { team_id: team.id, user_id: ownerId, role: 'owner' } }, { admin: true });
  return { id: team.id, name: team.name, ownerId: team.owner_id, inviteCode: team.invite_code, createdAt: team.created_at };
}
export async function joinTeam(userId, code) {
  if (!isGraphQL) {
    const m = requireMem(); const t = [...m.teams.values()].find((x) => x.inviteCode === code); if (!t) return null;
    if (!m.members.some((x) => x.teamId === t.id && x.userId === userId)) m.members.push({ teamId: t.id, userId, role: 'athlete' });
    return { id: t.id, name: t.name, ownerId: t.ownerId, createdAt: t.createdAt };
  }
  const data = await graphQLRequest('query($code: String!) { teams(where: {invite_code: {_eq: $code}}, limit: 1) { id name owner_id created_at } }', { code }, { admin: true });
  const team = rows(data, 'teams')[0]; if (!team) return null;
  const existing = await graphQLRequest('query($teamId: uuid!, $userId: uuid!) { team_members(where: {team_id: {_eq: $teamId}, user_id: {_eq: $userId}}, limit: 1) { team_id } }', { teamId: team.id, userId }, { admin: true });
  if (!rows(existing, 'team_members').length) await graphQLRequest('mutation($object: team_members_insert_input!) { insert_team_members_one(object: $object) { team_id } }', { object: { team_id: team.id, user_id: userId, role: 'athlete' } }, { admin: true });
  return { id: team.id, name: team.name, ownerId: team.owner_id, createdAt: team.created_at };
}
export async function myTeams(userId) {
  if (!isGraphQL) { const m = requireMem(); return [...m.teams.values()].filter((t) => m.members.some((x) => x.teamId === t.id && x.userId === userId)).map((t) => ({ ...t, members: m.members.filter((x) => x.teamId === t.id).map((x) => ({ ...x, profile: m.profiles.get(x.userId) || null })) })); }
  const data = await graphQLRequest('query($userId: uuid!) { team_members(where: {user_id: {_eq: $userId}}) { team_id } }', { userId }, { admin: true });
  const output = [];
  for (const membership of rows(data, 'team_members')) {
    const [t, m] = await Promise.all([
      graphQLRequest('query($id: uuid!) { teams(where: {id: {_eq: $id}}, limit: 1) { id name owner_id invite_code created_at } }', { id: membership.team_id }, { admin: true }),
      graphQLRequest('query($teamId: uuid!) { team_members(where: {team_id: {_eq: $teamId}}) { team_id user_id role } }', { teamId: membership.team_id }, { admin: true })
    ]);
    const team = rows(t, 'teams')[0]; if (!team) continue;
    const members = [];
    for (const member of rows(m, 'team_members')) {
      const profileData = await graphQLRequest('query($id: uuid!) { profiles(where: {id: {_eq: $id}}, limit: 1) { id email display_name } }', { id: member.user_id }, { admin: true });
      const profile = rows(profileData, 'profiles')[0];
      members.push({ teamId: member.team_id, userId: member.user_id, role: member.role, profile: profile ? { id: profile.id, displayName: profile.display_name, email: profile.email } : null });
    }
    output.push({ id: team.id, name: team.name, ownerId: team.owner_id, inviteCode: team.owner_id === userId ? team.invite_code : null, createdAt: team.created_at, members });
  }
  return output;
}

export async function getMe(userId) {
  let profile;
  if (isGraphQL) {
    const data = await graphQLRequest('query($userId: uuid!) { profiles(where: {id: {_eq: $userId}}, limit: 1) { id email display_name mode locale } }', { userId });
    profile = rows(data, 'profiles')[0] ? mapProfile(rows(data, 'profiles')[0]) : { id: userId, displayName: 'Atleta', mode: 'solo' };
  } else profile = requireMem().profiles.get(userId) || { id: userId, displayName: 'Atleta', mode: 'solo', locale: 'it' };
  const [connections, ai, links, teams, rules, threads] = await Promise.all([
    listConnections(userId), listAiProviders(userId), athleteLinks(userId), myTeams(userId),
    isGraphQL ? graphQLRequest('query($userId: uuid!) { coaching_rules(where: {user_id: {_eq: $userId}}, limit: 1) { rules } }', { userId }).then((r) => rows(r, 'coaching_rules')[0]?.rules || '') : Promise.resolve(requireMem().states.get(userId)?.rules || ''),
    listThreads(userId)
  ]);
  return { user: { id: userId, email: profile.email, displayName: profile.displayName }, profile, connections, aiProviders: ai, links, teams, rules, threads };
}
export async function saveRules(userId, rules) {
  const value = String(rules || '').slice(0, 4000);
  if (!isGraphQL) { const m = requireMem(); const st = m.states.get(userId) || defaultState(); st.rules = value; m.states.set(userId, st); return st.rules; }
  await graphQLRequest('mutation($object: coaching_rules_insert_input!) { insert_coaching_rules_one(object: $object, on_conflict: {constraint: coaching_rules_pkey, update_columns: [rules]}) { user_id } }', { object: { rules: value } });
  return value;
}
export async function audit(actorId, action, resource, resourceId, meta) {
  if (!isGraphQL) return;
  try { await graphQLRequest('mutation($object: audit_log_insert_input!) { insert_audit_log_one(object: $object) { id } }', { object: { actor_id: actorId || null, action, resource: resource || null, resource_id: resourceId || null, meta: meta || null } }, { admin: true }); } catch { /* ignore */ }
}
export async function exportUser(userId) {
  const me = await getMe(userId); const state = await getState(userId);
  const analysisNotes = await listAnalysisNotes(userId);
  const weekNotes = await listWeekNotes(userId);
  const weekTags = await listWeekTags(userId);
  return { exportedAt: iso(), user: me.user, profile: me.profile, state, analysisNotes, weekNotes, weekTags, connections: me.connections, links: me.links, teams: me.teams, aiProviders: me.aiProviders };
}
/**
 * Cancellazione completa dei dati applicativi dell'utente (P0-01).
 * GraphQL: una sola mutation admin con delete esplicite su tutte le tabelle
 * note dai metadata (vedi server/account-deletion.mjs), in ordine compatibile
 * con le FK: consensi e messaggi prima dei link/thread, pasti prima dei cibi,
 * membership prima delle squadre di cui è proprietario (teams.owner_id non ha
 * cascade), profilo per ultimo. Hasura esegue le mutation di una richiesta in
 * transazione: se una fallisce, nessuna cancellazione resta applicata.
 * L'identità Nhost Auth non viene toccata: nessun endpoint documentato nel
 * repository (residuo dichiarato in HANDOFF/ROADMAP).
 * Ritorna { mode, deleted } con le righe cancellate per tabella.
 */
export async function deleteAccountData(userId) {
  if (!isGraphQL) {
    const m = requireMem();
    const deleted = {};
    const count = (table, n) => { deleted[table] = n; };
    const ownLinks = [...m.links.values()].filter((l) => l.coachId === userId || l.athleteId === userId);
    count('consents', ownLinks.filter((l) => m.consents.delete(l.id)).length);
    for (const link of ownLinks) m.links.delete(link.id);
    count('coach_athlete_links', ownLinks.length);
    const ownThreads = [...m.threads.values()].filter((t) => t.userId === userId);
    const threadIds = new Set(ownThreads.map((t) => t.id));
    const messagesBefore = m.messages.length;
    m.messages = m.messages.filter((x) => x.userId !== userId && !threadIds.has(x.threadId));
    count('chat_messages', messagesBefore - m.messages.length);
    for (const thread of ownThreads) m.threads.delete(thread.id);
    count('chat_threads', ownThreads.length);
    const ownAi = [...m.ai.values()].filter((p) => p.userId === userId);
    for (const provider of ownAi) m.ai.delete(provider.id);
    count('ai_providers', ownAi.length);
    const ownConnections = [...m.connections.values()].filter((c) => c.userId === userId);
    for (const connection of ownConnections) m.connections.delete(`${userId}:${connection.provider}`);
    count('integration_connections', ownConnections.length);
    const ownTeams = [...m.teams.values()].filter((t) => t.ownerId === userId);
    const ownTeamIds = new Set(ownTeams.map((t) => t.id));
    const membersBefore = m.members.length;
    m.members = m.members.filter((x) => x.userId !== userId && !ownTeamIds.has(x.teamId));
    count('team_members', membersBefore - m.members.length);
    for (const team of ownTeams) m.teams.delete(team.id);
    count('teams', ownTeams.length);
    for (const [table, map] of [['analysis_notes', m.analysisNotes], ['week_notes', m.weekNotes], ['week_tags', m.weekTags]]) {
      const own = [...map.values()].filter((entry) => entry.userId === userId);
      for (const entry of own) map.delete(`${userId}\u0000${entry.activityId ?? entry.periodStart}`);
      count(table, own.length);
    }
    const auditBefore = m.audit.length;
    m.audit = m.audit.filter((x) => x.userId !== userId && x.actorId !== userId);
    count('audit_log', auditBefore - m.audit.length);
    count('user_state', m.states.delete(userId) ? 1 : 0);
    m.stateVersions.delete(userId);
    recordStateVersion(userId, 0);
    count('profiles', m.profiles.delete(userId) ? 1 : 0);
    return { mode: 'demo', deleted };
  }
  requireGraphQL();
  // Consensi e riferimenti ai cibi non sono filtrabili per user_id: servono
  // prima gli id dei link dell'utente e dei suoi cibi.
  const refs = await graphQLRequest(
    'query($userId: uuid!) { coach_athlete_links(where: {_or: [{coach_id: {_eq: $userId}}, {athlete_id: {_eq: $userId}}]}) { id } foods(where: {user_id: {_eq: $userId}}) { id } teams(where: {owner_id: {_eq: $userId}}) { id } }',
    { userId },
    { admin: true }
  );
  const linkIds = rows(refs, 'coach_athlete_links').map((x) => x.id);
  const foodIds = rows(refs, 'foods').map((x) => x.id);
  const teamIds = rows(refs, 'teams').map((x) => x.id);
  const byUser = (table) => `${table}: delete_${table}(where: {user_id: {_eq: $userId}}) { affected_rows }`;
  const mutation = `mutation($userId: uuid!, $linkIds: [uuid!]!, $foodIds: [uuid!]!, $teamIds: [uuid!]!) {
    consents: delete_consents(where: {link_id: {_in: $linkIds}}) { affected_rows }
    ${byUser('chat_messages')}
    ${byUser('chat_threads')}
    ${byUser('meals')}
    meals_food_refs: update_meals(where: {food_id: {_in: $foodIds}}, _set: {food_id: null}) { affected_rows }
    ${byUser('foods')}
    ${byUser('ai_providers')}
    ${byUser('integration_connections')}
    ${byUser('sync_runs')}
    ${byUser('activities')}
    ${byUser('wellness')}
    ${byUser('events')}
    ${byUser('body_measurements')}
    ${byUser('notes')}
    ${byUser('analysis_notes')}
    ${byUser('week_notes')}
    ${byUser('week_tags')}
    ${byUser('athlete_profiles')}
    ${byUser('coach_profiles')}
    ${byUser('coaching_rules')}
    ${byUser('user_state')}
    team_members: delete_team_members(where: {_or: [{user_id: {_eq: $userId}}, {team_id: {_in: $teamIds}}]}) { affected_rows }
    teams: delete_teams(where: {owner_id: {_eq: $userId}}) { affected_rows }
    coach_athlete_links: delete_coach_athlete_links(where: {_or: [{coach_id: {_eq: $userId}}, {athlete_id: {_eq: $userId}}]}) { affected_rows }
    audit_log: delete_audit_log(where: {_or: [{user_id: {_eq: $userId}}, {actor_id: {_eq: $userId}}]}) { affected_rows }
    profiles: delete_profiles(where: {id: {_eq: $userId}}) { affected_rows }
  }`;
  const data = await graphQLRequest(mutation, { userId, linkIds, foodIds, teamIds }, { admin: true });
  const deleted = {};
  for (const [table, result] of Object.entries(data || {})) {
    if (table !== 'meals_food_refs') deleted[table] = Number(result?.affected_rows) || 0;
  }
  return { mode: 'graphql', deleted };
}

export async function demoLogin(role) {
  const r = ['athlete', 'coach', 'owner'].includes(role) ? role : 'athlete'; const uid = DEMO[r];
  await upsertProfile({ id: uid, email: `${r}@demo.local`, displayName: r === 'athlete' ? 'Siviglino' : r === 'coach' ? 'Coach Elena' : 'Riso Cycling Lab' });
  return { id: uid, email: `${r}@demo.local`, displayName: r === 'athlete' ? 'Siviglino' : r === 'coach' ? 'Coach Elena' : 'Riso Cycling Lab', demoRole: r };
}
