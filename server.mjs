import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  initStore, upsertProfile, getMe, getState, getStateWithVersion, saveState, withStateVersionContext, updateProfile, saveRules,
  listConnections, getConnection, saveConnection, touchConnection, deleteConnection, addSyncRun, listSyncRuns,
  listIntervalsConnections, listGarminConnections, listOuraConnections, listMcpConnections, listProfiles,
  listAiProviders, getAiProvider, saveAiProvider, deleteAiProvider,
  listThreads, createThread, getMessages, addMessage,
  athleteLinks, createCoachInvite, acceptCoachInvite, updateConsent, revokeLink, coachRoster, getCoachAthlete,
  createTeam, joinTeam, myTeams, exportUser, demoLogin, audit, isGraphQLMode, deleteAccountData,
  listAnalysisNotes, saveAnalysisNote, deleteAnalysisNote,
  listWeekNotes, saveWeekNote, deleteWeekNote,
  listWeekTags, saveWeekTag, deleteWeekTag, restoreBackupNotes
} from './server/store.mjs';
import { encryptSecret, decryptSecret, encryptionStatus } from './server/security.mjs';
import { isAuthorizedCronRequest, trimmedCronSecret, cronSecretLengths } from './server/cron-security.mjs';
import { isSameOriginRequest, requestOrigin } from './server/http-security.mjs';
import { withGraphQLContext, setGraphQLAccessToken, withGraphQLAdmin } from './server/nhost-graphql.mjs';
import { syncIntervals, mergeIntervals, addTombstone, foodLookup, weatherLookup, intervalsActivityStreams, intervalsPushEvent, intervalsDeleteEvent } from './server/providers.mjs';
import { syncGarmin, garminBackfillStart } from './server/garmin.mjs';
import { syncOura, ouraBackfillStart } from './server/oura.mjs';
import { syncMcpSource, mcpTools, defaultToolFor, mcpScopesWithTool, normalizeMcpUrl, mcpProviderId, isMcpProvider, encodeMcpMeta, decodeMcpMeta, providerLabel } from './server/mcp-sources.mjs';
import { discoverMcpOAuth, registerOAuthClient, buildAuthorizeUrl, exchangeOAuthCode, refreshOAuthToken, pkcePair, sealState, openState, serializeTokenBlob, parseTokenBlob, expiresAtFrom, tokenNeedsRefresh } from './server/mcp-oauth.mjs';
import { buildContext, chatWithProvider, localCoach, validateProviderBase } from './server/llm.mjs';
import { aiOAuthKinds, isAiOAuthKind, aiOAuthMode, aiOAuthRedirectUri, buildAiOAuthAuthorizeUrl, parsePastedCode, exchangeAiOAuthCode, refreshAiOAuthToken, aiOAuthTokenBlob } from './server/ai-oauth.mjs';
import { activityAnalysis, analysisSummary, compareWorkoutSteps, compareActivityInstances, earlierWorkoutInstance, completedIntervalBests, workoutIntervalPerformanceTrend, workoutCompletionConsistency, recentMedianComparison, measuredWorkoutTemplate, withPersonalRecordFlags, bestEffortTables, bestEffortRangeComparison, seasonMedianWorkPower, lowPowerSessionCount, fatigueNote, weeklyLoadBars } from './server/analysis.mjs';
import { normalizeAnalysisActivityId, normalizeAnalysisNote, hasAnalyzedActivity } from './server/analysis-notes.mjs';
import { normalizeWeekPeriodStart, normalizeWeekNote } from './server/week-notes.mjs';
import { normalizeWeekTag } from './server/week-tags.mjs';
import { normalizeBackupNotesPayload } from './server/backup-notes.mjs';
import { stateConflictError } from './server/state-cas.mjs';
import { buildWeekArchive, hasOlderWeekArchiveData, MAX_ARCHIVE_PAGE } from './server/week-archive.mjs';
import { weekSportLoad, sessionGoalProgress, recoverySummary } from './server/week-insights.mjs';
import { monthRange, previousMonth, buildMonthSummary } from './server/month-summary.mjs';
import { validateRecipe, validateSavedMeal, computeRecipe, recipeToDiaryEntry, savedMealFromDiary, savedMealToDiaryEntries, savedMealTotals, LIMITS } from './server/recipes.mjs';
import { validateCheckin, upsertCheckin, recoveryTrends, latestCheckin, subjectiveTrend, SUBJECTIVE, METRICS, WINDOWS, SOURCE_LABELS } from './server/recovery.mjs';
import { buildWorkout, workoutLibrary, toIntervalsEvent, plannedWorkoutForActivity, weekPlanVsActual, checkWeek, proposeWeek, gearStatus, COACH_RULES } from './server/planning.mjs';
import { dailyPlan, raceStrategy, adherence, nutritionInsights, focusProgress, FOCUS_PLANS, FOODS } from './server/fueling.mjs';
import { strengthProgression, sessionVolume, normalizeSet, EXERCISES } from './server/strength.mjs';
import { normalizeTrainingAlertPreferences, trainingAlertCandidates, weekRecapPeriod, hasWeeklyRecapAttempt, hasMonthlyRecapAttempt, hasDiaryReminderAttempt, hasTrainingAlertAttempt, isStaleSending, liveEmailDeliveryAllowed, normalizePushSubscription, normalizePushSubscriptions, addPushSubscription, removePushSubscription, normalizePushLast, pushDeliveryKey } from './server/training-alerts.mjs';
import { vapidConfig, pushAlertPayload, sendPushCampaign } from './server/web-push.mjs';
import { readResponseJson } from './server/provider-http.mjs';
import { createRateLimiter, createDedupe, sanitizeLogText } from './server/rate-limit.mjs';
import { stampSession, isSessionCurrent, SESSION_MAX_AGE_SECONDS } from './server/session.mjs';
import { mcpTokenFor, parseMcpToken, normalizeMcpTokenVersion } from './server/mcp-token.mjs';
import { resolveRuntimeConfig } from './server/runtime-config.mjs';
import { createUserLock } from './server/user-lock.mjs';
import { validateClientState } from './server/state-schema.mjs';
import { syncDecision, recordSyncMeta } from './server/sync-policy.mjs';
import { nutritionTargets, resolveWeight } from './server/nutrition-targets.mjs';
import { createRequestId, logEvent, healthPayload } from './server/observability.mjs';
import { shouldGzip, etagFor, ifNoneMatchMatches } from './server/static-assets.mjs';
import { resolveTimezone, isoDayInTimezone, dayInTimezone, DEFAULT_TIMEZONE } from './server/timezone.mjs';
import { dueCronJobs, weeklyCycleKey, monthlyCycleKey, diaryCheckKey } from './server/cron-schedule.mjs';
import { filteredState, weekRecapText, trainingAlertEmail, trainingAlertTestEmail } from './server/recap.mjs';
import { monthlyRecapContent } from './server/monthly-recap.mjs';
import { diaryReminderCheck, diaryReminderContent } from './server/diary-reminder.mjs';
import { ACCOUNT_DELETION_CONFIRMATION, isValidAccountDeletionConfirmation } from './server/account-deletion.mjs';
import { APP_VERSION } from './server/version.mjs';
import { applySecurityHeaders, sendJson, sendError, enforceRateLimit, readJson, cookieValue, authTokens } from './server/http-helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'web', 'dist');
const PORT = Number(process.env.PORT || 8080);

// Fail-closed: nessun default verso il progetto Nhost di produzione; Auth/GraphQL
// solo con variabili NHOST_* esplicite, altrimenti demo locale o API disattivate.
const RUNTIME = resolveRuntimeConfig(process.env, { encryptionConfigured: encryptionStatus().configured });
const AUTH_URL = RUNTIME.authUrl;
const APP_URL = RUNTIME.appUrl;
const DEMO_ENABLED = RUNTIME.demo;
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const RECAP_FROM = process.env.RECAP_FROM || 'Health Athlete AI Hub <onboarding@resend.dev>';
const SESSION_COOKIE = 'hah_session';
const SESSION_MAX_AGE = SESSION_MAX_AGE_SECONDS;
const ALLOWED_SCOPES = ['activities', 'wellness', 'nutrition', 'notes', 'chat', 'plans'];

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json'
};

// Rate limiting in memoria (istanza singola): finestre per IP e, se autenticato, per utente.
const RATE_LIMITERS = {
  authCallback: createRateLimiter({ limit: 20, windowMs: 10 * 60 * 1000 }),
  clientError: createRateLimiter({ limit: 30, windowMs: 60 * 1000 }),
  invite: createRateLimiter({ limit: 10, windowMs: 10 * 60 * 1000 }),
  sync: createRateLimiter({ limit: 30, windowMs: 10 * 60 * 1000 }),
  chat: createRateLimiter({ limit: 20, windowMs: 10 * 60 * 1000 }),
  accountDeletion: createRateLimiter({ limit: 5, windowMs: 10 * 60 * 1000 }),
  push: createRateLimiter({ limit: 20, windowMs: 10 * 60 * 1000 }),
  alertTest: createRateLimiter({ limit: 5, windowMs: 10 * 60 * 1000 }),
  mcp: createRateLimiter({ limit: 240, windowMs: 60 * 1000 })
};
const sentryDedupe = createDedupe({ windowMs: 60 * 1000 });
function appUrlFromReq(req) {
  return APP_URL || requestOrigin(req) || 'http://localhost:8080';
}

