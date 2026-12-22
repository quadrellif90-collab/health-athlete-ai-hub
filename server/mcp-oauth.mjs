/**
 * Client OAuth 2.1 per server MCP remoti (RFC 9728 resource metadata, RFC 8414 authorization
 * server metadata, RFC 7591 dynamic client registration, Authorization Code + PKCE S256).
 * Serve a collegare un server MCP che richiede il login interattivo (per esempio il gateway
 * MissingMCP per Garmin): il token ottenuto resta cifrato lato server, mai nel browser.
 */

import crypto from 'node:crypto';
import { normalizeMcpUrl } from './mcp-sources.mjs';
import { readResponseText } from './provider-http.mjs';
import { APP_VERSION } from './version.mjs';

const TIMEOUT = 20000;
const b64url = (value) => Buffer.from(value).toString('base64url');

function fail(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/** Coppia PKCE: verifier casuale e challenge S256. */
export function pkcePair() {
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

/** Sigilla il payload dello state OAuth: il browser lo vede solo cifrato. */
export function sealState(payload, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** Apre lo state sigillato, scartando quelli più vecchi di `maxAgeMs`. */
export function openState(state, key, maxAgeMs = 15 * 60 * 1000) {
  try {
    const raw = Buffer.from(String(state || ''), 'base64url');
    if (raw.length < 40) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const data = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'));
    if (!data?.ts || Date.now() - Number(data.ts) > maxAgeMs) return null;
    return data;
  } catch { return null; }
}

/** Dove cercare i metadati della risorsa protetta (RFC 9728 §3). */
export function protectedResourceMetadataUrls(resourceUrl) {
  const url = new URL(resourceUrl);
  const path = url.pathname.replace(/\/+$/, '');
  const out = [];
  if (path) out.push(`${url.origin}/.well-known/oauth-protected-resource${path}`);
  out.push(`${url.origin}/.well-known/oauth-protected-resource`);
  return out;
}

/** Dove cercare i metadati dell'authorization server (RFC 8414 §3.1). */
export function authorizationServerMetadataUrls(issuer) {
  const url = new URL(issuer);
  const path = url.pathname.replace(/\/+$/, '');
  const out = [];
  if (path) {
    out.push(`${url.origin}/.well-known/oauth-authorization-server${path}`);
    out.push(`${url.origin}/.well-known/openid-configuration${path}`);
  }
  out.push(`${url.origin}/.well-known/oauth-authorization-server`);
  out.push(`${url.origin}/.well-known/openid-configuration`);
  if (path) {
    out.push(`${url.origin}${path}/.well-known/oauth-authorization-server`);
    out.push(`${url.origin}${path}/.well-known/openid-configuration`);
  }
  return [...new Set(out)];
}

/** Legge l'URL dei metadati da un header `WWW-Authenticate: Bearer resource_metadata="..."`. */
export function resourceMetadataFromChallenge(header) {
  const text = String(header || '');
  const match = text.match(/resource_metadata\s*=\s*"([^"]+)"/i) || text.match(/resource_metadata\s*=\s*([^,\s]+)/i);
  return match ? match[1] : null;
}

async function httpJson(target, init, fetchImpl) {
  let res = null;
  try {
    res = await fetchImpl(target, { ...init, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
  } catch (err) {
    throw fail(502, `Server MCP non raggiungibile (${target}): ${String(err?.message || err)}`);
  }
  const text = await readResponseText(res, { label: 'del server MCP/OAuth' });
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return {
    ok: res.ok,
    status: res.status,
    data,
    text,
    header: (name) => (res.headers && typeof res.headers.get === 'function' ? res.headers.get(name) : '')
  };
}

function httpsOnly(value, what) {
  // Stessa validazione degli URL MCP: solo https pubblico, niente IP/localhost/reti interne.
  // Vale anche per l'hint resource_metadata e per gli endpoint dichiarati nei metadati.
  try { return normalizeMcpUrl(value); }
  catch { throw fail(502, `${what} non valido o non pubblico in https: ${String(value || '').slice(0, 200)}`); }
}

/**
 * Scopre come autenticarsi su un server MCP: prova i metadati OAuth della risorsa, poi quelli
 * dell'authorization server; se il server risponde 401 con `resource_metadata`, usa quello.
 */
export async function discoverMcpOAuth(resourceUrl, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const resource = httpsOnly(resourceUrl, 'URL del server MCP');

  const probe = await httpJson(resource, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'health-athlete-ai-hub', version: APP_VERSION } } })
  }, fetchImpl).catch(() => null);
  if (probe?.ok) throw fail(409, 'Questo server MCP risponde senza autenticazione: collegalo con lo strumento e il token, non serve OAuth.');

  const candidates = [];
  const hinted = probe ? resourceMetadataFromChallenge(probe.header('www-authenticate')) : null;
  if (hinted) {
    try { candidates.push(httpsOnly(hinted, 'resource_metadata')); } catch { /* hint non pubblico: si usano i well-known */ }
  }
  candidates.push(...protectedResourceMetadataUrls(resource));

  let resourceMeta = null;
  for (const candidate of candidates) {
    const res = await httpJson(candidate, { headers: { accept: 'application/json' } }, fetchImpl);
    if (res.ok && res.data && typeof res.data === 'object') { resourceMeta = res.data; break; }
  }

  const issuers = Array.isArray(resourceMeta?.authorization_servers) && resourceMeta.authorization_servers.length
    ? resourceMeta.authorization_servers.map((issuer) => httpsOnly(issuer, 'Authorization server'))
    : [new URL(resource).origin];

  for (const issuer of issuers) {
    for (const candidate of authorizationServerMetadataUrls(issuer)) {
      const res = await httpJson(candidate, { headers: { accept: 'application/json' } }, fetchImpl);
      if (!res.ok || !res.data || typeof res.data !== 'object') continue;
      if (!res.data.authorization_endpoint || !res.data.token_endpoint) continue;
      return {
        resource,
        issuer: res.data.issuer || issuer,
        authorizationEndpoint: httpsOnly(res.data.authorization_endpoint, 'authorization_endpoint'),
        tokenEndpoint: httpsOnly(res.data.token_endpoint, 'token_endpoint'),
        registrationEndpoint: res.data.registration_endpoint ? httpsOnly(res.data.registration_endpoint, 'registration_endpoint') : null,
        scopesSupported: Array.isArray(res.data.scopes_supported) ? res.data.scopes_supported.slice(0, 20) : []
      };
    }
  }
  throw fail(424, 'Il server MCP non espone i metadati OAuth (RFC 9728/8414): collegalo con un token o una API key.');
}

