/**
 * Token MCP personale (endpoint /mcp in sola lettura): firmato HMAC-SHA256 su
 * utente + versione. La versione vive in `state.preferences.mcpTokenVersion`
 * (default 1): ruotarla invalida tutti i token precedenti di quell'utente.
 * Formato: `<userId>.<versione>.<firma base64url>`. I vecchi token
 * deterministici `<userId>.<firma>` non sono più validi.
 */

import crypto from 'node:crypto';

export const MCP_TOKEN_SECRET_MIN_LENGTH = 32;

export function normalizeMcpTokenVersion(value) {
  const version = Math.round(Number(value));
  return Number.isFinite(version) && version >= 1 && version <= 1000000 ? version : 1;
}

function signature(userId, version, secret) {
  const key = crypto.createHash('sha256').update(`hah-mcp:${String(secret || '')}`).digest();
  return crypto.createHmac('sha256', key).update(`${userId}.${version}`).digest();
}

export function mcpTokenFor(userId, version, secret) {
  const v = normalizeMcpTokenVersion(version);
  return `${userId}.${v}.${signature(String(userId), v, secret).toString('base64url')}`;
}

/** Analizza e verifica la firma (tempo costante); la versione va poi confrontata con lo stato. */
export function parseMcpToken(token, secret) {
  const text = String(token || '').trim();
  const lastDot = text.lastIndexOf('.');
  if (lastDot <= 0) return null;
  const sigText = text.slice(lastDot + 1);
  const head = text.slice(0, lastDot);
  const versionDot = head.lastIndexOf('.');
  if (versionDot <= 0) return null;
  const userId = head.slice(0, versionDot);
  const versionRaw = head.slice(versionDot + 1);
  if (!userId || !/^\d+$/.test(versionRaw)) return null;
  const version = normalizeMcpTokenVersion(versionRaw);
  if (String(version) !== versionRaw) return null;
  let provided;
  try { provided = Buffer.from(sigText, 'base64url'); } catch { return null; }
  const expected = signature(userId, version, secret);
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) return null;
  return { userId, version };
}

/** Errore se MCP_TOKEN_SECRET è impostato ma troppo corto; null se assente o adeguato. */
export function mcpTokenSecretProblem(secret) {
  const value = String(secret || '');
  if (!value) return null;
  if (value.length < MCP_TOKEN_SECRET_MIN_LENGTH) {
    return `MCP_TOKEN_SECRET troppo corto: servono almeno ${MCP_TOKEN_SECRET_MIN_LENGTH} caratteri casuali.`;
  }
  return null;
}