function setSessionCookie(res, session) {
  const value = encodeURIComponent(encryptSecret(JSON.stringify(stampSession(session))));
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${SESSION_MAX_AGE}; HttpOnly; SameSite=Lax${secure}`);
}
function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`);
}
async function requestNhostToken(pathname, payload) {
  const res = await fetch(`${AUTH_URL}${pathname}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.timeout(15000)
  });
  const data = await readResponseJson(res, { label: 'di Nhost Auth' }).catch((err) => { if (err?.code === 'provider_response_too_large') throw err; return null; });
  if (!res.ok) { const err = new Error('Nhost session request failed'); err.status = res.status; throw err; }
  return data;
}
async function fetchNhostUser(accessToken) {
  const res = await fetch(`${AUTH_URL}/user`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (res.status === 401 || res.status === 403) return null;
  if (!res.ok) { const err = new Error('Nhost session verification failed'); err.status = 503; throw err; }
  const data = await readResponseJson(res, { label: 'di Nhost Auth' });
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
  if (process.env.NODE_ENV === 'production' && !encryptionStatus().configured) { const err = new Error('TOKEN_ENCRYPTION_KEY valida obbligatoria in produzione.'); err.status = 503; throw err; }
  const encoded = cookieValue(req, SESSION_COOKIE);
  if (!encoded) return null;
  let session;
  try { session = JSON.parse(decryptSecret(encoded) || ''); } catch { return null; }
  if (!session?.accessToken || !session?.refreshToken) return null;
  // Scadenza assoluta 30 giorni dal login; cookie vecchi senza iat/exp: nuovo login.
  if (!isSessionCurrent(session)) { clearSessionCookie(res); return null; }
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
      session = { accessToken: refreshed.accessToken, refreshToken: refreshed.refreshToken, iat: session.iat, exp: session.exp };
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

function isoDay(offset = 0, timezone = DEFAULT_TIMEZONE) {
  return isoDayInTimezone(offset, timezone);
}

// Serializza le mutazioni dello stato per utente su questa istanza e salva
// con CAS sulla versione letta (P1-03): il lock coordina questa istanza, la
// versione su DB rileva tab/dispositivi/istanze concorrenti (409, niente
// sovrascrittura silenziosa). Finché la migrazione CAS non è applicata su
// Nhost la versione è null e il salvataggio resta quello legacy.
const withUserLock = createUserLock();
async function mutateState(userId, fn, options = {}) {
  return withUserLock(userId, async () => {
    const { state, version } = await getStateWithVersion(userId);
    const out = await fn(state);
    if (out && out.save === false) return out;
    const next = (out && out.state) || state;
    const expectedVersion = options.expectedVersion !== undefined ? options.expectedVersion : version;
    const stateVersion = await saveState(userId, next, { expectedVersion });
    return { ...(out || {}), state: next, stateVersion };
  });
}

async function sendRecapEmail(to, subject, text) {
  // Invio reale solo con APP_URL configurata, HTTPS e non-preview: mai da header Host.
  if (!liveEmailDeliveryAllowed(APP_URL)) return { ok: true, simulated: true };
  if (!RESEND_API_KEY) return { ok: false, error: 'RESEND_API_KEY non impostata' };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: RECAP_FROM, to: [to], subject, text }),
      redirect: 'error', signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) return { ok: false, error: `Resend ${res.status}` };
    return { ok: true };
  } catch (err) { return { ok: false, error: String(err.message || err) }; }
}
async function saveWeeklyRecapAttempt(userId, period, status, attemptedAt) {
  await mutateState(userId, (state) => {
    state.trainingAlerts = { ...(state.trainingAlerts || {}), weeklyRecap: { period, status, attemptedAt } };
  });
}
async function saveMonthlyRecapAttempt(userId, period, status, attemptedAt) {
  await mutateState(userId, (state) => {
    state.trainingAlerts = { ...(state.trainingAlerts || {}), monthlyRecap: { period, status, attemptedAt } };
  });
}
async function saveDiaryReminderAttempt(userId, period, status, attemptedAt) {
  await mutateState(userId, (state) => {
    state.trainingAlerts = { ...(state.trainingAlerts || {}), diaryReminder: { period, status, attemptedAt } };
  });
}
async function saveTrainingAlertAttempt(userId, key, status, attemptedAt) {
  await mutateState(userId, (state) => {
    const deliveries = Array.isArray(state.trainingAlerts?.deliveries) ? state.trainingAlerts.deliveries : [];
    state.trainingAlerts = {
      ...(state.trainingAlerts || {}),
      deliveries: [...deliveries.filter((item) => item.key !== key), { key, status, attemptedAt }].slice(-60)
    };
  });
}

/** Invio push (VAPID dal server) a tutti i dispositivi iscritti dell'utente. */
async function sendPushToUser(userId, message) {
  const vapid = vapidConfig(process.env);
  if (!vapid.configured) return { skipped: 'vapid', sent: 0, failed: 0, removed: 0 };
  const state = await getState(userId);
  const subs = normalizePushSubscriptions(state.trainingAlerts?.pushSubscriptions);
  if (!subs.length) return { skipped: 'nessun-dispositivo', sent: 0, failed: 0, removed: 0 };
  let payload;
  try { payload = pushAlertPayload(message); }
  catch { return { skipped: 'payload', sent: 0, failed: 0, removed: 0 }; }
  const campaign = await sendPushCampaign(subs, payload, vapid);
  const lastPush = { at: new Date().toISOString(), kind: message.kind, ok: campaign.sent > 0, sent: campaign.sent, failed: campaign.failed };
  await mutateState(userId, (st) => {
    const keptIds = new Set(campaign.kept.map((item) => item.id));
    const current = normalizePushSubscriptions(st.trainingAlerts?.pushSubscriptions);
    st.trainingAlerts = { ...(st.trainingAlerts || {}), pushSubscriptions: current.filter((item) => keptIds.has(item.id)), pushLast: lastPush };
  });
  logEvent(campaign.sent > 0 ? 'info' : 'warn', 'push-invio', { kind: message.kind, sent: campaign.sent, failed: campaign.failed, removed: campaign.removed });
  return { ...campaign, ok: lastPush.ok };
}
const SYNC_INCREMENTAL_DAYS = 21;
function syncOldestFrom(lastSyncAt) {
  const base = lastSyncAt ? new Date(lastSyncAt) : null;
  const ref = base && !Number.isNaN(base.getTime()) ? base : new Date();
  const d = new Date(ref.getTime() - SYNC_INCREMENTAL_DAYS * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}
function resourceErrorList(resources) {
  return (resources || []).map((r) => `${r.resource}: ${r.error}`).join('; ');
}
/** Registra esito sync in state.syncMeta (server-owned): freschezza, backoff, diagnostica strumenti. */
async function recordSyncOutcome(userId, provider, outcome) {
  try {
    await mutateState(userId, (state) => {
      const all = state.syncMeta && typeof state.syncMeta === 'object' ? state.syncMeta : {};
      state.syncMeta = { ...all, [provider]: recordSyncMeta(all[provider], outcome) };
      return { state };
    });
  } catch { /* meta best-effort: mai far fallire un sync riuscito */ }
}
const syncInFlight = new Map();
/** Un solo sync per utente+provider alla volta: i duplicati condividono la stessa promessa. */
function dedupeSync(userId, provider, fn) {
  const key = `${userId}:${provider}`;
  if (syncInFlight.has(key)) return syncInFlight.get(key);
  const promise = Promise.resolve().then(fn).finally(() => syncInFlight.delete(key));
  syncInFlight.set(key, promise);
  return promise;
}

/** Esegue un sync Intervals.icu e registra l'esecuzione. Incrementale e idempotente. */
async function runIntervalsSyncInner(userId, athleteRef, apiKey, options = {}) {
  const trigger = options.trigger === 'scheduled' ? 'scheduled' : 'manual';
  const startedAt = new Date().toISOString();
  const conn = await getConnection(userId, 'intervals');
  const oldest = options.full ? null : (options.retryOf || syncOldestFrom(conn?.lastSyncAt));
  try {
    const data = await syncIntervals(athleteRef, apiKey, oldest ? { oldest } : {});
    const { state: merged, counts, stateVersion } = await mutateState(userId, async (st) => {
      const result = await mergeIntervals(st, data);
      return { state: result.state, counts: result.counts };
    });
    const resources = Object.entries(data.resources || {}).map(([resource, r]) => ({
      resource, ok: !!r.ok, imported: r.imported || 0, skipped: r.skipped || 0, error: r.error || null
    }));
    const failed = resources.filter((r) => !r.ok);
    const status = failed.length === 0 ? 'ok' : (failed.length === resources.length ? 'error' : 'partial');
    // lastSyncAt avanza solo con sync completo: un parziale non deve creare
    // buchi permanenti nella finestra incrementale successiva.
    await touchConnection(userId, 'intervals', {
      status: status === 'error' ? 'error' : 'connected',
      ...(status === 'ok' ? { lastSyncAt: data.fetchedAt } : {}),
      lastError: failed.length ? resourceErrorList(failed) : null
    });
    const runId = await addSyncRun(userId, 'intervals', status, {
      wellness: counts?.wellness?.added ?? data.wellness.length,
      activities: counts?.activities?.added ?? data.activities.length,
      events: counts?.events?.added ?? data.events.length
    }, failed.length ? resourceErrorList(failed) : null, {
      startedAt,
      trigger,
      range: data.range,
      resources
    });
    return { ok: true, runId, status, trigger, state: merged, stateVersion, counts, range: data.range, resources, fetchedAt: data.fetchedAt };
  } catch (err) {
    const message = String(err.message || err);
    await touchConnection(userId, 'intervals', { status: 'error', lastError: message }).catch(() => {});
    const runId = await addSyncRun(userId, 'intervals', 'error', {}, message, {
      startedAt,
      trigger,
      resources: options.retryOf ? [{ resource: 'intervals', ok: false, imported: 0, error: message }] : undefined
    });
    return { ok: false, runId, status: 'error', trigger, error: message };
  }
}
async function runIntervalsSync(userId, athleteRef, apiKey, options = {}) {
  return dedupeSync(userId, 'intervals', async () => {
    const result = await runIntervalsSyncInner(userId, athleteRef, apiKey, options);
    await recordSyncOutcome(userId, 'intervals', result.ok && result.status === 'ok'
      ? { ok: true, at: result.fetchedAt || new Date().toISOString() }
      : { ok: false, error: result.error || 'Sync parziale: vedi cronologia.' });
    return result;
  });
}

/** Esegue un sync Garmin Connect (Personal API) e registra l'esecuzione. */
async function runGarminSyncInner(userId, apiKey, options = {}) {
  const trigger = options.trigger === 'scheduled' ? 'scheduled' : 'manual';
  const startedAt = new Date().toISOString();
  const conn = await getConnection(userId, 'garmin');
  const backfill = !options.retryOf && (options.full === true || !conn?.lastSyncAt);
  const oldest = options.retryOf || (backfill ? garminBackfillStart(new Date().toISOString().slice(0, 10)) : syncOldestFrom(conn?.lastSyncAt));
  try {
    const data = await syncGarmin(apiKey, { oldest });
    const { state: merged, counts, stateVersion } = await mutateState(userId, async (st) => {
      const result = await mergeIntervals(st, data);
      return { state: result.state, counts: result.counts };
    });
    const resources = data.resources.map((r) => ({ resource: r.resource, ok: !!r.ok, imported: r.imported || 0, skipped: r.skipped || 0, error: r.error || null }));
    const failed = resources.filter((r) => !r.ok);
    const status = failed.length === 0 ? 'ok' : (failed.length === resources.length ? 'error' : 'partial');
    await touchConnection(userId, 'garmin', {
      status: status === 'error' ? 'error' : 'connected',
      ...(status === 'ok' ? { lastSyncAt: data.fetchedAt } : {}),
      lastError: failed.length ? resourceErrorList(failed) : null
    });
    const runId = await addSyncRun(userId, 'garmin', status, {
      wellness: counts?.wellness?.added ?? data.wellness.length,
      activities: counts?.activities?.added ?? data.activities.length
    }, failed.length ? resourceErrorList(failed) : null, {
      startedAt, trigger, range: data.range, resources
    });
    return { ok: true, runId, status, trigger, state: merged, stateVersion, counts, range: data.range, resources, fetchedAt: data.fetchedAt };
  } catch (err) {
    const message = String(err?.message || err);
    await touchConnection(userId, 'garmin', { status: 'error', lastError: message }).catch(() => {});
    const runId = await addSyncRun(userId, 'garmin', 'error', {}, message, {
      startedAt, trigger,
      resources: options.retryOf ? [{ resource: 'garmin', ok: false, imported: 0, error: message }] : undefined
    });
    return { ok: false, runId, status: 'error', trigger, error: message };
  }
}
async function runGarminSync(userId, apiKey, options = {}) {
  return dedupeSync(userId, 'garmin', async () => {
    const result = await runGarminSyncInner(userId, apiKey, options);
    await recordSyncOutcome(userId, 'garmin', result.ok && result.status === 'ok'
      ? { ok: true, at: result.fetchedAt || new Date().toISOString() }
      : { ok: false, error: result.error || 'Sync parziale: vedi cronologia.' });
    return result;
  });
}

/** Esegue un sync Oura (API v2) e registra l'esecuzione. */
async function runOuraSyncInner(userId, token, options = {}) {
  const trigger = options.trigger === 'scheduled' ? 'scheduled' : 'manual';
  const startedAt = new Date().toISOString();
  const conn = await getConnection(userId, 'oura');
  const backfill = !options.retryOf && (options.full === true || !conn?.lastSyncAt);
  const oldest = options.retryOf || (backfill ? ouraBackfillStart(new Date().toISOString().slice(0, 10)) : syncOldestFrom(conn?.lastSyncAt));
  try {
    const data = await syncOura(token, { oldest });
    const { state: merged, counts, stateVersion } = await mutateState(userId, async (st) => {
      const result = await mergeIntervals(st, data);
      return { state: result.state, counts: result.counts };
    });
    const resources = data.resources.map((r) => ({ resource: r.resource, ok: !!r.ok, imported: r.imported || 0, skipped: r.skipped || 0, error: r.error || null }));
    const failed = resources.filter((r) => !r.ok);
    const status = failed.length === 0 ? 'ok' : (failed.length === resources.length ? 'error' : 'partial');
    await touchConnection(userId, 'oura', {
      status: status === 'error' ? 'error' : 'connected',
      ...(status === 'ok' ? { lastSyncAt: data.fetchedAt } : {}),
      lastError: failed.length ? resourceErrorList(failed) : null
    });
    const runId = await addSyncRun(userId, 'oura', status, {
      wellness: counts?.wellness?.added ?? data.wellness.length
    }, failed.length ? resourceErrorList(failed) : null, {
      startedAt, trigger, range: data.range, resources
    });
    return { ok: true, runId, status, trigger, state: merged, stateVersion, counts, range: data.range, resources, fetchedAt: data.fetchedAt };
  } catch (err) {
    const message = String(err?.message || err);
    await touchConnection(userId, 'oura', { status: 'error', lastError: message }).catch(() => {});
    const runId = await addSyncRun(userId, 'oura', 'error', {}, message, {
      startedAt, trigger,
      resources: options.retryOf ? [{ resource: 'oura', ok: false, imported: 0, error: message }] : undefined
    });
    return { ok: false, runId, status: 'error', trigger, error: message };
  }
}
async function runOuraSync(userId, token, options = {}) {
  return dedupeSync(userId, 'oura', async () => {
    const result = await runOuraSyncInner(userId, token, options);
    await recordSyncOutcome(userId, 'oura', result.ok && result.status === 'ok'
      ? { ok: true, at: result.fetchedAt || new Date().toISOString() }
      : { ok: false, error: result.error || 'Sync parziale: vedi cronologia.' });
    return result;
  });
}

/** Sorgenti MCP collegate, con URL e strumento scelti (letti dalla colonna scopes). */
async function mcpSources(userId) {
  const conns = (await listConnections(userId)).filter((c) => isMcpProvider(c.provider));
  const syncMeta = (await getState(userId).catch(() => null))?.syncMeta || {};
  const out = [];
  for (const conn of conns) {
    const full = await getConnection(userId, conn.provider);
    const meta = decodeMcpMeta(full?.scopes || conn.scopes);
    out.push({
      provider: conn.provider,
      label: providerLabel(conn.provider, conn.athleteRef),
      url: meta.url,
      tool: meta.tool,
      tools: meta.tools,
      oauth: meta.oauth === true,
      status: conn.status,
      lastSyncAt: conn.lastSyncAt,
      lastError: conn.lastError,
      syncMeta: syncMeta[conn.provider] || null,
      freshness: syncDecision({ lastSyncAt: conn.lastSyncAt, meta: syncMeta[conn.provider] })
    });
  }
  return out;
}
/** Riscrive il solo segreto (token semplice o blob OAuth) conservando gli altri campi. */
async function saveMcpCredential(userId, provider, conn, secret) {
  await saveConnection(userId, provider, {
    category: conn.category || 'recovery',
    authType: conn.authType || 'bearer',
    athleteRef: conn.athleteRef || providerLabel(provider),
    encryptedSecret: encryptSecret(secret),
    encryptedToken: conn.encryptedToken || null,
    encryptedRefresh: conn.encryptedRefresh || null,
    scopes: conn.scopes || [],
    status: conn.status || 'connected',
    lastSyncAt: conn.lastSyncAt || null,
    lastError: conn.lastError || null
  });
}
/** Rinnova il token OAuth della sorgente e salva il nuovo blob cifrato. */
async function refreshMcpCredential(userId, provider, conn, stored) {
  const fresh = await refreshOAuthToken({
    tokenEndpoint: stored.tokenEndpoint, refreshToken: stored.refreshToken,
    clientId: stored.clientId, clientSecret: stored.clientSecret, resource: stored.resource
  });
  const next = {
    ...stored,
    accessToken: fresh.accessToken,
    refreshToken: fresh.refreshToken || stored.refreshToken,
    expiresAt: expiresAtFrom(fresh.expiresIn)
  };
  await saveMcpCredential(userId, provider, conn, serializeTokenBlob(next));
  return next;
}
/** Access token valido per la sorgente, rinnovandolo se è OAuth e sta per scadere. */
async function mcpAccessToken(userId, provider, conn, stored) {
  if (!stored) return null;
  if (stored.kind !== 'oauth') return stored.accessToken;
  if (!tokenNeedsRefresh(stored) || !stored.refreshToken) return stored.accessToken;
  return (await refreshMcpCredential(userId, provider, conn, stored)).accessToken;
}
/**
 * Strumenti di una sorgente MCP già collegata, con il token salvato sul server
 * (token semplice o OAuth, rinnovato una volta se il server lo rifiuta).
 */
async function mcpConnectionTools(userId, provider) {
  const conn = await getConnection(userId, provider);
  if (!conn) { const err = new Error('Sorgente MCP non collegata: aggiungila da Integrazioni.'); err.status = 404; err.code = 'not_found'; throw err; }
  const meta = decodeMcpMeta(conn.scopes);
  if (!meta.url) { const err = new Error('URL del server MCP mancante: ricollega la sorgente.'); err.status = 400; err.code = 'url'; throw err; }
  const stored = parseTokenBlob(decryptSecret(conn.encryptedSecret));
  const token = await mcpAccessToken(userId, provider, conn, stored);
  try {
    return { conn, meta, tools: await mcpTools(meta.url, token) };
  } catch (err) {
    if (err?.status !== 401 || stored?.kind !== 'oauth' || !stored.refreshToken) throw err;
    const next = await refreshMcpCredential(userId, provider, conn, stored);
    return { conn, meta, tools: await mcpTools(meta.url, next.accessToken) };
  }
}
/** Esegue un sync da un server MCP e registra l'esecuzione come quelle di Intervals.icu. */
async function runMcpSyncInner(userId, provider, options = {}) {
  const trigger = options.trigger === 'scheduled' ? 'scheduled' : 'manual';
  const startedAt = new Date().toISOString();
  const conn = await getConnection(userId, provider);
  const label = providerLabel(provider, conn?.athleteRef);
  const meta = decodeMcpMeta(conn?.scopes);
  const tool = String(options.tool || meta.tool || '').trim();
  const recordError = async (message) => {
    await touchConnection(userId, provider, { status: 'error', lastError: message }).catch(() => {});
    const runId = await addSyncRun(userId, provider, 'error', {}, message, {
      startedAt,
      trigger,
      resources: [{ resource: tool || label, ok: false, imported: 0, error: message }]
    });
    return { ok: false, runId, status: 'error', trigger, error: message };
  };
  if (!conn) return { ok: false, status: 'error', error: 'Sorgente MCP non collegata: aggiungila da Integrazioni.' };
  if (!meta.url) return await recordError('URL del server MCP mancante: ricollega la sorgente.');
  if (!tool) return await recordError('Nessuno strumento MCP scelto: apri Integrazioni e scegli quale usare per il sync.');
  try {
    const timezone = resolveTimezone((await getState(userId).catch(() => null))?.profile);
    const stored = parseTokenBlob(decryptSecret(conn.encryptedSecret));
    let token = await mcpAccessToken(userId, provider, conn, stored);
    let data = null;
    try {
      data = await syncMcpSource({ url: meta.url, token, tool, days: options.days, source: provider, timezone });
    } catch (err) {
      // Un 401 con refresh token disponibile significa token scaduto: si rinnova e si riprova una volta.
      if (err?.status !== 401 || stored?.kind !== 'oauth' || !stored.refreshToken) throw err;
      const next = await refreshMcpCredential(userId, provider, conn, stored);
      token = next.accessToken;
      data = await syncMcpSource({ url: meta.url, token, tool, days: options.days, source: provider, timezone });
    }
    const { state: merged, counts, stateVersion } = await mutateState(userId, async (st) => {
      const result = await mergeIntervals(st, { fetchedAt: data.fetchedAt, wellness: data.rows, activities: [], events: [] });
      return { state: result.state, counts: result.counts };
    });
    const added = counts?.wellness?.added ?? data.rows.length;
    const range = { wellness: { oldest: String(data.rows[0]?.date || ''), newest: String(data.rows[data.rows.length - 1]?.date || '') } };
    await touchConnection(userId, provider, { status: 'connected', lastSyncAt: data.fetchedAt, lastError: null });
    const runId = await addSyncRun(userId, provider, 'ok', { wellness: added }, null, {
      startedAt,
      trigger,
      range,
      resources: [{ resource: (data.toolsUsed?.length ? data.toolsUsed.join('+') : tool), ok: true, imported: data.rows.length, error: null }]
    });
    return { ok: true, runId, status: 'ok', trigger, state: merged, stateVersion, counts, range, rows: data.rows.length, skipped: data.skipped, tool, toolResults: data.toolResults || [], triedTools: data.triedTools || [] };
  } catch (err) {
    // UI/stato: messaggio pulito; dettaglio tecnico grezzo solo nei log sanitizzati.
    if (err?.detail) logEvent('error', 'mcp-sync-provider-error', { provider, tool, detail: err.detail });
    const recorded = await recordError(String(err?.message || err));
    return { ...recorded, toolResults: err?.toolResults || [] };
  }
}
async function runMcpSync(userId, provider, options = {}) {
  return dedupeSync(userId, provider, async () => {
    const result = await runMcpSyncInner(userId, provider, options);
    await recordSyncOutcome(userId, provider, result.ok
      ? { ok: true, tools: result.toolResults?.length ? result.toolResults : null }
      : { ok: false, error: result.error, tools: result.toolResults?.length ? result.toolResults : null });
    return result;
  });
}

/** Chiave e sigillo dello state OAuth: viaggia nel browser, quindi cifrato e autenticato. */
function oauthStateKey() {
  return crypto.createHash('sha256').update(`hah-mcp-oauth:${MCP_SECRET}`).digest();
}
function sealOAuthState(payload) {
  return sealState({ ...payload, ts: Date.now() }, oauthStateKey());
}
function openOAuthState(state) {
  return openState(state, oauthStateKey());
}
function oauthRedirectUri(req) {
  return `${appUrlFromReq(req).replace(/\/+$/, '')}/api/connections/mcp/oauth/callback`;
}
/** Ritorno all’app dal callback OAuth: mai una pagina JSON grezza nel browser. */
function redirectToApp(res, query) {
  res.writeHead(302, { Location: `/?${query}`, 'Cache-Control': 'no-store' });
  res.end();
}
/** State OAuth dei provider AI: chiave dedicata, distinta da quella MCP. */
function aiOAuthStateKey() {
  return crypto.createHash('sha256').update(`hah-ai-oauth:${MCP_SECRET}`).digest();
}
function sealAiOAuthState(payload) {
  return sealState({ ...payload, ts: Date.now() }, aiOAuthStateKey());
}
function openAiOAuthState(state) {
  return openState(state, aiOAuthStateKey());
}

/**
 * Chat con un provider AI: decifra il segreto (API key o blob OAuth), rinnova
 * il token OAuth quando sta per scadere o viene rifiutato, e riprova una volta.
 */
async function runProviderChat(user, provider, history, ctx) {
  const raw = decryptSecret(provider.encryptedApiKey);
  let blob = parseTokenBlob(raw);
  const refresh = async () => {
    const tokens = await refreshAiOAuthToken(provider.kind, { refreshToken: blob?.refreshToken });
    const next = aiOAuthTokenBlob({ ...tokens, refreshToken: tokens.refreshToken || blob?.refreshToken });
    const encrypted = encryptSecret(next);
    await saveAiProvider(user.id, { id: provider.id, name: provider.name, kind: provider.kind, baseUrl: provider.baseUrl, model: provider.model, encryptedApiKey: encrypted });
    await audit(user.id, 'ai.provider.oauth.refresh', 'ai_provider', provider.id, { kind: provider.kind });
    blob = parseTokenBlob(next);
    return next;
  };
  let secret = raw;
  if (blob?.kind === 'oauth' && tokenNeedsRefresh(blob)) secret = await refresh();
  try {
    return await chatWithProvider(provider, secret, history, ctx);
  } catch (err) {
    if (err?.code === 'ai_oauth' && blob?.kind === 'oauth' && blob.refreshToken) {
      const next = await refresh();
      return chatWithProvider(provider, next, history, ctx);
    }
    throw err;
  }
}

let nightlyRun = null;
const cronMarks = { nightly: '', weekly: '', monthly: '', diary: '' };
function runNightly() {
  if (nightlyRun) return nightlyRun;
  nightlyRun = executeNightly().finally(() => { nightlyRun = null; });
  return nightlyRun;
}
async function executeNightly() {
  if (!isGraphQLMode()) return { skipped: 'database', synced: 0, errors: 0 };
  const conns = await listIntervalsConnections();
  const out = { synced: 0, errors: 0 };
  for (const conn of conns) {
    const apiKey = decryptSecret(conn.encryptedSecret);
    if (!apiKey || !conn.athleteRef) continue;
    const r = await runIntervalsSync(conn.userId, conn.athleteRef, apiKey, { trigger: 'scheduled' });
    if (r.ok) out.synced += 1;
    if (!r.ok || r.status !== 'ok') out.errors += 1;
  }
  const garminConns = await listGarminConnections();
  for (const conn of garminConns) {
    const apiKey = decryptSecret(conn.encryptedSecret);
    if (!apiKey) continue;
    const r = await runGarminSync(conn.userId, apiKey, { trigger: 'scheduled' });
    if (r.ok) out.synced += 1;
    if (!r.ok || r.status !== 'ok') out.errors += 1;
  }
  const ouraConns = await listOuraConnections();
  for (const conn of ouraConns) {
    const token = decryptSecret(conn.encryptedSecret);
    if (!token) continue;
    const r = await runOuraSync(conn.userId, token, { trigger: 'scheduled' });
    if (r.ok) out.synced += 1;
    if (!r.ok || r.status !== 'ok') out.errors += 1;
  }
  const mcpConns = await listMcpConnections();
  for (const conn of mcpConns) {
    const r = await runMcpSync(conn.userId, conn.provider, { trigger: 'scheduled' });
    if (r.ok) out.synced += 1;
    if (!r.ok || r.status !== 'ok') out.errors += 1;
  }
  return out;
}
let weeklyRecapRun = null;
function runWeeklyRecap() {
  if (weeklyRecapRun) return weeklyRecapRun;
  weeklyRecapRun = executeWeeklyRecap().finally(() => { weeklyRecapRun = null; });
  return weeklyRecapRun;
}
async function executeWeeklyRecap() {
  if (!isGraphQLMode()) return { skipped: 'database', sent: 0, simulated: 0, failed: 0, skippedUsers: 0 };
  const profiles = await listProfiles();
  const out = { sent: 0, simulated: 0, failed: 0, skippedUsers: 0 };
  for (const profile of profiles) {
    let attemptedAt = null;
    try {
      let state = await getState(profile.id);
      const period = weekRecapPeriod(new Date(), resolveTimezone(state?.profile));
      const prefs = normalizeTrainingAlertPreferences(state.preferences?.trainingAlerts);
      if (!prefs.weeklyRecap) {
        out.skippedUsers += 1;
        continue;
      }
      const previous = state.trainingAlerts?.weeklyRecap;
      if (previous?.period === period) {
        if (hasWeeklyRecapAttempt(previous, period)) out.skippedUsers += 1;
        else if (isStaleSending(previous)) {
          await saveWeeklyRecapAttempt(profile.id, period, 'failed', previous.attemptedAt);
          out.failed += 1;
        }
        continue;
      }
      attemptedAt = new Date().toISOString();
      await saveWeeklyRecapAttempt(profile.id, period, 'sending', attemptedAt);
      const recapText = weekRecapText(state, profile.displayName);
      const result = profile.email
        ? await sendRecapEmail(profile.email, 'Health Athlete AI Hub — recap settimana', recapText)
        : { ok: false };
      await saveWeeklyRecapAttempt(profile.id, period, result.simulated ? 'simulated' : result.ok ? 'sent' : 'failed', attemptedAt);
      if (result.simulated) out.simulated += 1;
      else if (result.ok) out.sent += 1;
      else out.failed += 1;
      if (prefs.push) {
        await sendPushToUser(profile.id, { kind: 'weekly-recap', title: 'Recap settimanale', text: recapText, url: '/' }).catch((err) => {
          logEvent('warn', 'push-errore', { kind: 'weekly-recap', message: String((err && err.message) || err) });
        });
      }
    } catch {
      out.failed += 1;
      if (attemptedAt) await saveWeeklyRecapAttempt(profile.id, period, 'failed', attemptedAt).catch(() => {});
    }
  }
  return out;
}
let monthlyRecapRun = null;
function runMonthlyRecap() {
  if (monthlyRecapRun) return monthlyRecapRun;
  monthlyRecapRun = executeMonthlyRecap().finally(() => { monthlyRecapRun = null; });
  return monthlyRecapRun;
}
async function executeMonthlyRecap() {
  if (!isGraphQLMode()) return { skipped: 'database', sent: 0, simulated: 0, failed: 0, skippedUsers: 0 };
  const now = new Date();
  const period = monthlyCycleKey(now, DEFAULT_TIMEZONE);
  const profiles = await listProfiles();
  const out = { sent: 0, simulated: 0, failed: 0, skippedUsers: 0 };
  for (const profile of profiles) {
    let attemptedAt = null;
    try {
      const state = await getState(profile.id);
      const prefs = normalizeTrainingAlertPreferences(state.preferences?.trainingAlerts);
      if (!prefs.monthlyRecap) {
        out.skippedUsers += 1;
        continue;
      }
      const previous = state.trainingAlerts?.monthlyRecap;
      if (previous?.period === period) {
        if (hasMonthlyRecapAttempt(previous, period)) out.skippedUsers += 1;
        else if (isStaleSending(previous)) {
          await saveMonthlyRecapAttempt(profile.id, period, 'failed', previous.attemptedAt);
          out.failed += 1;
        }
        continue;
      }
      attemptedAt = new Date().toISOString();
      await saveMonthlyRecapAttempt(profile.id, period, 'sending', attemptedAt);
      const weekNotes = await listWeekNotes(profile.id);
      const analysisNotes = await listAnalysisNotes(profile.id);
      const recap = monthlyRecapContent({
        state,
        name: profile.displayName,
        month: period,
        today: isoDayInTimezone(0, resolveTimezone(state?.profile), now),
        weekNotes,
        analysisNotes
      });
      if (!recap) throw new Error('Recap mensile non disponibile.');
      const result = profile.email
        ? await sendRecapEmail(profile.email, recap.subject, recap.text)
        : { ok: false };
      await saveMonthlyRecapAttempt(profile.id, period, result.simulated ? 'simulated' : result.ok ? 'sent' : 'failed', attemptedAt);
      if (result.simulated) out.simulated += 1;
      else if (result.ok) out.sent += 1;
      else out.failed += 1;
      if (prefs.push) {
        await sendPushToUser(profile.id, recap.push).catch((err) => {
          logEvent('warn', 'push-errore', { kind: 'monthly-recap', message: String((err && err.message) || err) });
        });
      }
    } catch {
      out.failed += 1;
      if (attemptedAt) await saveMonthlyRecapAttempt(profile.id, period, 'failed', attemptedAt).catch(() => {});
    }
  }
  return out;
}
let diaryReminderRun = null;
function runDiaryReminders() {
  if (diaryReminderRun) return diaryReminderRun;
  diaryReminderRun = executeDiaryReminders().finally(() => { diaryReminderRun = null; });
  return diaryReminderRun;
}
async function executeDiaryReminders() {
  if (!isGraphQLMode()) return { skipped: 'database', sent: 0, simulated: 0, failed: 0, skippedUsers: 0 };
  const now = new Date();
  const profiles = await listProfiles();
  const out = { sent: 0, simulated: 0, failed: 0, skippedUsers: 0 };
  for (const profile of profiles) {
    let attemptedAt = null;
    let period = '';
    try {
      const state = await getState(profile.id);
      const prefs = normalizeTrainingAlertPreferences(state.preferences?.trainingAlerts);
      if (!prefs.diaryReminder) {
        out.skippedUsers += 1;
        continue;
      }
      const check = diaryReminderCheck(state, now);
      if (!check.due) {
        out.skippedUsers += 1;
        continue;
      }
      period = check.period;
      const previous = state.trainingAlerts?.diaryReminder;
      if (previous?.period === period) {
        if (hasDiaryReminderAttempt(previous, period, now)) out.skippedUsers += 1;
        else if (isStaleSending(previous)) {
          await saveDiaryReminderAttempt(profile.id, period, 'failed', previous.attemptedAt);
          out.failed += 1;
        }
        continue;
      }
      attemptedAt = new Date().toISOString();
      await saveDiaryReminderAttempt(profile.id, period, 'sending', attemptedAt);
      const content = diaryReminderContent(profile, period);
      if (!content) throw new Error('Promemoria diario non disponibile.');
      const result = profile.email
        ? await sendRecapEmail(profile.email, content.subject, content.text)
        : { ok: false };
      await saveDiaryReminderAttempt(profile.id, period, result.simulated ? 'simulated' : result.ok ? 'sent' : 'failed', attemptedAt);
      if (result.simulated) out.simulated += 1;
      else if (result.ok) out.sent += 1;
      else out.failed += 1;
      if (prefs.push) {
        await sendPushToUser(profile.id, content.push).catch((err) => {
          logEvent('warn', 'push-errore', { kind: 'diary-reminder', message: String((err && err.message) || err) });
        });
      }
    } catch {
      out.failed += 1;
      if (attemptedAt && period) await saveDiaryReminderAttempt(profile.id, period, 'failed', attemptedAt).catch(() => {});
    }
  }
  return out;
}
let trainingAlertsRun = null;
function runTrainingAlerts() {
  if (trainingAlertsRun) return trainingAlertsRun;
  trainingAlertsRun = executeTrainingAlerts().finally(() => { trainingAlertsRun = null; });
  return trainingAlertsRun;
}
async function executeTrainingAlerts() {
  if (!isGraphQLMode()) return { skipped: 'database', sent: 0, simulated: 0, failed: 0, skippedUsers: 0 };
  const profiles = await listProfiles();
  const out = { sent: 0, simulated: 0, failed: 0, skippedUsers: 0 };
  for (const profile of profiles) {
    try {
      let state = await getState(profile.id);
      const candidates = trainingAlertCandidates(state);
      let eligible = false;
      for (const candidate of candidates) {
        const preference = candidate.type === 'hard-workout' ? 'hardWorkoutReminder' : 'lowReadiness';
        state = await getState(profile.id);
        const prefs = normalizeTrainingAlertPreferences(state.preferences?.trainingAlerts);
        if (!prefs[preference]) continue;
        eligible = true;
        const deliveries = Array.isArray(state.trainingAlerts?.deliveries) ? state.trainingAlerts.deliveries : [];
        const previous = deliveries.find((item) => item.key === candidate.key);
        if (previous && isStaleSending(previous)) {
          await saveTrainingAlertAttempt(profile.id, candidate.key, 'failed', previous.attemptedAt);
          out.failed += 1;
        } else if (!hasTrainingAlertAttempt(deliveries, candidate.key)) {
          const attemptedAt = new Date().toISOString();
          await saveTrainingAlertAttempt(profile.id, candidate.key, 'sending', attemptedAt);
          const email = trainingAlertEmail(profile, candidate);
          const result = profile.email ? await sendRecapEmail(profile.email, email.subject, email.text) : { ok: false };
          await saveTrainingAlertAttempt(profile.id, candidate.key, result.simulated ? 'simulated' : result.ok ? 'sent' : 'failed', attemptedAt);
          if (result.simulated) out.simulated += 1;
          else if (result.ok) out.sent += 1;
          else out.failed += 1;
        }
        if (!prefs.push) continue;
        const pushKey = pushDeliveryKey(candidate.key);
        const latest = await getState(profile.id);
        const pushDeliveries = Array.isArray(latest.trainingAlerts?.deliveries) ? latest.trainingAlerts.deliveries : [];
        if (hasTrainingAlertAttempt(pushDeliveries, pushKey)) continue;
        const pushAt = new Date().toISOString();
        await saveTrainingAlertAttempt(profile.id, pushKey, 'sending', pushAt);
        const email = trainingAlertEmail(profile, candidate);
        const push = await sendPushToUser(profile.id, { kind: candidate.type, title: email.subject, text: email.text, url: '/' }).catch((err) => {
          logEvent('warn', 'push-errore', { kind: candidate.type, message: String((err && err.message) || err) });
          return null;
        });
        if (push && !push.skipped) {
          await saveTrainingAlertAttempt(profile.id, pushKey, push.ok ? 'sent' : 'failed', pushAt);
        } else {
          // VAPID mancanti o nessun dispositivo: il prossimo cron riprova.
          await mutateState(profile.id, (st) => {
            const list = Array.isArray(st.trainingAlerts?.deliveries) ? st.trainingAlerts.deliveries : [];
            st.trainingAlerts = { ...(st.trainingAlerts || {}), deliveries: list.filter((item) => item.key !== pushKey) };
          });
        }
      }
      if (!eligible) out.skippedUsers += 1;
    } catch { out.failed += 1; }
  }
  return out;
}
const MCP_SECRET = process.env.MCP_TOKEN_SECRET || process.env.TOKEN_ENCRYPTION_KEY || crypto.randomBytes(32).toString('hex');
function mcpToken(userId, version) {
  return mcpTokenFor(userId, version, MCP_SECRET);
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
  const today = isoDay(0, resolveTimezone(st?.profile));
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
    const comparison = weekPlanVsActual(evs, acts, st.analyses, from, to);
    return {
      from, to,
      comparison,
      sportLoad: weekSportLoad(comparison),
      sessionGoal: sessionGoalProgress(comparison, st.preferences?.weeklySessionGoal),
      recovery: recoverySummary(wl, from, to),
      findings: checkWeek({ events: evs.filter((e) => e.date >= from && e.date <= to), activities: acts, wellness: wl, weightKg: resolveWeight(st).kg, proteinPerKg: st.diet?.proteinPerKg }).findings,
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
    return reply({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'health-athlete-ai-hub', version: APP_VERSION } });
  }
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: MCP_TOOLS });
  if (method === 'tools/call') {
    const name = String(msg?.params?.name || '');
    const args = msg?.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {};
    try {
      const out = await mcpCall(uid, name, args);
      await audit(uid, 'mcp.tool.call', 'mcp', null, { tool: name, ok: true });
      return reply({ content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], isError: false });
    } catch (err) {
      await audit(uid, 'mcp.tool.call', 'mcp', null, { tool: name, ok: false });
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
      headers: { 'Content-Type': 'application/json', 'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${key}, sentry_client=health-athlete-ai-hub/${APP_VERSION}` },
      body: JSON.stringify({ event_id: eventId, timestamp: new Date().toISOString(), platform: 'javascript', level: 'error', logger: 'client', message: payload.message, tags: { app: payload.app }, extra: { where: payload.where, stack: payload.stack } }),
      redirect: 'error', signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) logEvent('error', 'sentry-forward-failed', { status: res.status });
  } catch (err) { logEvent('error', 'sentry-forward-failed', { errorName: err.name || 'Error', message: String(err.message || err), stack: String(err.stack || '').split('\n').slice(0, 4).join(' | ') }); }
}

