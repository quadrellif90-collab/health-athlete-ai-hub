import { isJsonContentType } from './http-security.mjs';

// Helper HTTP puri/coesi estratti da server.mjs (P2-01): nessuna route,
// nessun accesso a store o env oltre il flag di produzione passato dal caller.

export function applySecurityHeaders(res, isProduction = false) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  if (isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'self'; object-src 'none'; frame-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; manifest-src 'self'; worker-src 'self'");
  }
}

export function sendJson(res, status, payload) {
  if (res.headersSent) return;
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(payload));
}

export function sendError(res, status, code, message) {
  sendJson(res, status, { ok: false, error: { code, message } });
}

export function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.socket?.remoteAddress || 'sconosciuto';
}

/** True se la richiesta può proseguire; altrimenti risponde 429 in italiano. */
export function enforceRateLimit(req, res, limiter, userId = null) {
  const keys = [`ip:${clientIp(req)}`];
  if (userId) keys.push(`utente:${userId}`);
  for (const key of keys) {
    const result = limiter.check(key);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      sendError(res, 429, 'rate_limit', `Troppe richieste: riprova tra ${result.retryAfterSec} secondi.`);
      return false;
    }
  }
  return true;
}

export async function readJson(req, limit = 3 * 1024 * 1024) {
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

export function cookieValue(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const item = part.trim();
    if (!item.startsWith(`${name}=`)) continue;
    try { const value = decodeURIComponent(item.slice(name.length + 1)); return value.length <= 8192 ? value : null; }
    catch { return null; }
  }
  return null;
}

export function authTokens(data) {
  const body = data?.body?.session || data?.session || data?.body || data || {};
  return { accessToken: body.accessToken || body.access_token || '', refreshToken: body.refreshToken || body.refresh_token || '' };
}
