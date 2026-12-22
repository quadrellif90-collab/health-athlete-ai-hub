/**
 * Politica sync automatico (gap integrazioni): quando una connessione è
 * stantia, quando ritentare dopo un errore e quali errori provider sono
 * transitori. Logica pura, testata in tests/sync-policy.test.mjs.
 */

export const SYNC_STALE_MS = 6 * 60 * 60 * 1000; // >6h dall'ultimo sync riuscito
export const SYNC_MIN_INTERVAL_MS = 15 * 60 * 1000; // mai due auto-sync ravvicinati
const BACKOFF_STEPS_MS = [15, 30, 60, 180, 360].map((m) => m * 60 * 1000); // 15m→6h

const time = (v) => {
  const t = v ? new Date(v).getTime() : NaN;
  return Number.isFinite(t) ? t : null;
};

/** Errore transitorio: vale un retry automatico. Permanenti (auth, validazione) no. */
export function isTransientError(err) {
  const status = Number(err?.upstreamStatus ?? err?.status);
  if (status === 429 || status === 408 || (status >= 500 && status <= 599)) return true;
  if (status >= 400 && status < 500) return false;
  const msg = String(err?.message || err || '').toLowerCase();
  return /timeout|timed out|abort|econnreset|econnrefused|enotfound|network|fetch failed|socket|temporar|rate limit|too many requests/.test(msg);
}

/** Attesa prima del retry n (0-based): esponenziale limitata con jitter ±25%. */
export function retryDelayMs(attempt, random = Math.random) {
  const base = Math.min(8000, 500 * 2 ** Math.max(0, attempt));
  return Math.round(base * (0.75 + random() * 0.5));
}

/** Esegue fn ritentando solo errori transitori (max 3 tentativi totali). */
export async function withRetry(fn, options = {}) {
  const attempts = Math.max(1, Math.min(4, Number(options.attempts) || 3));
  const sleep = options.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      if (attempt === attempts - 1 || !isTransientError(err)) throw err;
      await sleep(retryDelayMs(attempt, options.random));
    }
  }
  throw lastError;
}

/** Prossimo tentativo automatico dopo `failures` errori consecutivi. */
export function nextAttemptAfterFailure(failures, now = Date.now(), random = Math.random) {
  const step = BACKOFF_STEPS_MS[Math.min(BACKOFF_STEPS_MS.length - 1, Math.max(0, failures - 1))];
  return new Date(now + Math.round(step * (0.9 + random() * 0.2))).toISOString();
}

/**
 * Decisione auto-sync per una connessione.
 * meta: { lastAttemptAt, lastSuccessAt, failures, nextAttemptAt } (syncMeta server-owned)
 * Ritorna { due, reason, stale, ageMs, nextAttemptAt }.
 */
export function syncDecision({ lastSyncAt, meta, now = Date.now() } = {}) {
  const successAt = time(meta?.lastSuccessAt) ?? time(lastSyncAt);
  const attemptAt = time(meta?.lastAttemptAt);
  const nextAt = time(meta?.nextAttemptAt);
  const ageMs = successAt === null ? null : Math.max(0, now - successAt);
  const stale = ageMs === null || ageMs > SYNC_STALE_MS;
  if (!stale) return { due: false, reason: 'fresco', stale, ageMs, nextAttemptAt: null };
  if (nextAt !== null && now < nextAt) {
    return { due: false, reason: 'backoff', stale, ageMs, nextAttemptAt: new Date(nextAt).toISOString() };
  }
  if (attemptAt !== null && now - attemptAt < SYNC_MIN_INTERVAL_MS && (meta?.failures || 0) > 0) {
    return { due: false, reason: 'tentativo-recente', stale, ageMs, nextAttemptAt: new Date(attemptAt + SYNC_MIN_INTERVAL_MS).toISOString() };
  }
  return { due: true, reason: successAt === null ? 'mai-sincronizzato' : 'stantio', stale, ageMs, nextAttemptAt: null };
}

/** Meta aggiornata dopo un tentativo (successo azzera errori e backoff). */
export function recordSyncMeta(meta, { ok, at = new Date().toISOString(), error = null, tools = null, random } = {}) {
  const prev = meta && typeof meta === 'object' ? meta : {};
  if (ok) {
    return {
      ...prev,
      lastAttemptAt: at,
      lastSuccessAt: at,
      failures: 0,
      nextAttemptAt: null,
      lastError: null,
      ...(tools ? { tools, toolsAt: at } : {})
    };
  }
  const failures = (Number(prev.failures) || 0) + 1;
  return {
    ...prev,
    lastAttemptAt: at,
    failures,
    nextAttemptAt: nextAttemptAfterFailure(failures, time(at) ?? Date.now(), random),
    lastError: error ? String(error).slice(0, 300) : prev.lastError || null,
    ...(tools ? { tools, toolsAt: at } : {})
  };
}
