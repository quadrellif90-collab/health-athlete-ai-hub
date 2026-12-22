/**
 * Rate limiting in memoria per istanza singola: finestra fissa per chiave
 * (IP o utente). Non è condiviso tra repliche: se un giorno ci saranno più
 * istanze, va sostituito con un contatore condiviso.
 */

export function createRateLimiter({ limit, windowMs, maxKeys = 10000 } = {}) {
  const max = Math.max(1, Math.round(Number(limit) || 1));
  const window = Math.max(1000, Math.round(Number(windowMs) || 60000));
  const buckets = new Map();

  function prune(now) {
    if (buckets.size <= maxKeys) return;
    for (const [key, bucket] of buckets) {
      if (now - bucket.start >= window) buckets.delete(key);
      if (buckets.size <= maxKeys) return;
    }
    // Ancora sopra il tetto: via le chiavi più vecchie per non crescere senza limite.
    for (const key of buckets.keys()) {
      buckets.delete(key);
      if (buckets.size <= maxKeys) return;
    }
  }

  return {
    /** Registra un tentativo: { allowed, retryAfterSec, remaining }. */
    check(key, now = Date.now()) {
      const id = String(key || 'sconosciuto');
      let bucket = buckets.get(id);
      if (!bucket || now - bucket.start >= window) {
        bucket = { start: now, count: 0 };
        buckets.set(id, bucket);
        prune(now);
      }
      bucket.count += 1;
      const allowed = bucket.count <= max;
      return {
        allowed,
        remaining: Math.max(0, max - bucket.count),
        retryAfterSec: allowed ? 0 : Math.max(1, Math.ceil((bucket.start + window - now) / 1000))
      };
    }
  };
}

/** Dedupe temporale: true solo la prima volta che una chiave si vede nella finestra. */
export function createDedupe({ windowMs, maxKeys = 1000 } = {}) {
  const window = Math.max(1000, Math.round(Number(windowMs) || 60000));
  const seen = new Map();
  return {
    first(key, now = Date.now()) {
      const id = String(key || '');
      const previous = seen.get(id);
      if (previous !== undefined && now - previous < window) return false;
      seen.set(id, now);
      if (seen.size > maxKeys) {
        for (const [k, at] of seen) {
          if (now - at >= window) seen.delete(k);
          if (seen.size <= maxKeys) break;
        }
        for (const k of seen.keys()) {
          if (seen.size <= maxKeys) break;
          seen.delete(k);
        }
      }
      return true;
    }
  };
}

/** Testo sicuro per i log: niente newline/caratteri di controllo (log forging), con cap. */
export function sanitizeLogText(value, maxLength = 500) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, Math.max(1, Math.round(Number(maxLength) || 500)));
}