async function handleRequest(req, res) {
  const url = new URL(req.url || '/', appUrlFromReq(req));
  const p = url.pathname;
  const method = req.method || 'GET';
  const mutating = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
  if (p.startsWith('/api/') && mutating && p !== '/api/cron' && !isSameOriginRequest(req, APP_URL)) {
    return sendError(res, 403, 'origin', 'Richiesta non consentita.');
  }

  if (p === '/api/health') return sendJson(res, 200, healthPayload({ version: APP_VERSION, graphql: isGraphQLMode(), demo: DEMO_ENABLED, encryptionConfigured: encryptionStatus().configured, authConfigured: !!AUTH_URL, uptimeSec: process.uptime(), cronSecretChars: trimmedCronSecret(process.env.CRON_SECRET).length }));

  if (p === '/api/client-error' && method === 'POST') {
    if (!enforceRateLimit(req, res, RATE_LIMITERS.clientError)) return;
    let body;
    try { body = await readJson(req, 16 * 1024); } catch (err) { return sendError(res, err.status || 400, 'body', 'Corpo non valido.'); }
    const message = sanitizeLogText(body.message || 'Errore client', 500);
    const where = sanitizeLogText(body.where || '', 200);
    const stack = sanitizeLogText(body.stack || '', 2000);
    logEvent('error', 'client-error', { requestId: req.requestId, message, where });
    const dsn = process.env.SENTRY_DSN || '';
    const forwarded = !!dsn && sentryDedupe.first(`${message}\n${where}`);
    if (forwarded) void forwardSentry(dsn, { message, where, stack, app: 'health-athlete-ai-hub' });
    return sendJson(res, 200, { ok: true, forwarded });
  }

  if (p === '/api/config' && method === 'GET') {
    const databaseReady = isGraphQLMode();
    const encryption = encryptionStatus();
    const adminReady = !!String(process.env.NHOST_GRAPHQL_ADMIN_SECRET || '').trim();
    const authReady = !!AUTH_URL && databaseReady && adminReady && (process.env.NODE_ENV !== 'production' || encryption.configured);
    return sendJson(res, 200, {
      appName: 'Health Athlete AI Hub', authUrl: AUTH_URL && databaseReady ? AUTH_URL : null,
      backendReady: databaseReady || DEMO_ENABLED, authReady, adminReady, demo: DEMO_ENABLED, nhostConfigured: authReady,
      encryption, freeProviders: ['openfoodfacts', 'open-meteo', 'intervals', 'local-coach']
    });
  }

  if (p === '/api/auth/callback' && method === 'POST') {
    if (!enforceRateLimit(req, res, RATE_LIMITERS.authCallback)) return;
    if (!AUTH_URL) return sendError(res, 503, 'auth_config', 'Nhost Auth non configurato.');
    if (!isGraphQLMode()) return sendError(res, 503, 'graphql', 'Nhost GraphQL non configurato: autenticazione disattivata.');
    if (process.env.NODE_ENV === 'production' && !encryptionStatus().configured) return sendError(res, 503, 'encryption', 'TOKEN_ENCRYPTION_KEY valida obbligatoria in produzione.');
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
    // Nessun endpoint di sign-out/revoca Nhost documentato nel repo: non si indovina.
    // Il cookie viene cancellato e la sessione scade comunque entro 30 giorni (exp).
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
    if (!enforceRateLimit(req, res, RATE_LIMITERS.mcp)) return;
    const header = String(req.headers.authorization || '');
    const bearer = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const token = bearer || String(req.headers['x-api-key'] || '').trim();
    const parsed = parseMcpToken(token, MCP_SECRET);
    if (!parsed) return sendJson(res, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Token MCP non valido.' } });
    if (!enforceRateLimit(req, res, RATE_LIMITERS.mcp, parsed.userId)) return;
    const msg = await readJson(req, 256 * 1024);
    return await withGraphQLAdmin(async () => {
      const state = await getState(parsed.userId);
      if (normalizeMcpTokenVersion(state.preferences?.mcpTokenVersion) !== parsed.version) {
        return sendJson(res, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Token MCP revocato: copia quello attuale da Integrazioni.' } });
      }
      return mcpHandle(res, msg, parsed.userId);
    });
  }
  if (p === '/mcp' && method === 'GET') { res.writeHead(405, { Allow: 'POST' }); res.end(); return; }

  if (!p.startsWith('/api/')) return await serveStatic(req, res, p);

  if (p === '/api/cron') {
    if (method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendError(res, 405, 'method', 'Metodo non consentito.');
    }
    if (!isAuthorizedCronRequest(req, process.env.CRON_SECRET)) {
      logEvent('warn', 'cron-rifiutato', { requestId: req.requestId, ...cronSecretLengths(req, process.env.CRON_SECRET) });
      return sendError(res, 403, 'cron', 'Chiave cron non valida.');
    }
    // Segna i job eseguiti e salta quelli già fatti dall'istanza (cron in-process
    // o chiamate precedenti): niente doppio sync quando il ping sveglia Render.
    const now = new Date();
    const day = dayInTimezone(now, DEFAULT_TIMEZONE);
    const weekKey = weeklyCycleKey(now, DEFAULT_TIMEZONE);
    const nightly = cronMarks.nightly === day ? { skipped: 'gia-eseguito' } : await withGraphQLAdmin(() => runNightly());
    if (!nightly?.skipped) cronMarks.nightly = day;
    const alerts = await withGraphQLAdmin(() => runTrainingAlerts());
    const weekly = url.searchParams.get('weekly') === '1'
      ? (cronMarks.weekly === weekKey ? { skipped: 'gia-eseguito' } : await withGraphQLAdmin(() => runWeeklyRecap()))
      : null;
    if (weekly && !weekly.skipped) cronMarks.weekly = weekKey;
    const monthKey = monthlyCycleKey(now, DEFAULT_TIMEZONE);
    const monthly = url.searchParams.get('monthly') === '1'
      ? (cronMarks.monthly === monthKey ? { skipped: 'gia-eseguito' } : await withGraphQLAdmin(() => runMonthlyRecap()))
      : null;
    if (monthly && !monthly.skipped) cronMarks.monthly = monthKey;
    const diaryKey = diaryCheckKey(now, DEFAULT_TIMEZONE);
    const diary = cronMarks.diary === diaryKey ? { skipped: 'gia-eseguito' } : await withGraphQLAdmin(() => runDiaryReminders());
    if (diary && !diary.skipped) cronMarks.diary = diaryKey;
    return sendJson(res, 200, { ok: true, nightly, alerts, weekly, monthly, diary });
  }

  // Callback OAuth (MCP e provider AI): si gestiscono prima della sessione
  // obbligatoria, così una sessione scaduta torna nell’app invece del JSON 401.
  const mcpOAuthCallback = p === '/api/connections/mcp/oauth/callback' && method === 'GET';
  const aiOAuthCallback = p === '/api/ai/oauth/callback' && method === 'GET';
  let user = null;
  try { user = await authenticate(req, res); } catch (err) {
    if (mcpOAuthCallback) return redirectToApp(res, 'mcp=error&reason=auth');
    if (aiOAuthCallback) return redirectToApp(res, 'ai=error&reason=auth');
    return sendError(res, err.status || 401, 'auth', err.message || 'Non autenticato');
  }
  if (!user) {
    if (mcpOAuthCallback) return redirectToApp(res, 'mcp=error&reason=auth');
    if (aiOAuthCallback) return redirectToApp(res, 'ai=error&reason=auth');
    return sendError(res, 401, 'auth', 'Accedi per usare Health Athlete AI Hub.');
  }

  if (method === 'POST') {
    const syncPaths = ['/api/connections/intervals', '/api/connections/intervals/sync', '/api/connections/garmin', '/api/connections/garmin/sync', '/api/connections/oura', '/api/connections/oura/sync', '/api/connections/mcp/tools', '/api/connections/mcp', '/api/connections/mcp/sync', '/api/connections/mcp/oauth/start', '/api/connections/sync-runs/retry', '/api/connections/intervals/sync-runs/retry', '/api/connections/auto-sync'];
    if (syncPaths.includes(p) && !enforceRateLimit(req, res, RATE_LIMITERS.sync, user.id)) return;
    if ((p === '/api/coach/accept' || p === '/api/teams/join') && !enforceRateLimit(req, res, RATE_LIMITERS.invite, user.id)) return;
    if (/^\/api\/chat\/threads\/[^/]+\/messages$/.test(p) && !enforceRateLimit(req, res, RATE_LIMITERS.chat, user.id)) return;
  }

  // Mutazioni autenticate serializzate per utente: niente lost-update tra
  // tab/dispositivi/sync sulla stessa istanza (GET weather scrive lo stato).
  if (mutating || p === '/api/weather') {
    return withUserLock(user.id, () => handleAuthed(req, res, url, p, method, user));
  }
  return handleAuthed(req, res, url, p, method, user);
}

async function handleAuthed(req, res, url, p, method, user) {
  if (p === '/api/me' && method === 'GET') {
    const me = await getMe(user.id);
    const state = await getState(user.id);
    const version = normalizeMcpTokenVersion(state.preferences?.mcpTokenVersion);
    return sendJson(res, 200, { ok: true, ...me, encryption: encryptionStatus(), demo: DEMO_ENABLED, aiOAuthKinds: aiOAuthKinds(), mcp: { url: `${appUrlFromReq(req).replace(/\/+$/, '')}/mcp`, token: mcpToken(user.id, version), version } });
  }
  if (p === '/api/mcp-token/rotate' && method === 'POST') {
    const state = await getState(user.id);
    const version = normalizeMcpTokenVersion(state.preferences?.mcpTokenVersion) + 1;
    state.preferences = { ...(state.preferences || {}), mcpTokenVersion: version };
    await saveState(user.id, state);
    await audit(user.id, 'mcp.token.rotate', 'mcp', null, { version });
    return sendJson(res, 200, { ok: true, mcp: { url: `${appUrlFromReq(req).replace(/\/+$/, '')}/mcp`, token: mcpToken(user.id, version), version } });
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
  if (p === '/api/training-alerts/preferences' && method === 'PUT') {
    const body = await readJson(req, 8 * 1024);
    const input = body.preferences;
    const keys = ['weeklyRecap', 'hardWorkoutReminder', 'lowReadiness'];
    if (!input || typeof input !== 'object' || Array.isArray(input) || keys.some((key) => typeof input[key] !== 'boolean')
      || (input.push !== undefined && typeof input.push !== 'boolean')
      || (input.monthlyRecap !== undefined && typeof input.monthlyRecap !== 'boolean')
      || (input.diaryReminder !== undefined && typeof input.diaryReminder !== 'boolean')) {
      return sendError(res, 400, 'preferences', 'Preferenze degli avvisi non valide.');
    }
    const state = await getState(user.id);
    const current = normalizeTrainingAlertPreferences(state.preferences?.trainingAlerts);
    state.preferences = {
      ...(state.preferences || {}),
      trainingAlerts: normalizeTrainingAlertPreferences({
        ...input,
        push: input.push === undefined ? current.push : input.push,
        monthlyRecap: input.monthlyRecap === undefined ? current.monthlyRecap : input.monthlyRecap,
        diaryReminder: input.diaryReminder === undefined ? current.diaryReminder : input.diaryReminder
      }),
      trainingAlertsUpdatedAt: new Date().toISOString()
    };
    const stateVersion = await saveState(user.id, state);
    return sendJson(res, 200, { ok: true, state, stateVersion });
  }
  if (p === '/api/training-alerts/test-email' && method === 'POST') {
    if (!enforceRateLimit(req, res, RATE_LIMITERS.alertTest, user.id)) return;
    const account = await getMe(user.id).catch(() => null);
    const to = String(account?.user?.email || account?.profile?.email || user?.email || '').trim();
    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return sendError(res, 400, 'email_missing', 'Nessun indirizzo email associato all’account.');
    }
    const mail = trainingAlertTestEmail({ displayName: account?.profile?.displayName || account?.user?.displayName || user?.displayName });
    const result = await sendRecapEmail(to, mail.subject, mail.text);
    if (result.simulated) {
      logEvent('info', 'avvisi-email-prova', { mode: 'simulato' });
      return sendJson(res, 200, { ok: true, simulated: true, message: 'Email di prova simulata: nel preview l’invio non parte davvero.' });
    }
    if (!result.ok) {
      logEvent('warn', 'avvisi-email-prova-fallita', { error: sanitizeLogText(result.error || '', 160) });
      const missingResend = result.error === 'RESEND_API_KEY non impostata';
      return sendError(res, missingResend ? 503 : 502, 'test_email', missingResend
        ? 'Email di prova non inviata: Resend non è configurato sul server (manca RESEND_API_KEY).'
        : 'Email di prova non inviata: l’invio non è riuscito. Riprova più tardi.');
    }
    logEvent('info', 'avvisi-email-prova', { mode: 'inviato' });
    return sendJson(res, 200, { ok: true, simulated: false, message: 'Email di prova inviata all’indirizzo dell’account.' });
  }
  if (p === '/api/push/status' && method === 'GET') {
    const st = await getState(user.id);
    const vapid = vapidConfig(process.env);
    const subs = normalizePushSubscriptions(st.trainingAlerts?.pushSubscriptions);
    return sendJson(res, 200, {
      ok: true,
      configured: vapid.configured,
      publicKey: vapid.configured ? vapid.publicKey : null,
      subscriptions: subs.length,
      lastPush: normalizePushLast(st.trainingAlerts?.pushLast)
    });
  }
  if (p === '/api/push/subscribe' && method === 'POST') {
    if (!enforceRateLimit(req, res, RATE_LIMITERS.push)) return;
    const body = await readJson(req, 16 * 1024);
    const sub = normalizePushSubscription(body?.subscription || body);
    if (!sub) return sendError(res, 400, 'subscription', 'Iscrizione push non valida.');
    await mutateState(user.id, (st) => {
      st.trainingAlerts = { ...(st.trainingAlerts || {}), pushSubscriptions: addPushSubscription(st.trainingAlerts?.pushSubscriptions, sub, new Date()) };
    });
    const st = await getState(user.id);
    return sendJson(res, 200, { ok: true, subscribed: true, subscriptions: normalizePushSubscriptions(st.trainingAlerts?.pushSubscriptions).length });
  }
  if (p === '/api/push/unsubscribe' && method === 'POST') {
    if (!enforceRateLimit(req, res, RATE_LIMITERS.push)) return;
    const body = await readJson(req, 16 * 1024);
    const endpoint = String(body?.endpoint || '').trim();
    if (!endpoint || endpoint.length > 1200) return sendError(res, 400, 'endpoint', 'Endpoint push non valido.');
    await mutateState(user.id, (st) => {
      st.trainingAlerts = { ...(st.trainingAlerts || {}), pushSubscriptions: removePushSubscription(st.trainingAlerts?.pushSubscriptions, endpoint) };
    });
    const st = await getState(user.id);
    return sendJson(res, 200, { ok: true, subscribed: false, subscriptions: normalizePushSubscriptions(st.trainingAlerts?.pushSubscriptions).length });
  }
  if (p === '/api/state' && method === 'GET') {
    const { state, version } = await getStateWithVersion(user.id);
    return sendJson(res, 200, { ok: true, state, stateVersion: version });
  }
  if (p === '/api/state' && method === 'PUT') {
    const body = await readJson(req);
    // CAS client (P1-03): se il client dichiara la versione da cui parte e
    // nel frattempo un'altra sessione ha salvato, 409 invece di sovrascrivere.
    // Senza stateVersion resta il comportamento legacy (client vecchi).
    let expectedVersion;
    if (body.stateVersion !== undefined && body.stateVersion !== null) {
      if (!Number.isInteger(body.stateVersion) || body.stateVersion < 0) {
        return sendError(res, 400, 'state_version', 'Versione dello stato non valida: ricarica la pagina e riprova.');
      }
      expectedVersion = body.stateVersion;
    }
    let restoredNotes = null;
    if (body.backupNotes !== undefined) {
      const normalizedNotes = normalizeBackupNotesPayload(body.backupNotes);
      if (!normalizedNotes.ok) return sendError(res, 400, 'backup_notes', normalizedNotes.error);
      if (Object.keys(normalizedNotes.payload).length > 0) {
        const current = await getStateWithVersion(user.id);
        if (expectedVersion !== undefined && current.version !== null && expectedVersion !== current.version) {
          const conflict = stateConflictError();
          return sendError(res, 409, conflict.code, conflict.message);
        }
        const precheck = validateClientState(body.state, current.state);
        if (!precheck.ok) return sendError(res, 400, 'state', precheck.error);
        const restored = await restoreBackupNotes(user.id, normalizedNotes.payload);
        if (!restored.ok) {
          const message = restored.unavailable
            ? 'Note ed etichette non ripristinate: le tabelle delle note non sono disponibili su Nhost. Lo stato salvato non è stato modificato.'
            : 'Note ed etichette non ripristinate per un errore del server. Lo stato salvato non è stato modificato; riprova.';
          return sendError(res, restored.unavailable ? 503 : 502, restored.unavailable ? 'notes_unavailable' : 'notes_restore_failed', message);
        }
        restoredNotes = restored.counts;
      }
    }
    const result = await mutateState(user.id, (current) => {
      const check = validateClientState(body.state, current);
      if (!check.ok) return { save: false, error: check.error };
      return { state: check.state };
    }, expectedVersion === undefined ? {} : { expectedVersion });
    if (result.error) return sendError(res, 400, 'state', result.error);
    return sendJson(res, 200, { ok: true, state: result.state, stateVersion: result.stateVersion, ...(restoredNotes ? { backupNotes: restoredNotes } : {}) });
  }

  if (p === '/api/connections' && method === 'GET') {
    const conns = await listConnections(user.id);
    const syncMeta = (await getState(user.id).catch(() => null))?.syncMeta || {};
    return sendJson(res, 200, { ok: true, connections: conns.map((c) => ({ ...c, syncMeta: syncMeta[c.provider] || null, freshness: syncDecision({ lastSyncAt: c.lastSyncAt, meta: syncMeta[c.provider] }) })) });
  }

  if (p === '/api/connections/intervals' && method === 'POST') {
    const body = await readJson(req);
    const athleteId = String(body.athleteId || '').trim();
    const apiKey = String(body.apiKey || '').trim();
    if (!athleteId || !apiKey) return sendError(res, 400, 'missing', 'Inserisci Athlete ID e API key di Intervals.icu.');
    if (athleteId.length > 64 || !/^[A-Za-z0-9_.-]+$/.test(athleteId)) return sendError(res, 400, 'bad_athlete', 'Athlete ID non valido.');
    const result = await runIntervalsSync(user.id, athleteId, apiKey, { full: true, trigger: 'manual' });
    if (!result.ok) return sendError(res, 502, 'intervals', result.error || 'Sync Intervals.icu non riuscita.');
    const conn = await saveConnection(user.id, 'intervals', {
      category: 'training', authType: 'api_key', athleteRef: athleteId,
      encryptedSecret: encryptSecret(apiKey), encryptedToken: null, encryptedRefresh: null,
      scopes: ['wellness', 'activities', 'calendar'], status: 'connected',
      lastSyncAt: result.status === 'ok' ? result.fetchedAt : null, lastError: result.resources.filter((r) => !r.ok).length ? result.resources.filter((r) => !r.ok).map((r) => `${r.resource}: ${r.error}`).join('; ') : null
    });
    await audit(user.id, 'connection.sync', 'intervals', conn?.id, { activities: result.counts?.activities?.added ?? 0 });
    return sendJson(res, 200, { ok: true, connection: conn, state: result.state, stateVersion: result.stateVersion ?? null, errors: result.resources.filter((r) => !r.ok).map((r) => `${r.resource}: ${r.error}`), status: result.status, counts: result.counts, runId: result.runId });
  }
  if (p === '/api/connections/intervals/sync' && method === 'POST') {
    const conn = await getConnection(user.id, 'intervals');
    if (!conn) return sendError(res, 404, 'not_found', 'Collega prima Intervals.icu.');
    if (conn.demo) { const demoState = await getStateWithVersion(user.id); return sendJson(res, 200, { ok: true, demo: true, state: demoState.state, stateVersion: demoState.version }); }
    const body = await readJson(req, 8 * 1024).catch(() => ({}));
    const apiKey = decryptSecret(conn.encryptedSecret);
    if (!apiKey) return sendError(res, 400, 'secret', 'API key non leggibile: ricollega Intervals.icu.');
    const full = body?.full === true;
    const result = await runIntervalsSync(user.id, conn.athleteRef, apiKey, { full, trigger: 'manual' });
    if (!result.ok) return sendError(res, 502, 'intervals', result.error || 'Sync Intervals.icu non riuscita.');
    return sendJson(res, 200, { ok: true, state: result.state, stateVersion: result.stateVersion ?? null, errors: result.resources.filter((r) => !r.ok).map((r) => `${r.resource}: ${r.error}`), fetchedAt: result.fetchedAt, counts: result.counts, range: result.range, status: result.status, runId: result.runId });
  }
  if (p === '/api/connections/garmin' && method === 'POST') {
    const body = await readJson(req);
    const apiKey = String(body.apiKey || '').trim();
    if (!apiKey) return sendError(res, 400, 'missing', 'Inserisci la chiave personale Garmin Connect.');
    if (apiKey.length > 4096 || /\s/.test(apiKey)) return sendError(res, 400, 'bad_key', 'Chiave personale Garmin non valida: incollala senza spazi né a capo.');
    const result = await runGarminSync(user.id, apiKey, { full: true, trigger: 'manual' });
    if (!result.ok) return sendError(res, 502, 'garmin', result.error || 'Sync Garmin non riuscita.');
    const failed = result.resources.filter((r) => !r.ok);
    const conn = await saveConnection(user.id, 'garmin', {
      category: 'training', authType: 'api_key', athleteRef: 'Garmin Connect',
      encryptedSecret: encryptSecret(apiKey), encryptedToken: null, encryptedRefresh: null,
      scopes: ['wellness', 'activities', 'backfill'], status: 'connected',
      lastSyncAt: result.status === 'ok' ? result.fetchedAt : null,
      lastError: failed.length ? resourceErrorList(failed) : null
    });
    await audit(user.id, 'connection.sync', 'garmin', conn?.id, { activities: result.counts?.activities?.added ?? 0 });
    return sendJson(res, 200, { ok: true, connection: conn, state: result.state, stateVersion: result.stateVersion ?? null, errors: failed.map((r) => `${r.resource}: ${r.error}`), status: result.status, counts: result.counts, runId: result.runId });
  }
  if (p === '/api/connections/garmin/sync' && method === 'POST') {
    const conn = await getConnection(user.id, 'garmin');
    if (!conn) return sendError(res, 404, 'not_found', 'Collega prima Garmin Connect.');
    const body = await readJson(req, 8 * 1024).catch(() => ({}));
    const apiKey = decryptSecret(conn.encryptedSecret);
    if (!apiKey) return sendError(res, 400, 'secret', 'Chiave Garmin non leggibile: ricollega Garmin Connect.');
    const full = body?.full === true;
    const result = await runGarminSync(user.id, apiKey, { full, trigger: 'manual' });
    if (!result.ok) return sendError(res, 502, 'garmin', result.error || 'Sync Garmin non riuscita.');
    return sendJson(res, 200, { ok: true, state: result.state, stateVersion: result.stateVersion ?? null, errors: result.resources.filter((r) => !r.ok).map((r) => `${r.resource}: ${r.error}`), fetchedAt: result.fetchedAt, counts: result.counts, range: result.range, status: result.status, runId: result.runId });
  }
  if (p === '/api/connections/oura' && method === 'POST') {
    const body = await readJson(req);
    const token = String(body.token || '').trim();
    if (!token) return sendError(res, 400, 'missing', 'Inserisci il token personale Oura.');
    if (token.length > 4096 || /\s/.test(token)) return sendError(res, 400, 'bad_token', 'Token personale Oura non valido: incollalo senza spazi né a capo.');
    const result = await runOuraSync(user.id, token, { full: true, trigger: 'manual' });
    if (!result.ok) return sendError(res, 502, 'oura', result.error || 'Sync Oura non riuscita.');
    const failed = result.resources.filter((r) => !r.ok);
    const conn = await saveConnection(user.id, 'oura', {
      category: 'recovery', authType: 'api_key', athleteRef: 'Oura',
      encryptedSecret: encryptSecret(token), encryptedToken: null, encryptedRefresh: null,
      scopes: ['wellness', 'daily', 'backfill'], status: 'connected',
      lastSyncAt: result.status === 'ok' ? result.fetchedAt : null,
      lastError: failed.length ? resourceErrorList(failed) : null
    });
    await audit(user.id, 'connection.sync', 'oura', conn?.id, { wellness: result.counts?.wellness?.added ?? 0 });
    return sendJson(res, 200, { ok: true, connection: conn, state: result.state, stateVersion: result.stateVersion ?? null, errors: failed.map((r) => `${r.resource}: ${r.error}`), status: result.status, counts: result.counts, runId: result.runId });
  }
  if (p === '/api/connections/oura/sync' && method === 'POST') {
    const conn = await getConnection(user.id, 'oura');
    if (!conn) return sendError(res, 404, 'not_found', 'Collega prima Oura.');
    const body = await readJson(req, 8 * 1024).catch(() => ({}));
    const token = decryptSecret(conn.encryptedSecret);
    if (!token) return sendError(res, 400, 'secret', 'Token Oura non leggibile: ricollega Oura.');
    const full = body?.full === true;
    const result = await runOuraSync(user.id, token, { full, trigger: 'manual' });
    if (!result.ok) return sendError(res, 502, 'oura', result.error || 'Sync Oura non riuscita.');
    return sendJson(res, 200, { ok: true, state: result.state, stateVersion: result.stateVersion ?? null, errors: result.resources.filter((r) => !r.ok).map((r) => `${r.resource}: ${r.error}`), fetchedAt: result.fetchedAt, counts: result.counts, range: result.range, status: result.status, runId: result.runId });
  }
  if (p === '/api/connections/mcp/oauth/start' && method === 'POST') {
    const body = await readJson(req);
    const name = String(body.name || '').trim().slice(0, 60);
    let target = '';
    try { target = normalizeMcpUrl(body.url); } catch (err) { return sendError(res, err.status || 400, 'url', err.message); }
    if (!name) return sendError(res, 400, 'name', 'Dai un nome alla sorgente MCP.');
    const redirectUri = oauthRedirectUri(req);
    try {
      const meta = await discoverMcpOAuth(target);
      const client = await registerOAuthClient({ registrationEndpoint: meta.registrationEndpoint, clientName: 'Health Athlete AI Hub', redirectUri });
      const { verifier, challenge } = pkcePair();
      const state = sealOAuthState({
        uid: user.id, n: name, u: meta.resource, v: verifier, ci: client.clientId, cs: client.clientSecret || null,
        te: meta.tokenEndpoint, rs: meta.resource
      });
      const authorizeUrl = buildAuthorizeUrl({
        authorizationEndpoint: meta.authorizationEndpoint, clientId: client.clientId,
        redirectUri, challenge, state, resource: meta.resource
      });
      await audit(user.id, 'connection.oauth.start', mcpProviderId(name), null, { url: meta.resource, issuer: meta.issuer });
      return sendJson(res, 200, { ok: true, authorizeUrl, redirectUri });
    } catch (err) {
      return sendError(res, err.status || 502, 'oauth', err.message || 'OAuth non disponibile per questo server MCP.');
    }
  }
  if (p === '/api/connections/mcp/oauth/callback' && method === 'GET') {
    const redirect = (query) => redirectToApp(res, query);
    const state = openOAuthState(url.searchParams.get('state'));
    if (!state) return redirect('mcp=error&reason=state');
    if (state.uid && state.uid !== user.id) return redirect('mcp=error&reason=user');
    if (url.searchParams.get('error')) return redirect(`mcp=error&reason=${encodeURIComponent(String(url.searchParams.get('error')).slice(0, 60))}`);
    const code = String(url.searchParams.get('code') || '');
    if (!code) return redirect('mcp=error&reason=code');
    const redirectUri = oauthRedirectUri(req);
    try {
      const token = await exchangeOAuthCode({
        tokenEndpoint: state.te, code, redirectUri,
        verifier: state.v, clientId: state.ci, clientSecret: state.cs, resource: state.rs
      });
      const tools = await mcpTools(state.u, token.accessToken).catch(() => []);
      const tool = defaultToolFor(tools);
      const provider = mcpProviderId(state.n);
      await saveConnection(user.id, provider, {
        category: 'recovery', authType: 'oauth', athleteRef: state.n,
        encryptedSecret: encryptSecret(serializeTokenBlob({
          accessToken: token.accessToken, refreshToken: token.refreshToken,
          clientId: state.ci, clientSecret: state.cs || null,
          tokenEndpoint: state.te, resource: state.rs, expiresAt: expiresAtFrom(token.expiresIn)
        })),
        encryptedToken: null, encryptedRefresh: null,
        scopes: encodeMcpMeta({ url: state.u, tool, tools: tools.length, oauth: true }),
        status: 'connected', lastSyncAt: null, lastError: null
      });
      await audit(user.id, 'connection.oauth.linked', provider, null, { tools: tools.length, tool });
      if (tool) await runMcpSync(user.id, provider, { tool, trigger: 'manual' });
      return redirect(`mcp=connected&source=${encodeURIComponent(state.n)}`);
    } catch (err) {
      const reason = String(err?.message || err).slice(0, 110);
      await audit(user.id, 'connection.oauth.failed', mcpProviderId(state.n), null, { reason });
      return redirect(`mcp=error&reason=${encodeURIComponent(reason)}`);
    }
  }
  if (p === '/api/connections/mcp' && method === 'GET') {
    return sendJson(res, 200, { ok: true, sources: await mcpSources(user.id) });
  }
  if (p === '/api/connections/mcp/tools' && method === 'POST') {
    const body = await readJson(req);
    const provider = String(body.provider || '').trim();
    try {
      if (provider) {
        if (!isMcpProvider(provider)) return sendError(res, 400, 'provider', 'Indica la sorgente MCP.');
        const out = await mcpConnectionTools(user.id, provider);
        if (!out.tools.length) return sendError(res, 422, 'tools', 'Il server MCP non espone strumenti.');
        return sendJson(res, 200, { ok: true, tools: out.tools, tool: out.meta.tool || null, defaultTool: defaultToolFor(out.tools), oauth: out.meta.oauth === true });
      }
      const tools = await mcpTools(normalizeMcpUrl(body.url), String(body.token || '').trim());
      if (!tools.length) return sendError(res, 422, 'tools', 'Il server MCP non espone strumenti.');
      return sendJson(res, 200, { ok: true, tools, defaultTool: defaultToolFor(tools) });
    } catch (err) {
      return sendError(res, err.status || 502, err.code || 'mcp', err.message || 'Server MCP non raggiungibile.');
    }
  }
  if (p === '/api/connections/mcp' && method === 'POST') {
    const body = await readJson(req);
    const name = String(body.name || '').trim().slice(0, 60);
    const token = String(body.token || '').trim().slice(0, 4000);
    let url = '';
    try { url = normalizeMcpUrl(body.url); } catch (err) { return sendError(res, err.status || 400, 'url', err.message); }
    if (!name) return sendError(res, 400, 'name', 'Dai un nome alla sorgente MCP.');
    const provider = mcpProviderId(name);
    const existing = await getConnection(user.id, provider);
    if (existing && decodeMcpMeta(existing.scopes).url && decodeMcpMeta(existing.scopes).url !== url) {
      return sendError(res, 409, 'duplicate', 'Esiste già una sorgente con questo nome e un altro URL: scegli un nome diverso.');
    }
    let tools = [];
    try {
      tools = await mcpTools(url, token);
    } catch (err) {
      return sendError(res, err.status || 502, 'mcp', err.message || 'Server MCP non raggiungibile.');
    }
    if (!tools.length) return sendError(res, 422, 'tools', 'Il server MCP non espone strumenti.');
    const requested = String(body.tool || '').trim();
    const tool = requested || defaultToolFor(tools) || tools[0].name;
    if (!tools.some((item) => item.name === tool)) return sendError(res, 400, 'tool', `Strumento non disponibile su questo server: ${tool}.`);
    await saveConnection(user.id, provider, {
      category: 'recovery', authType: 'bearer', athleteRef: name,
      encryptedSecret: encryptSecret(token), encryptedToken: null, encryptedRefresh: null,
      scopes: encodeMcpMeta({ url, tool, tools: tools.length }), status: 'connected', lastSyncAt: null, lastError: null
    });
    const result = await runMcpSync(user.id, provider, { tool, trigger: 'manual' });
    await audit(user.id, 'connection.sync', provider, null, { wellness: result.counts?.wellness?.added ?? 0 });
    return sendJson(res, 200, {
      ok: true, status: result.status, error: result.error || null, tools, tool,
      source: { provider, label: name, url, tool, tools: tools.length, status: result.ok ? 'connected' : 'error', lastSyncAt: result.ok ? new Date().toISOString() : null, lastError: result.error || null },
      state: result.state || null, counts: result.counts || null, rows: result.rows ?? 0, skipped: result.skipped ?? 0, runId: result.runId || null
    });
  }
  if (p.startsWith('/api/connections/mcp/') && p.endsWith('/tool') && method === 'PATCH') {
    const provider = decodeURIComponent(p.slice('/api/connections/mcp/'.length, -'/tool'.length));
    if (!isMcpProvider(provider)) return sendError(res, 400, 'provider', 'Indica la sorgente MCP.');
    const body = await readJson(req);
    const tool = String(body.tool || '').trim().slice(0, 120);
    if (!tool) return sendError(res, 400, 'tool', 'Scegli lo strumento da usare per il sync.');
    try {
      const out = await mcpConnectionTools(user.id, provider);
      if (!out.tools.some((item) => item.name === tool)) return sendError(res, 400, 'tool', `Strumento non disponibile su questo server: ${tool}.`);
      await saveConnection(user.id, provider, {
        category: out.conn.category || 'recovery',
        authType: out.conn.authType || (out.meta.oauth ? 'oauth' : 'bearer'),
        athleteRef: out.conn.athleteRef || providerLabel(provider),
        encryptedSecret: out.conn.encryptedSecret,
        encryptedToken: out.conn.encryptedToken || null,
        encryptedRefresh: out.conn.encryptedRefresh || null,
        scopes: mcpScopesWithTool(out.conn.scopes, tool, out.tools.length),
        status: out.conn.status || 'connected',
        lastSyncAt: out.conn.lastSyncAt || null,
        lastError: out.conn.lastError || null
      });
      await audit(user.id, 'connection.mcp.tool', provider, null, { tool });
      return sendJson(res, 200, { ok: true, provider, tool, tools: out.tools.length, oauth: out.meta.oauth === true });
    } catch (err) {
      return sendError(res, err.status || 502, err.code || 'mcp', err.message || 'Server MCP non raggiungibile.');
    }
  }
  if (p === '/api/connections/mcp/sync' && method === 'POST') {
    const body = await readJson(req, 8 * 1024).catch(() => ({}));
    const provider = String(body?.provider || '').trim();
    if (!isMcpProvider(provider)) return sendError(res, 400, 'provider', 'Indica la sorgente MCP da sincronizzare.');
    if (!(await getConnection(user.id, provider))) return sendError(res, 404, 'not_found', 'Sorgente MCP non collegata.');
    const result = await runMcpSync(user.id, provider, { tool: body?.tool, trigger: 'manual' });
    if (!result.ok) return sendJson(res, 200, { ok: true, status: 'error', error: result.error, runId: result.runId || null });
    return sendJson(res, 200, { ok: true, state: result.state, stateVersion: result.stateVersion ?? null, status: result.status, counts: result.counts, range: result.range, rows: result.rows, skipped: result.skipped, runId: result.runId });
  }
  if (p === '/api/connections/auto-sync' && method === 'POST') {
    // Sync invisibile all'apertura: solo connessioni stantie (>6h) e fuori
    // backoff; duplicati condivisi via dedupeSync, esito per provider.
    const conns = await listConnections(user.id);
    const syncMeta = (await getState(user.id).catch(() => null))?.syncMeta || {};
    const results = [];
    for (const conn of conns) {
      if (conn.demo) { results.push({ provider: conn.provider, skipped: 'demo' }); continue; }
      const decision = syncDecision({ lastSyncAt: conn.lastSyncAt, meta: syncMeta[conn.provider] });
      if (!decision.due) { results.push({ provider: conn.provider, skipped: decision.reason, nextAttemptAt: decision.nextAttemptAt }); continue; }
      if (conn.provider === 'intervals') {
        const full = await getConnection(user.id, 'intervals');
        const apiKey = full ? decryptSecret(full.encryptedSecret) : null;
        if (!apiKey || !full?.athleteRef) { results.push({ provider: conn.provider, skipped: 'credenziali' }); continue; }
        const r = await runIntervalsSync(user.id, full.athleteRef, apiKey, { trigger: 'scheduled' });
        results.push({ provider: conn.provider, ok: r.ok && r.status === 'ok', status: r.status, error: r.error || null });
      } else if (conn.provider === 'garmin') {
        const full = await getConnection(user.id, 'garmin');
        const apiKey = full ? decryptSecret(full.encryptedSecret) : null;
        if (!apiKey) { results.push({ provider: conn.provider, skipped: 'credenziali' }); continue; }
        const r = await runGarminSync(user.id, apiKey, { trigger: 'scheduled' });
        results.push({ provider: conn.provider, ok: r.ok && r.status === 'ok', status: r.status, error: r.error || null });
      } else if (conn.provider === 'oura') {
        const full = await getConnection(user.id, 'oura');
        const token = full ? decryptSecret(full.encryptedSecret) : null;
        if (!token) { results.push({ provider: conn.provider, skipped: 'credenziali' }); continue; }
        const r = await runOuraSync(user.id, token, { trigger: 'scheduled' });
        results.push({ provider: conn.provider, ok: r.ok && r.status === 'ok', status: r.status, error: r.error || null });
      } else if (isMcpProvider(conn.provider)) {
        const r = await runMcpSync(user.id, conn.provider, { trigger: 'scheduled' });
        results.push({ provider: conn.provider, ok: r.ok, status: r.status, error: r.error || null, toolResults: r.toolResults || [] });
      } else {
        results.push({ provider: conn.provider, skipped: 'non-supportato' });
      }
    }
    const { state, version } = await getStateWithVersion(user.id);
    return sendJson(res, 200, { ok: true, results, synced: results.filter((r) => r.ok).length, state, stateVersion: version });
  }
  if ((p === '/api/connections/sync-runs' || p === '/api/connections/intervals/sync-runs') && method === 'GET') {
    const limit = Number(url.searchParams.get('limit')) || 12;
    const runs = await listSyncRuns(user.id, limit);
    const conns = await listConnections(user.id);
    const labels = new Map(conns.map((c) => [c.provider, c.athleteRef]));
    return sendJson(res, 200, { ok: true, runs: runs.map((run) => ({ ...run, providerLabel: providerLabel(run.provider, labels.get(run.provider)) })) });
  }
  if ((p === '/api/connections/sync-runs/retry' || p === '/api/connections/intervals/sync-runs/retry') && method === 'POST') {
    const body = await readJson(req, 8 * 1024).catch(() => ({}));
    const runs = await listSyncRuns(user.id, 50);
    const target = runs.find((r) => r.id === String(body?.runId || ''));
    if (!target) return sendError(res, 404, 'run_not_found', 'Esecuzione non trovata nella cronologia.');
    if (target.status === 'ok') return sendError(res, 400, 'not_failed', 'Questa esecuzione è già riuscita: non serve ritentarla.');
    if (isMcpProvider(target.provider)) {
      const result = await runMcpSync(user.id, target.provider, { trigger: 'manual' });
      if (!result.ok) return sendJson(res, 200, { ok: true, status: 'error', error: result.error, runId: result.runId || null, retriedRunId: target.id });
      return sendJson(res, 200, { ok: true, state: result.state, stateVersion: result.stateVersion ?? null, status: result.status, counts: result.counts, range: result.range, runId: result.runId, retriedRunId: target.id });
    }
    if (target.provider === 'garmin') {
      const conn = await getConnection(user.id, 'garmin');
      if (!conn) return sendError(res, 404, 'not_found', 'Collega prima Garmin Connect.');
      const apiKey = decryptSecret(conn.encryptedSecret);
      if (!apiKey) return sendError(res, 400, 'secret', 'Chiave Garmin non leggibile: ricollega Garmin Connect.');
      const oldest = target.range?.wellness?.oldest || target.range?.activities?.oldest || null;
      const result = await runGarminSync(user.id, apiKey, { retryOf: oldest || undefined, full: !oldest, trigger: 'manual' });
      if (!result.ok) return sendError(res, 502, 'garmin', result.error || 'Retry del sync non riuscito.');
      return sendJson(res, 200, { ok: true, state: result.state, stateVersion: result.stateVersion ?? null, status: result.status, counts: result.counts, range: result.range, runId: result.runId, retriedRunId: target.id });
    }
    if (target.provider === 'oura') {
      const conn = await getConnection(user.id, 'oura');
      if (!conn) return sendError(res, 404, 'not_found', 'Collega prima Oura.');
      const token = decryptSecret(conn.encryptedSecret);
      if (!token) return sendError(res, 400, 'secret', 'Token Oura non leggibile: ricollega Oura.');
      const oldest = target.range?.wellness?.oldest || target.range?.activities?.oldest || null;
      const result = await runOuraSync(user.id, token, { retryOf: oldest || undefined, full: !oldest, trigger: 'manual' });
      if (!result.ok) return sendError(res, 502, 'oura', result.error || 'Retry del sync non riuscito.');
      return sendJson(res, 200, { ok: true, state: result.state, stateVersion: result.stateVersion ?? null, status: result.status, counts: result.counts, range: result.range, runId: result.runId, retriedRunId: target.id });
    }
    const conn = await getConnection(user.id, target.provider);
    if (!conn) return sendError(res, 404, 'not_found', 'Collega prima Intervals.icu.');
    if (conn.demo) { const demoState = await getStateWithVersion(user.id); return sendJson(res, 200, { ok: true, demo: true, state: demoState.state, stateVersion: demoState.version }); }
    const apiKey = decryptSecret(conn.encryptedSecret);
    if (!apiKey) return sendError(res, 400, 'secret', 'API key non leggibile: ricollega Intervals.icu.');
    const oldest = target.range?.wellness?.oldest || target.range?.activities?.oldest || null;
    const result = await runIntervalsSync(user.id, conn.athleteRef, apiKey, { retryOf: oldest || undefined, full: !oldest, trigger: 'manual' });
    if (!result.ok) return sendError(res, 502, 'intervals', result.error || 'Retry del sync non riuscito.');
    return sendJson(res, 200, { ok: true, state: result.state, stateVersion: result.stateVersion ?? null, status: result.status, counts: result.counts, range: result.range, runId: result.runId, retriedRunId: target.id });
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
      const fetchedAt = new Date().toISOString();
      st.weather = { ...data, fetchedAt };
      await saveState(user.id, st);
      return sendJson(res, 200, { ok: true, ...st.weather });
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
    if (body.preview === true) return sendJson(res, 200, { ok: true, workout: { ...workout, id: null } });
    workout.id = workout.id || crypto.randomUUID();
    workout.createdAt = new Date().toISOString();
    st.workouts = [workout, ...(st.workouts || []).filter((w) => w.id !== workout.id)].slice(0, 60);
    await saveState(user.id, st);
    await audit(user.id, 'workout.save', 'workout', workout.id, { minutes: workout.minutes, load: workout.load });
    return sendJson(res, 200, { ok: true, workout });
  }
  if (p === '/api/workouts/from-analysis' && method === 'POST') {
    const body = await readJson(req);
    const activityId = String(body.activityId || '').slice(0, 60);
    const st = await getState(user.id);
    const analysis = (st.analyses || []).find((a) => String(a.activityId) === activityId) || null;
    if (!analysis?.stepComparison?.intervals?.length) return sendError(res, 404, 'comparison', 'Nessun confronto a intervalli disponibile per questa attività.');
    const adoptMeasured = body.adoptMeasured === true;
    const template = measuredWorkoutTemplate(analysis.stepComparison, { date: analysis.date, name: analysis.name, type: analysis.type }, { adoptMeasured, profile: st.profile || {} });
    if (!template) return sendError(res, 400, 'template', 'Confronto non convertibile in seduta.');
    let workout;
    try { workout = buildWorkout(template, st.profile || {}); }
    catch (err) { return sendError(res, err.status || 400, 'workout', err.message || 'Seduta non valida.'); }
    workout.id = workout.id || crypto.randomUUID();
    workout.createdAt = new Date().toISOString();
    workout.sourceActivityId = activityId;
    workout.measuredAt = analysis.date || null;
    if (adoptMeasured) workout.measuredTargets = true;
    st.workouts = [workout, ...(st.workouts || []).filter((w) => w.id !== workout.id)].slice(0, 60);
    await saveState(user.id, st);
    await audit(user.id, 'workout.save', 'workout', workout.id, { fromActivity: activityId, steps: workout.steps.length, adoptMeasured });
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
      st.intervals.events = [...(st.intervals.events || []).filter((e) => String(e.sourceId) !== String(created?.id)), ...(created && created.id ? [{ id: `int-${created.id}`, date, startTime: body.startTime || '', name: workout.name, category: 'WORKOUT', type: workout.type, sportGroup: workout.sportGroup || null, load: workout.load, movingMin: workout.minutes, description: workout.description, plannedSteps: workout.steps, source: 'intervals', sourceId: String(created.id) }] : [])];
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
      const removedEvent = (st.intervals.events || []).find((e) => String(e.sourceId) === String(eventId) || String(e.id) === `int-${eventId}`);
      st.intervals.events = (st.intervals.events || []).filter((e) => String(e.sourceId) !== String(eventId) && String(e.id) !== `int-${eventId}`);
      addTombstone(st.intervals, { kind: 'events', key: `intervals:${eventId}`, date: removedEvent?.date || null, plannedSteps: removedEvent?.plannedSteps });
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
    try { streams = await intervalsActivityStreams(apiKey, activity?.sourceId || activityId); }
    catch (err) { return sendError(res, err.status === 404 ? 404 : 502, 'streams', err.status === 404 ? 'Stream non disponibili per questa attività.' : (err.message || 'Stream non disponibili.')); }
    const analysis = activityAnalysis(activity || { id: activityId }, streams, { ...(st.profile || {}), weightKg: resolveWeight(st).kg });
    const planned = plannedWorkoutForActivity(st.intervals.events, st.workouts, activity);
    if (planned) {
      const comparison = compareWorkoutSteps(planned.steps, streams, st.profile || {}, activity);
      if (comparison) analysis.stepComparison = {
        ...comparison,
        workoutName: planned.event.name,
        plannedEventId: planned.event.id || null
      };
      const earlier = earlierWorkoutInstance(st.analyses, analysis);
      if (earlier) {
        const instanceComparison = compareActivityInstances(analysis.stepComparison, earlier.stepComparison);
        if (instanceComparison) analysis.stepComparison.earlierInstance = {
          ...instanceComparison,
          activityId: earlier.activityId,
          date: earlier.date,
          name: earlier.name
        };
      }
      const recent = recentMedianComparison(st.analyses, analysis);
      if (recent && (recent.powerW !== null || recent.decouplingPct !== null)) {
        analysis.stepComparison.recentMedian = recent;
      }
    }
    st.analyses = [analysis, ...(st.analyses || []).filter((a) => a.activityId !== analysis.activityId)].slice(0, 60);
    await saveState(user.id, st);
    await audit(user.id, 'activity.analyze', 'activity', activityId, { bests: analysis.powerBests.length });
    return sendJson(res, 200, { ok: true, analysis, summary: analysisSummary(st.analyses), records: st.records || [] });
  }
  if (p === '/api/analysis' && method === 'GET') {
    const st = await getState(user.id);
    const records = st.records || [];
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(url.searchParams.get('from') || '')) ? String(url.searchParams.get('from')) : null;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(url.searchParams.get('to') || '')) ? String(url.searchParams.get('to')) : null;
    const summary = analysisSummary(st.analyses);
    summary.weeklyLoad = weeklyLoadBars(st.analyses, from, to);
    if (from || to) {
      const ranged = bestEffortTables(st.analyses, from, to);
      summary.powerBests = ranged.powerBests;
      summary.paceBests = ranged.paceBests;
      summary.rangeComparison = bestEffortRangeComparison(st.analyses, from, to);
    }
    summary.powerBests = withPersonalRecordFlags(records, summary.powerBests, 'power', 'seconds');
    summary.paceBests = withPersonalRecordFlags(records, summary.paceBests, 'pace', 'distance');
    const seasonMedian = seasonMedianWorkPower(st.analyses);
    summary.lowPowerCount = lowPowerSessionCount(st.analyses, seasonMedian, from, to);
    const sessions = (st.analyses || []).map((a) => ({
      ...a,
      stepComparison: a.stepComparison ? {
        ...a.stepComparison,
        completedIntervalBests: completedIntervalBests(st.analyses, a),
        intervalPerformanceTrend: workoutIntervalPerformanceTrend(st.analyses, a),
        completionConsistency: workoutCompletionConsistency(st.analyses, a)
      } : a.stepComparison,
      powerBests: withPersonalRecordFlags(records, a.powerBests, 'power', 'seconds'),
      paceBests: withPersonalRecordFlags(records, a.paceBests, 'pace', 'distance'),
      lowPower: fatigueNote(a?.stepComparison?.workSummary?.avgPower, seasonMedian)
    }));
    const personalNotes = await listAnalysisNotes(user.id, sessions.map((session) => String(session.activityId || '')));
    const sessionsWithNotes = sessions.map((session) => ({ ...session, personalNote: personalNotes[String(session.activityId || '')] || '' }));
    return sendJson(res, 200, { ok: true, summary, sessions: sessionsWithNotes, records });
  }
  const analysisNotePath = p.match(/^\/api\/analysis\/notes\/([^/]+)$/);
  if (analysisNotePath && (method === 'PUT' || method === 'DELETE')) {
    let activityId = null;
    try { activityId = normalizeAnalysisActivityId(decodeURIComponent(analysisNotePath[1])); } catch { /* percorso codificato non valido */ }
    if (!activityId) return sendError(res, 400, 'activity', 'Identificativo attività non valido.');
    const st = await getState(user.id);
    if (!hasAnalyzedActivity(st.analyses, activityId)) return sendError(res, 404, 'analysis', 'Analisi non trovata per questa attività.');
    if (method === 'PUT') {
      const body = await readJson(req, 8 * 1024);
      const note = normalizeAnalysisNote(body.note);
      if (!note) return sendError(res, 400, 'note', 'La nota deve contenere da 1 a 2000 caratteri.');
      const saved = await saveAnalysisNote(user.id, activityId, note);
      return sendJson(res, 200, { ok: true, ...saved });
    }
    await deleteAnalysisNote(user.id, activityId);
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/analysis/records' && method === 'POST') {
    const body = await readJson(req, 8 * 1024);
    const metric = body?.metric === 'pace' ? 'pace' : body?.metric === 'power' ? 'power' : null;
    if (!metric) return sendError(res, 400, 'metric', 'Metrica del record non valida.');
    const key = Math.round(Number(body?.key));
    const value = Math.round(Number(body?.value) * 10) / 10;
    const keyOk = Number.isFinite(key) && key > 0 && key <= (metric === 'power' ? 7200 : 100000);
    const valueOk = Number.isFinite(value) && value > 0 && value <= (metric === 'power' ? 3000 : 86400);
    if (!keyOk || !valueOk) return sendError(res, 400, 'value', 'Valore del record non valido.');
    const st = await getState(user.id);
    const record = {
      id: `${metric}-${key}`,
      metric,
      key,
      value,
      activityId: body.activityId ? String(body.activityId).slice(0, 60) : null,
      name: body.name ? String(body.name).slice(0, 120) : null,
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : null,
      markedAt: new Date().toISOString()
    };
    st.records = [...(st.records || []).filter((r) => !(r?.metric === metric && Number(r.key) === key)), record].slice(0, 80);
    await saveState(user.id, st);
    await audit(user.id, 'analysis.record', 'record', record.id, { metric, key, value });
    return sendJson(res, 200, { ok: true, record, records: st.records });
  }
  if (p.startsWith('/api/analysis/records/') && method === 'DELETE') {
    const parts = decodeURIComponent(p.slice('/api/analysis/records/'.length)).split('/');
    const metric = parts[0] === 'pace' || parts[0] === 'power' ? parts[0] : null;
    const key = Math.round(Number(parts[1]));
    if (!metric || !Number.isFinite(key)) return sendError(res, 400, 'record', 'Record non valido.');
    const st = await getState(user.id);
    st.records = (st.records || []).filter((r) => !(r?.metric === metric && Number(r.key) === key));
    await saveState(user.id, st);
    await audit(user.id, 'analysis.record.delete', 'record', `${metric}-${key}`, null);
    return sendJson(res, 200, { ok: true, records: st.records });
  }

  if (p === '/api/plan/weeks' && method === 'GET') {
    const rawPage = url.searchParams.get('page');
    const page = rawPage === null ? 0 : /^(0|[1-9]\d*)$/.test(rawPage) ? Number(rawPage) : NaN;
    if (!Number.isInteger(page) || page < 0 || page > MAX_ARCHIVE_PAGE) {
      return sendError(res, 400, 'archive_page', 'Pagina archivio non valida.');
    }
    const currentFrom = isoDay(0);
    const st = await getState(user.id);
    const [weekNotes, weekTags] = await Promise.all([
      listWeekNotes(user.id),
      listWeekTags(user.id)
    ]);
    const weeks = buildWeekArchive({
      currentFrom,
      page,
      events: st.intervals?.events || [],
      activities: st.intervals?.activities || [],
      analyses: st.analyses,
      notes: weekNotes,
      tags: weekTags,
      weeklySessionGoal: st.preferences?.weeklySessionGoal
    });
    const hasMore = page < MAX_ARCHIVE_PAGE && hasOlderWeekArchiveData({
      currentFrom,
      page,
      events: st.intervals?.events || [],
      activities: st.intervals?.activities || [],
      notes: weekNotes,
      tags: weekTags
    });
    return sendJson(res, 200, { ok: true, currentFrom, page, hasMore, weeklySessionGoal: st.preferences?.weeklySessionGoal ?? null, weeks });
  }
  if (p === '/api/plan/month' && method === 'GET') {
    const st = await getState(user.id);
    const today = isoDay(0, resolveTimezone(st?.profile));
    const rawMonth = String(url.searchParams.get('month') || '');
    const month = rawMonth || today.slice(0, 7);
    if (!monthRange(month)) return sendError(res, 400, 'month', 'Mese non valido: usa AAAA-MM.');
    const [weekNotes, analysisNotes] = await Promise.all([
      listWeekNotes(user.id),
      listAnalysisNotes(user.id)
    ]);
    const summary = buildMonthSummary({ state: st, month, today, weekNotes, analysisNotes });
    const previousKey = previousMonth(month);
    const previousFull = previousKey ? buildMonthSummary({ state: st, month: previousKey, today }) : null;
    const previous = previousFull ? {
      month: previousFull.month,
      from: previousFull.from,
      to: previousFull.to,
      summary: previousFull.summary,
      sportLoad: previousFull.sportLoad,
      recovery: previousFull.recovery,
      weight: previousFull.weight,
      nutrition: previousFull.nutrition
    } : null;
    return sendJson(res, 200, { ok: true, month: summary, previous });
  }
  if (p === '/api/plan/week' && method === 'GET') {
    const days = Math.max(1, Math.min(28, Number(url.searchParams.get('days')) || 7));
    const raw = String(url.searchParams.get('from') || '');
    const from = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : isoDay(0);
    const start = new Date(`${from}T12:00:00Z`);
    const to = Number.isNaN(start.getTime()) ? from : new Date(start.getTime() + (days - 1) * 86400000).toISOString().slice(0, 10);
    const st = await getState(user.id);
    const weekNotes = await listWeekNotes(user.id, [from]);
    const weekTags = await listWeekTags(user.id, [from]);
    const comparison = weekPlanVsActual(st.intervals?.events || [], st.intervals?.activities || [], st.analyses || [], from, to);
    return sendJson(res, 200, {
      ok: true,
      from, to,
      note: weekNotes[from] || '',
      tag: weekTags[from] || '',
      comparison,
      sportLoad: weekSportLoad(comparison),
      sessionGoal: sessionGoalProgress(comparison, st.preferences?.weeklySessionGoal),
      recovery: recoverySummary(st.intervals?.wellness || [], from, to),
      check: checkWeek({ events: (st.intervals?.events || []).filter((e) => e && e.date >= from && e.date <= to), activities: st.intervals?.activities || [], wellness: st.intervals?.wellness || [], weightKg: resolveWeight(st).kg, proteinPerKg: st.diet?.proteinPerKg }),
      rules: COACH_RULES
    });
  }
  const weekNotePath = p.match(/^\/api\/plan\/week\/notes\/([^/]+)$/);
  if (weekNotePath && (method === 'PUT' || method === 'DELETE')) {
    let periodStart = null;
    try { periodStart = normalizeWeekPeriodStart(decodeURIComponent(weekNotePath[1])); } catch { /* percorso codificato non valido */ }
    if (!periodStart) return sendError(res, 400, 'period', 'Data di inizio periodo non valida.');
    if (method === 'PUT') {
      const body = await readJson(req, 8 * 1024);
      const note = normalizeWeekNote(body?.note);
      if (!note) return sendError(res, 400, 'note', 'La nota deve contenere da 1 a 2000 caratteri.');
      const saved = await saveWeekNote(user.id, periodStart, note);
      return sendJson(res, 200, { ok: true, ...saved });
    }
    await deleteWeekNote(user.id, periodStart);
    return sendJson(res, 200, { ok: true });
  }
  const weekTagPath = p.match(/^\/api\/plan\/week\/tags\/([^/]+)$/);
  if (weekTagPath && (method === 'PUT' || method === 'DELETE')) {
    let periodStart = null;
    try { periodStart = normalizeWeekPeriodStart(decodeURIComponent(weekTagPath[1])); } catch { /* percorso codificato non valido */ }
    if (!periodStart) return sendError(res, 400, 'period', 'Data di inizio periodo non valida.');
    if (method === 'PUT') {
      const body = await readJson(req, 8 * 1024);
      const tag = normalizeWeekTag(body?.tag);
      if (!tag) return sendError(res, 400, 'tag', 'Etichetta non valida: usa gara o scarico.');
      const saved = await saveWeekTag(user.id, periodStart, tag);
      return sendJson(res, 200, { ok: true, ...saved });
    }
    await deleteWeekTag(user.id, periodStart);
    return sendJson(res, 200, { ok: true });
  }
  if (p === '/api/plan/propose' && method === 'POST') {
    const body = await readJson(req);
    const st = await getState(user.id);
    const from = /^\d{4}-\d{2}-\d{2}$/.test(String(body.from || '')) ? String(body.from) : isoDay(0);
    const to = /^\d{4}-\d{2}-\d{2}$/.test(String(body.to || '')) ? String(body.to) : isoDay(6);
    const check = checkWeek({ events: (st.intervals.events || []).filter((e) => e.date >= from && e.date <= to), activities: st.intervals.activities, wellness: st.intervals.wellness, weightKg: resolveWeight(st).kg, proteinPerKg: st.diet?.proteinPerKg });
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
    const tg = nutritionTargets(st, load);
    const daily = dailyPlan({ targets: tg, weightKg: tg.weight, load, events, intake, goal: st.diet?.goal || 'performance', phase: st.diet?.phase || 'normal' });
    const plan = daily ? { date, ...daily } : null;
    return sendJson(res, 200, { ok: true, plan, targets: tg, insights: nutritionInsights({ plan, adherence: adherence(st), weightTrendKg: null, goal: st.diet?.goal || 'performance' }) });
  }
  if (p === '/api/nutrition/race' && method === 'POST') {
    const body = await readJson(req);
    const st = await getState(user.id);
    const strategy = raceStrategy({
      raceDate: /^\d{4}-\d{2}-\d{2}$/.test(String(body.raceDate || '')) ? String(body.raceDate) : null,
      distanceKm: body.distanceKm, durationMin: body.durationMin,
      weightKg: resolveWeight(st).kg, startTime: body.startTime
    });
    return sendJson(res, 200, { ok: true, strategy });
  }
  if (p === '/api/nutrition/adherence' && method === 'GET') {
    const st = await getState(user.id);
    const ad = adherence(st, Math.max(3, Math.min(30, Number(url.searchParams.get('days')) || 7)));
    return sendJson(res, 200, { ok: true, adherence: ad, insights: nutritionInsights({ adherence: ad, goal: st.diet?.goal || 'performance', plan: null, weightTrendKg: null }) });
  }

  if (p === '/api/recipes' && method === 'GET') {
    const st = await getState(user.id);
    const recipes = (Array.isArray(st.recipes) ? st.recipes : []).map((r) => {
      const computed = computeRecipe(r);
      return { ...r, totals: computed.totals, perServing: computed.perServing };
    });
    return sendJson(res, 200, { ok: true, recipes });
  }
  if (p === '/api/recipes' && method === 'POST') {
    const body = await readJson(req, 64 * 1024);
    const check = validateRecipe(body);
    if (!check.ok) return sendError(res, 400, 'recipe', check.errors[0]);
    const st = await getState(user.id);
    const recipes = Array.isArray(st.recipes) ? st.recipes : [];
    const id = crypto.randomUUID();
    if (recipes.length >= LIMITS.recipes) return sendError(res, 400, 'recipe_limit', `Hai raggiunto il limite di ${LIMITS.recipes} ricette: eliminane una per salvarne altre.`);
    const recipe = { id, ...check.value, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    st.recipes = [...recipes, recipe];
    await saveState(user.id, st);
    const computed = computeRecipe(recipe);
    return sendJson(res, 200, { ok: true, recipe: { ...recipe, totals: computed.totals, perServing: computed.perServing } });
  }
  if (p.startsWith('/api/recipes/') && p.endsWith('/add') && method === 'POST') {
    const recipeId = decodeURIComponent(p.slice('/api/recipes/'.length, -'/add'.length));
    const body = await readJson(req, 8 * 1024);
    const st = await getState(user.id);
    const recipe = (Array.isArray(st.recipes) ? st.recipes : []).find((r) => r.id === recipeId);
    if (!recipe) return sendError(res, 404, 'not_found', 'Ricetta non trovata.');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : isoDay(0);
    const servings = Math.max(0.25, Math.min(50, Number(body.servings) || 1));
    const entry = recipeToDiaryEntry(recipe, { servings, meal: body.meal, date });
    const old = st.nutrition?.[date] || { meals: [], waterMl: 0 };
    const meals = [...(Array.isArray(old.meals) ? old.meals : []), entry];
    st.nutrition = { ...(st.nutrition || {}), [date]: { ...old, meals } };
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true, entry, date });
  }
  if (p.startsWith('/api/recipes/') && method === 'PATCH') {
    const recipeId = decodeURIComponent(p.slice('/api/recipes/'.length));
    const body = await readJson(req, 64 * 1024);
    const st = await getState(user.id);
    const recipes = Array.isArray(st.recipes) ? st.recipes : [];
    const current = recipes.find((r) => r.id === recipeId);
    if (!current) return sendError(res, 404, 'not_found', 'Ricetta non trovata.');
    const check = validateRecipe({ ...current, ...body });
    if (!check.ok) return sendError(res, 400, 'recipe', check.errors[0]);
    const updated = { ...current, ...check.value, updatedAt: new Date().toISOString() };
    st.recipes = recipes.map((r) => (r.id === recipeId ? updated : r));
    await saveState(user.id, st);
    const computed = computeRecipe(updated);
    return sendJson(res, 200, { ok: true, recipe: { ...updated, totals: computed.totals, perServing: computed.perServing } });
  }
  if (p.startsWith('/api/recipes/') && method === 'DELETE') {
    const recipeId = decodeURIComponent(p.slice('/api/recipes/'.length));
    const st = await getState(user.id);
    const recipes = Array.isArray(st.recipes) ? st.recipes : [];
    if (!recipes.some((r) => r.id === recipeId)) return sendError(res, 404, 'not_found', 'Ricetta non trovata.');
    st.recipes = recipes.filter((r) => r.id !== recipeId);
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/saved-meals' && method === 'GET') {
    const st = await getState(user.id);
    const meals = (Array.isArray(st.savedMeals) ? st.savedMeals : []).map((m) => ({ ...m, totals: savedMealTotals(m) }));
    return sendJson(res, 200, { ok: true, meals });
  }
  if (p === '/api/saved-meals' && method === 'POST') {
    const body = await readJson(req, 64 * 1024);
    const st = await getState(user.id);
    const savedMeals = Array.isArray(st.savedMeals) ? st.savedMeals : [];
    if (savedMeals.length >= LIMITS.savedMeals) return sendError(res, 400, 'saved_meal_limit', `Hai raggiunto il limite di ${LIMITS.savedMeals} pasti salvati.`);
    if (body.fromDiary === true) {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : isoDay(0);
      const dayMeals = st.nutrition?.[day]?.meals || [];
      const built = savedMealFromDiary(dayMeals, { name: body.name, meal: body.meal });
      if (!built.ok) return sendError(res, 400, 'saved_meal', built.errors[0]);
      const meal = { id: crypto.randomUUID(), ...built.value, fromDate: day, createdAt: new Date().toISOString() };
      st.savedMeals = [...savedMeals, meal];
      await saveState(user.id, st);
      return sendJson(res, 200, { ok: true, meal: { ...meal, totals: savedMealTotals(meal) } });
    }
    const check = validateSavedMeal(body);
    if (!check.ok) return sendError(res, 400, 'saved_meal', check.errors[0]);
    const meal = { id: crypto.randomUUID(), ...check.value, createdAt: new Date().toISOString() };
    st.savedMeals = [...savedMeals, meal];
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true, meal: { ...meal, totals: savedMealTotals(meal) } });
  }
  if (p.startsWith('/api/saved-meals/') && p.endsWith('/add') && method === 'POST') {
    const mealId = decodeURIComponent(p.slice('/api/saved-meals/'.length, -'/add'.length));
    const body = await readJson(req, 8 * 1024);
    const st = await getState(user.id);
    const saved = (Array.isArray(st.savedMeals) ? st.savedMeals : []).find((m) => m.id === mealId);
    if (!saved) return sendError(res, 404, 'not_found', 'Pasto salvato non trovato.');
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? String(body.date) : isoDay(0);
    const servings = Math.max(0.25, Math.min(50, Number(body.servings) || 1));
    const entries = savedMealToDiaryEntries(saved, { servings, meal: body.meal });
    const old = st.nutrition?.[date] || { meals: [], waterMl: 0 };
    const meals = [...(Array.isArray(old.meals) ? old.meals : []), ...entries];
    st.nutrition = { ...(st.nutrition || {}), [date]: { ...old, meals } };
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true, entries, date });
  }
  if (p.startsWith('/api/saved-meals/') && method === 'DELETE') {
    const mealId = decodeURIComponent(p.slice('/api/saved-meals/'.length));
    const st = await getState(user.id);
    const savedMeals = Array.isArray(st.savedMeals) ? st.savedMeals : [];
    if (!savedMeals.some((m) => m.id === mealId)) return sendError(res, 404, 'not_found', 'Pasto salvato non trovato.');
    st.savedMeals = savedMeals.filter((m) => m.id !== mealId);
    await saveState(user.id, st);
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/recovery' && method === 'GET') {
    const st = await getState(user.id);
    const checkins = Array.isArray(st.checkins) ? st.checkins : [];
    return sendJson(res, 200, {
      ok: true,
      checkin: latestCheckin(checkins),
      checkins: [...checkins],
      trends: recoveryTrends(st.intervals?.wellness || []),
      subjective: subjectiveTrend(checkins),
      fields: SUBJECTIVE,
      metrics: METRICS,
      windows: WINDOWS,
      sourceLabels: SOURCE_LABELS
    });
  }
  if (p === '/api/recovery/checkin' && method === 'POST') {
    const body = await readJson(req, 16 * 1024);
    const check = validateCheckin(body);
    if (!check.ok) return sendError(res, 400, 'checkin', check.errors[0]);
    const st = await getState(user.id);
    st.checkins = upsertCheckin(st.checkins, check.value);
    await saveState(user.id, st);
    const trends = recoveryTrends(st.intervals?.wellness || []);
    const checkin = st.checkins.find((item) => item.date === check.value.date) || check.value;
    return sendJson(res, 200, { ok: true, checkin, checkins: [...st.checkins], trends, subjective: subjectiveTrend(st.checkins) });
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
  if (p === '/api/ai/oauth/start' && method === 'POST') {
    const body = await readJson(req);
    const name = String(body.name || '').trim().slice(0, 60);
    const kind = String(body.kind || '').trim().toLowerCase();
    const model = String(body.model || '').trim().slice(0, 120);
    if (!name) return sendError(res, 400, 'name', 'Dai un nome al provider.');
    if (!isAiOAuthKind(kind)) return sendError(res, 400, 'oauth_kind', 'Questo provider non consente l’accesso OAuth: usa la API key.');
    try {
      const { verifier, challenge } = pkcePair();
      const mode = aiOAuthMode(kind);
      const pending = sealAiOAuthState({ uid: user.id, n: name, k: kind, v: verifier, m: model || null });
      // Per il flusso `code` lo state del provider è il verifier PKCE (come
      // Claude Code); il pending sigillato viaggia nel browser e torna al finish.
      const state = mode === 'code' ? verifier : pending;
      const authorizeUrl = buildAiOAuthAuthorizeUrl(kind, { state, challenge, callbackUri: aiOAuthRedirectUri(appUrlFromReq(req)), keyLabel: 'Health Athlete AI Hub' });
      await audit(user.id, 'ai.provider.oauth.start', 'ai_provider', null, { kind });
      return sendJson(res, 200, { ok: true, authorizeUrl, mode, pending: mode === 'code' ? pending : null, redirectUri: aiOAuthRedirectUri(appUrlFromReq(req)) });
    } catch (err) {
      return sendError(res, err.status || 502, err.code || 'ai_oauth', err.message || 'Accesso OAuth non disponibile per questo provider.');
    }
  }
  if (p === '/api/ai/oauth/callback' && method === 'GET') {
    const redirect = (query) => redirectToApp(res, query);
    if (url.searchParams.get('error')) return redirect(`ai=error&reason=${encodeURIComponent(String(url.searchParams.get('error')).slice(0, 60))}`);
    const state = openAiOAuthState(url.searchParams.get('state'));
    if (!state) return redirect('ai=error&reason=state');
    if (state.uid && state.uid !== user.id) return redirect('ai=error&reason=user');
    if (state.k === 'anthropic') return redirect('ai=error&reason=flow');
    const code = String(url.searchParams.get('code') || '');
    if (!code) return redirect('ai=error&reason=code');
    try {
      const token = await exchangeAiOAuthCode(state.k, { code, verifier: state.v });
      const provider = await saveAiProvider(user.id, {
        name: state.n, kind: state.k, model: state.m || null,
        encryptedApiKey: encryptSecret(aiOAuthTokenBlob(token))
      });
      await audit(user.id, 'ai.provider.oauth.linked', 'ai_provider', provider.id, { kind: state.k });
      return redirect(`ai=connected&source=${encodeURIComponent(state.n)}`);
    } catch (err) {
      await audit(user.id, 'ai.provider.oauth.failed', 'ai_provider', null, { kind: state.k, reason: String(err?.message || err).slice(0, 110) });
      return redirect(`ai=error&reason=${encodeURIComponent(String(err?.message || err || 'oauth').slice(0, 110))}`);
    }
  }
  if (p === '/api/ai/oauth/finish' && method === 'POST') {
    const body = await readJson(req);
    const pasted = parsePastedCode(body.code);
    if (!pasted.code) return sendError(res, 400, 'code', 'Incolla il codice mostrato da Claude dopo l’accesso.');
    const state = openAiOAuthState(body.pending);
    if (!state) return sendError(res, 400, 'state', 'Accesso OAuth scaduto o non valido: riprova.');
    if (state.uid && state.uid !== user.id) return sendError(res, 403, 'user', 'Questo accesso OAuth appartiene a un altro utente: riprova dal tuo account.');
    if (state.k !== 'anthropic') return sendError(res, 400, 'kind', 'Questo accesso OAuth non è per Claude: riprova.');
    // Il codice incollato è `codice#state`: se c’è, deve essere il verifier
    // PKCE di questo accesso (Claude Code usa lo stesso valore come state).
    if (pasted.state && pasted.state !== state.v) return sendError(res, 400, 'state', 'Il codice incollato non corrisponde a questo accesso: riprova.');
    try {
      const token = await exchangeAiOAuthCode(state.k, { code: pasted.code, state: pasted.state || undefined, verifier: state.v });
      const provider = await saveAiProvider(user.id, {
        name: state.n, kind: state.k, model: state.m || null,
        encryptedApiKey: encryptSecret(aiOAuthTokenBlob(token))
      });
      await audit(user.id, 'ai.provider.oauth.linked', 'ai_provider', provider.id, { kind: state.k });
      return sendJson(res, 200, { ok: true, provider });
    } catch (err) {
      await audit(user.id, 'ai.provider.oauth.failed', 'ai_provider', null, { kind: state.k, reason: String(err?.message || err).slice(0, 110) });
      return sendError(res, err.status || 502, err.code || 'ai_oauth', err.message || 'Accesso OAuth non riuscito: riprova.');
    }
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
    // Scelta esplicita del client (stringa vuota = Coach locale) oppure, se il
    // client non la indica, il provider salvato nel thread.
    const requested = body.providerId === undefined || body.providerId === null ? thread.providerId : typeof body.providerId === 'string' ? body.providerId : '';
    const pid = String(requested || '').trim().slice(0, 80);
    let provider = null;
    if (pid) {
      provider = await getAiProvider(user.id, pid);
      if (!provider) return sendError(res, 404, 'provider', 'Provider AI non trovato: scegline un altro in Coach → I tuoi coach AI.');
    }
    const st = await getState(user.id);
    const ctx = buildContext(st, user.displayName);
    let reply;
    try {
      if (provider && provider.kind !== 'local') {
        const history = (await getMessages(user.id, threadId))
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
          .map((m) => ({ role: m.role, content: String(m.content || '') }));
        history.push({ role: 'user', content });
        reply = await runProviderChat(user, provider, history, ctx);
      } else {
        reply = localCoach(ctx);
      }
    } catch (err) {
      // Errore reale del provider o della rete: nessuna risposta finta e il
      // thread resta com’era; l’app mostra il messaggio in italiano.
      return sendError(res, err.status || 502, err.code || 'ai', err.message || 'Il coach AI non ha risposto: riprova.');
    }
    await addMessage(user.id, threadId, 'user', content.slice(0, 8000));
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
    if (!enforceRateLimit(req, res, RATE_LIMITERS.accountDeletion, user.id)) return;
    let body;
    try { body = await readJson(req, 4 * 1024); }
    catch (err) { return sendError(res, err.status || 400, 'body', 'Corpo non valido: nessun dato è stato cancellato.'); }
    if (!isValidAccountDeletionConfirmation(body)) {
      return sendError(res, 400, 'account_confirmation', `Conferma non valida: per cancellare l’account devi scrivere esattamente «${ACCOUNT_DELETION_CONFIRMATION}». Nessun dato è stato cancellato.`);
    }
    // Cancellazione dati applicativi via GraphQL admin (tutte le tabelle note
    // dai metadata) e chiusura della sessione corrente. Residuo dichiarato:
    // l’identità Nhost Auth/Google non è eliminabile da qui (nessun endpoint
    // documentato nel repository) e le altre sessioni non sono revocabili;
    // un nuovo accesso crea un profilo vuoto.
    const result = await deleteAccountData(user.id);
    clearSessionCookie(res);
    logEvent('info', 'account-cancellato', { mode: result.mode });
    return sendJson(res, 200, {
      ok: true,
      deleted: result.deleted,
      authIdentityDeleted: false,
      message: 'Account e dati applicativi cancellati. L’identità di accesso Google/Nhost resta attiva: se accedi di nuovo verrà creato un profilo vuoto.'
    });
  }

  return sendError(res, 404, 'not_found', 'Endpoint non trovato.');
}

