/**
 * Osservabilità minima: log strutturati JSON e payload health.
 * Mai segreti, token, cookie, email o corpi richiesta nei log: i campi
 * testuali passano da sanitizeLogText e i nomi campo sensibili sono scartati.
 */
import crypto from 'node:crypto';
import { sanitizeLogText } from './rate-limit.mjs';

const SENSITIVE_KEY = /(secret|token|password|cookie|authorization|api[-_]?key|email|dsn)/i;
const LEVELS = new Set(['info', 'warn', 'error']);

/** ID richiesta casuale, non derivato da dati utente. */
export function createRequestId() {
  return crypto.randomBytes(9).toString('base64url');
}

function safeValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean' || value === null) return value;
  if (typeof value === 'string') return sanitizeLogText(value, 300);
  return undefined;
}

/** Riga JSON singola: {ts, level, event, ...campi sicuri}. */
export function logLine(level, event, fields = {}, now = new Date()) {
  const entry = {
    ts: now.toISOString(),
    level: LEVELS.has(level) ? level : 'info',
    event: sanitizeLogText(event, 80) || 'evento'
  };
  for (const [key, value] of Object.entries(fields || {})) {
    if (SENSITIVE_KEY.test(key)) continue;
    const safe = safeValue(value);
    if (safe !== undefined) entry[key] = safe;
  }
  return JSON.stringify(entry);
}

/** Scrive su stdout/stderr secondo livello; writer iniettabile per i test. */
export function logEvent(level, event, fields = {}, writer = null) {
  const line = logLine(level, event, fields);
  if (writer) writer(line);
  else if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
  return line;
}

/**
 * Health non sensibile: stato componenti configurati, senza provare il DB
 * (il health check dell'host deve restare leggero e non dipendere da Nhost).
 */
export function healthPayload({ version, graphql, demo, encryptionConfigured, authConfigured, uptimeSec, cronSecretChars = 0 }) {
  return {
    ok: true,
    app: 'Health Athlete AI Hub',
    version,
    graphql: !!graphql,
    components: {
      database: graphql ? 'configurato' : demo ? 'demo-in-memoria' : 'non-configurato',
      auth: authConfigured ? 'configurata' : demo ? 'demo' : 'non-configurata',
      encryption: encryptionConfigured ? 'configurata' : 'non-configurata',
      cron: Number(cronSecretChars) >= 32 ? 'configurato' : 'non-configurato'
    },
    cronSecretChars: Math.max(0, Math.round(Number(cronSecretChars) || 0)),
    uptimeSec: Math.max(0, Math.round(Number(uptimeSec) || 0))
  };
}
