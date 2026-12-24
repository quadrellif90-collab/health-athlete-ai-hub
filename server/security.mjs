import crypto from 'node:crypto';
import { logEvent } from './observability.mjs';

let key = null;
let ephemeral = false;

function configuredKey() {
  const raw = (process.env.TOKEN_ENCRYPTION_KEY || '').trim();
  if (!raw) return null;
  if (/^[a-f0-9]{64}$/i.test(raw)) return Buffer.from(raw, 'hex');
  const buf = Buffer.from(raw, 'base64');
  if (buf.length === 32 && buf.toString('base64').replace(/=+$/, '') === raw.replace(/=+$/, '')) return buf;
  // Valore casuale generato dall'host (es. pulsante Generate di Render):
  // derivazione deterministica SHA-256, stabile tra riavvii finché il valore non cambia.
  if (raw.length >= 32) return crypto.createHash('sha256').update(`hah-encryption-key:${raw}`).digest();
  throw new Error('TOKEN_ENCRYPTION_KEY must encode exactly 32 bytes or be a random secret of at least 32 characters.');
}

function loadKey() {
  if (key) return key;
  const configured = configuredKey();
  if (configured) { key = configured; return key; }
  if (process.env.NODE_ENV === 'production') throw new Error('TOKEN_ENCRYPTION_KEY is required in production.');
  key = crypto.randomBytes(32);
  ephemeral = true;
  logEvent('warn', 'chiave-cifratura-effimera', { message: 'Chiave non impostata: i token si perdono al riavvio.' });
  return key;
}

export function encryptionStatus() {
  const raw = (process.env.TOKEN_ENCRYPTION_KEY || '').trim();
  try {
    if (configuredKey()) return { ephemeral: false, configured: true };
  } catch {
    const detail = {
      length: raw.length,
      hex64: /^[a-f0-9]{64}$/i.test(raw),
      base64Bytes: Buffer.from(raw, 'base64').length,
      hasNonAscii: /[^\x20-\x7e]/.test(raw),
      hasWhitespace: /\s/.test(raw)
    };
    return { ephemeral: false, configured: false, problem: 'format', source: raw ? 'base' : 'none', detail };
  }
  return { ephemeral: true, configured: false, problem: 'missing', source: 'none' };
}

export function encryptSecret(value) {
  if (value === null || value === undefined || value === '') return null;
  const k = loadKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', k, iv);
  const enc = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

function decryptWithKey(payload, k) {
  const parts = payload.split('.');
  if (parts.length !== 3) return null;
  try {
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const data = Buffer.from(parts[2], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', k, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch { return null; }
}

export function decryptSecret(payload) {
  if (!payload || typeof payload !== 'string') return null;
  let configured;
  try { configured = configuredKey(); } catch { return null; }
  const candidates = [];
  if (configured) candidates.push(configured);
  if (key && !candidates.some((candidate) => candidate.equals(key))) candidates.push(key);
  if (!candidates.length && process.env.NODE_ENV !== 'production') {
    try { candidates.push(loadKey()); } catch { return null; }
  }
  for (const candidate of candidates) {
    const value = decryptWithKey(payload, candidate);
    if (value !== null) return value;
  }
  return null;
}

export function inviteCode() {
  return crypto.randomBytes(5).toString('hex').toUpperCase();
}