async function handle(req, res) {
  return withGraphQLContext(() => withStateVersionContext(() => handleRequest(req, res)));
}

const gzipCache = new Map();
async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return sendError(res, 405, 'method', 'Metodo non consentito.');
  let rel = pathname === '/' ? '/index.html' : pathname;
  let decoded;
  try { decoded = decodeURIComponent(rel); } catch { return sendError(res, 400, 'path', 'Percorso non valido.'); }
  const isAsset = /\.[a-z0-9]+$/i.test(decoded);
  const file = path.resolve(DIST_DIR, '.' + (isAsset ? decoded : '/index.html'));
  if (!(file === DIST_DIR || file.startsWith(DIST_DIR + path.sep))) return sendError(res, 403, 'forbidden', 'Accesso negato.');
  try {
    const [data, stat] = await Promise.all([fs.readFile(file), fs.stat(file)]);
    const ext = path.extname(file).toLowerCase();
    const cache = ext === '.html' ? 'no-store' : decoded.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';
    const etag = etagFor({ size: stat.size, mtimeMs: stat.mtimeMs });
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff', ETag: etag, Vary: 'Accept-Encoding' };
    if (ifNoneMatchMatches(req.headers['if-none-match'], etag)) {
      res.writeHead(304, headers);
      res.end();
      return;
    }
    let body = data;
    if (req.method !== 'HEAD' && shouldGzip({ ext, size: data.length, acceptEncoding: req.headers['accept-encoding'] })) {
      const key = `${file}:${stat.size}:${Math.round(stat.mtimeMs)}`;
      body = gzipCache.get(key);
      if (!body) {
        body = gzipSync(data, { level: 6 });
        if (gzipCache.size >= 64) gzipCache.clear();
        gzipCache.set(key, body);
      }
      headers['Content-Encoding'] = 'gzip';
    }
    headers['Content-Length'] = req.method === 'HEAD' ? data.length : body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    if (isAsset) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : 'Not found');
      return;
    }
    try {
      const html = await fs.readFile(path.join(DIST_DIR, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : html);
    } catch {
      res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><title>Health Athlete AI Hub</title><body style="font-family:system-ui;padding:32px"><h1>Health Athlete AI Hub</h1><p>Build web non trovata. Esegui Run per costruire l\'app.</p></body>');
    }
  }
}