/** Registrazione dinamica del client (RFC 7591). */
export async function registerOAuthClient({ registrationEndpoint, clientName, redirectUri, fetchImpl } = {}) {
  if (!registrationEndpoint) throw fail(424, 'Questo server MCP non permette la registrazione automatica del client: serve un client id creato a mano.');
  const impl = fetchImpl || globalThis.fetch;
  registrationEndpoint = httpsOnly(registrationEndpoint, 'registration_endpoint');
  const payload = {
    client_name: String(clientName || 'Health Athlete AI Hub').slice(0, 80),
    redirect_uris: [redirectUri],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'client_secret_post'
  };
  let res = await httpJson(registrationEndpoint, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(payload) }, impl);
  if (!res.ok) {
    const relaxed = { ...payload, token_endpoint_auth_method: 'none' };
    res = await httpJson(registrationEndpoint, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(relaxed) }, impl);
  }
  if (!res.ok || !res.data?.client_id) {
    const detail = res.data?.error_description || res.data?.error || `HTTP ${res.status}`;
    throw fail(502, `Registrazione OAuth rifiutata dal server MCP: ${detail}`);
  }
  return {
    clientId: String(res.data.client_id),
    clientSecret: res.data.client_secret ? String(res.data.client_secret) : null,
    tokenEndpointAuthMethod: res.data.token_endpoint_auth_method || (res.data.client_secret ? 'client_secret_post' : 'none')
  };
}

/** URL della pagina di consenso, con PKCE, state e resource indicator. */
export function buildAuthorizeUrl({ authorizationEndpoint, clientId, redirectUri, challenge, state, resource, scope } = {}) {
  const url = new URL(authorizationEndpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  if (resource) url.searchParams.set('resource', resource);
  if (scope) url.searchParams.set('scope', scope);
  return url.toString();
}

async function tokenRequest(tokenEndpoint, form, fetchImpl) {
  const res = await httpJson(httpsOnly(tokenEndpoint, 'token_endpoint'), {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: new URLSearchParams(form).toString()
  }, fetchImpl);
  if (!res.ok || !res.data?.access_token) {
    const detail = res.data?.error_description || res.data?.error || `HTTP ${res.status}`;
    throw fail(res.status === 400 || res.status === 401 ? 401 : 502, `Scambio del token OAuth rifiutato: ${detail}`);
  }
  return {
    accessToken: String(res.data.access_token),
    refreshToken: res.data.refresh_token ? String(res.data.refresh_token) : null,
    tokenType: res.data.token_type ? String(res.data.token_type) : 'Bearer',
    scope: res.data.scope ? String(res.data.scope) : null,
    expiresIn: Number(res.data.expires_in) || null
  };
}

/** Scambia il codice di autorizzazione con un access token. */
export async function exchangeOAuthCode({ tokenEndpoint, code, redirectUri, verifier, clientId, clientSecret, resource, fetchImpl } = {}) {
  const form = {
    grant_type: 'authorization_code',
    code: String(code || ''),
    redirect_uri: redirectUri,
    code_verifier: verifier,
    client_id: clientId
  };
  if (clientSecret) form.client_secret = clientSecret;
  if (resource) form.resource = resource;
  return tokenRequest(tokenEndpoint, form, fetchImpl || globalThis.fetch);
}

/** Rinnova l'access token con il refresh token. */
export async function refreshOAuthToken({ tokenEndpoint, refreshToken, clientId, clientSecret, resource, fetchImpl } = {}) {
  if (!refreshToken) throw fail(401, 'Nessun refresh token disponibile: ricollega la sorgente MCP.');
  const form = { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: clientId };
  if (clientSecret) form.client_secret = clientSecret;
  if (resource) form.resource = resource;
  return tokenRequest(tokenEndpoint, form, fetchImpl || globalThis.fetch);
}

/** Blob cifrato salvato nella connessione: access token, refresh, client e scadenza. */
export function serializeTokenBlob(blob = {}) {
  return JSON.stringify({ v: 1, ...blob });
}

/** Distingue un token semplice (API key) da un blob OAuth. */
export function parseTokenBlob(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  if (!text.startsWith('{')) return { kind: 'token', accessToken: text };
  try {
    const data = JSON.parse(text);
    if (data && data.v === 1 && data.accessToken) return { kind: 'oauth', ...data };
  } catch { /* token semplice che inizia con una graffa */ }
  return { kind: 'token', accessToken: text };
}

export function expiresAtFrom(expiresIn) {
  const seconds = Number(expiresIn);
  return seconds > 0 ? Date.now() + seconds * 1000 : null;
}

/** Vero quando l'access token è scaduto o sta per scadere. */
export function tokenNeedsRefresh(blob, skewSeconds = 120) {
  const expiresAt = Number(blob?.expiresAt);
  if (!expiresAt) return false;
  return Date.now() + skewSeconds * 1000 >= expiresAt;
}