for (const warning of RUNTIME.warnings) logEvent('warn', 'config-warning', { message: warning });
if (RUNTIME.errors.length) {
  for (const error of RUNTIME.errors) logEvent('error', 'config-error', { message: error });
  logEvent('error', 'avvio-rifiutato', { message: 'Correggi la configurazione e riavvia.' });
  process.exit(1);
}

try { await initStore(); }
catch (err) { logEvent('error', 'store-init-failed', { message: String((err && err.message) || 'Avvio storage fallito.') }); }

let cronRunning = false;
/**
 * Cron in-process (gratuito, nessuna dipendenza): gira all'avvio e ogni 10
 * minuti. Render Free può svegliarsi tardi o riavviarsi, quindi i job restano
 * dovuti per la loro finestra (vedi server/cron-schedule.mjs) e il ping
 * GitHub esterno, anche solo per svegliare il servizio, basta a farli partire.
 */
async function runCronDue() {
  if (!isGraphQLMode() || cronRunning) return;
  cronRunning = true;
  try {
    for (const due of dueCronJobs({ now: new Date(), timezone: DEFAULT_TIMEZONE, marks: cronMarks })) {
      if (due.job === 'nightly') {
        try {
          const r = await withGraphQLAdmin(() => runNightly());
          cronMarks.nightly = due.key;
          logEvent('info', 'cron-sync-notturno', { synced: r.synced, errors: r.errors });
          const alerts = await withGraphQLAdmin(() => runTrainingAlerts());
          logEvent('info', 'cron-alert-training', { sent: alerts.sent, simulated: alerts.simulated, failed: alerts.failed });
        } catch (err) { logEvent('error', 'cron-notturno-failed', { message: String((err && err.message) || err) }); }
      } else if (due.job === 'weekly') {
        try {
          const r = await withGraphQLAdmin(() => runWeeklyRecap());
          cronMarks.weekly = due.key;
          logEvent('info', 'cron-recap-settimanale', { sent: r.sent, simulated: r.simulated, failed: r.failed });
        } catch (err) { logEvent('error', 'cron-recap-failed', { message: String((err && err.message) || err) }); }
      } else if (due.job === 'monthly') {
        try {
          const r = await withGraphQLAdmin(() => runMonthlyRecap());
          cronMarks.monthly = due.key;
          logEvent('info', 'cron-recap-mensile', { sent: r.sent, simulated: r.simulated, failed: r.failed });
        } catch (err) { logEvent('error', 'cron-recap-mensile-failed', { message: String((err && err.message) || err) }); }
      } else if (due.job === 'diary') {
        try {
          const r = await withGraphQLAdmin(() => runDiaryReminders());
          cronMarks.diary = due.key;
          logEvent('info', 'cron-promemoria-diario', { sent: r.sent, simulated: r.simulated, failed: r.failed, skippedUsers: r.skippedUsers });
        } catch (err) { logEvent('error', 'cron-promemoria-diario-failed', { message: String((err && err.message) || err) }); }
      }
    }
  } finally { cronRunning = false; }
}
function safeRunCronDue() {
  runCronDue().catch((err) => logEvent('error', 'cron-failed', { message: String((err && err.message) || err) }));
}
const cronTimer = setInterval(safeRunCronDue, 10 * 60 * 1000);
const cronBoot = setTimeout(safeRunCronDue, 15 * 1000);

const server = http.createServer(async (req, res) => {
  req.requestId = createRequestId();
  res.setHeader('X-Request-Id', req.requestId);
  const startedAt = Date.now();
  applySecurityHeaders(res, process.env.NODE_ENV === 'production');
  try { await handle(req, res); }
  catch (err) {
    const status = err.status || 500;
    if (status >= 500) logEvent('error', 'richiesta-fallita', { requestId: req.requestId, method: req.method, path: String(req.url || '').split('?')[0], status, durationMs: Date.now() - startedAt, errorName: err.name || 'Error', message: String(err.message || err), stack: String(err.stack || '').split('\n').slice(0, 4).join(' | ') });
    if (!res.headersSent) sendError(res, err.status || 500, err.status && err.status < 500 && err.code ? err.code : 'server', err.status && err.status < 500 ? String(err.message || 'Errore') : 'Errore interno del server.');
    else { try { res.end(); } catch { /* ignore */ } }
  }
});
server.headersTimeout = 30_000;
server.requestTimeout = 180_000;
server.keepAliveTimeout = 5_000;
server.listen(PORT, '0.0.0.0', () => logEvent('info', 'avvio', { port: PORT, mode: AUTH_URL ? 'nhost' : 'demo', version: APP_VERSION }));

// Shutdown pulito: Render manda SIGTERM a ogni deploy; smetti di accettare
// richieste, lascia finire quelle in corso e chiudi entro il grace period.
let shuttingDown = false;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(cronTimer);
    clearTimeout(cronBoot);
    logEvent('info', 'shutdown', { signal });
    const force = setTimeout(() => process.exit(0), 10_000);
    force.unref();
    server.close(() => process.exit(0));
    server.closeIdleConnections?.();
  });
}
