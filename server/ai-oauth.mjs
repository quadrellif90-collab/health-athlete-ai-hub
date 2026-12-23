/**
 * Accesso OAuth ai provider AI (dove il provider lo consente).
 *
 * - OpenRouter: OAuth 2.0 PKCE ufficiale (https://openrouter.ai/auth), con
 *   callback sul nostro server e chiave personale restituita dallo scambio.
 * - Anthropic Claude: OAuth del client pubblico di Claude Code (piano Claude
 *   Pro/Max): consenso su claude.ai, codice incollato dall’atleta, token con
 *   refresh automatico.
 *
 * Il token resta cifrato lato server (stesso blob dei server MCP); la API key
 * resta per gli altri provider. Nessun segreto arriva al browser.
 */

import { readResponseText } from './provider-http.mjs';
import { serializeTokenBlob } from './mcp-oauth.mjs';

const TIMEOUT = 20000;

const OAUTH_PROVIDERS = {
  openrouter: {
    mode: 'redirect',
    authorizeEndpoint: 'https://openrouter.ai/auth',
    tokenEndpoint: 'https://openrouter.ai/api/v1/auth/keys',
    callbackPath: '/api/ai/oauth/callback',
    canRefresh: false
  },
  anthropic: {
    mode: 'code',
    authorizeEndpoint: 'https://claude.ai/oauth/authorize',
    // Il token endpoint si è spostato su platform.claude.com: il vecchio host
    // console.anthropic.com resta come ripiego se risponde 404.
    tokenEndpoint: 'https://platform.claude.com/v1/oauth/token',
    tokenEndpoints: ['https://platform.claude.com/v1/oauth/token', 'https://console.anthropic.com/v1/oauth/token'],
    clientId: '9d1c250a-e61b-44d9-88ed-5944d1962f5e',
    redirectUri: 'https://console.anthropic.com/oauth/code/callback',
    scope: 'org:create_api_key user:profile user:inference',
    canRefresh: true
  }
};

function fail(status, message, code = 'ai_oauth') {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/** Provider che consentono l’accesso OAuth (gli altri restano con la API key). */
export function aiOAuthKinds() {
  return Object.keys(OAUTH_PROVIDERS);
}

export function aiOAuthConfig(kind) {
  return OAUTH_PROVIDERS[String(kind || '').toLowerCase()] || null;
}

export function isAiOAuthKind(kind) {
  return !!aiOAuthConfig(kind);
}

/** `redirect` (callback sul nostro server) oppure `code` (codice incollato). */
export function aiOAuthMode(kind) {
  return aiOAuthConfig(kind)?.mode || null;
}

/** Callback OAuth dei provider AI, sulla stessa origine dell’app. */
export function aiOAuthRedirectUri(appUrl) {
  return `${String(appUrl || '').replace(/\/+$/, '')}/api/ai/oauth/callback`;
}

/** URL di consenso del provider, con PKCE S256 e state sigillato. */
export function buildAiOAuthAuthorizeUrl(kind, { state, challenge, callbackUri, keyLabel } = {}) {
  const config = aiOAuthConfig(kind);
  if (!config) throw fail(400, 'Questo provider non consente l’accesso OAuth: usa la API key.', 'ai_oauth_kind');
  if (!state || !challenge) throw fail(400, 'State o PKCE mancanti per l’accesso OAuth.', 'ai_oauth_state');
  const url = new URL(config.authorizeEndpoint);
  if (config.mode === 'redirect') {
    url.searchParams.set('callback_url', String(callbackUri || ''));
    url.searchParams.set('code_challenge', challenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('state', state);
    if (keyLabel) url.searchParams.set('key_label', String(keyLabel).slice(0, 60));
  } else {
    url.searchParams.set('code', 'true');
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', config.clientId);
    url.searchParams.set('redirect_uri', config.redirectUri);
    url.searchParams.set('scope', config.scope);
    url.searchParams.set('code_challenge', challenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('state', state);
  }
  return url.toString();
}

/** Divide il codice incollato da Claude nella forma `codice#state`. */
export function parsePastedCode(input) {
  const text = String(input || '').trim();
  if (!text || text.length > 4096) return { code: '', state: '' };
  const index = text.indexOf('#');
  if (index < 0) return { code: text, state: '' };
  return { code: text.slice(0, index).trim(), state: text.slice(index + 1).trim() };
}

async function httpJson(target, init, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(target, { ...init, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw fail(504, 'Il provider AI non ha risposto in tempo: riprova.', 'ai_oauth_timeout');
    }
    throw fail(502, 'Il provider AI non è raggiungibile: controlla la rete e riprova.', 'ai_oauth_network');
  }
  let text = '';
  try {
    text = await readResponseText(res, { label: 'del provider AI/OAuth' });
  } catch (err) {
    if (err?.status) throw err;
    throw fail(502, 'Risposta del provider AI non leggibile: riprova.', 'ai_oauth_response');
  }
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  return { ok: res.ok, status: res.status, data };
}

function tokenResult(data) {
  return {
    accessToken: String(data.access_token),
    refreshToken: data.refresh_token ? String(data.refresh_token) : null,
    expiresIn: Number(data.expires_in) || null
  };
}

/** POST al token endpoint; se il primo host risponde 404 prova i successivi. */
async function tokenPost(config, payload, headers, fetchImpl) {
  const endpoints = Array.isArray(config.tokenEndpoints) && config.tokenEndpoints.length ? config.tokenEndpoints : [config.tokenEndpoint];
  let last = null;
  for (let i = 0; i < endpoints.length; i += 1) {
    const res = await httpJson(endpoints[i], { method: 'POST', headers, body: JSON.stringify(payload) }, fetchImpl);
    last = res;
    if (res.status === 404 && i < endpoints.length - 1) continue;
    break;
  }
  return last;
}

/** Scambia il codice di autorizzazione con il token (o la chiave OpenRouter). */
export async function exchangeAiOAuthCode(kind, { code, state, verifier, fetchImpl } = {}) {
  const config = aiOAuthConfig(kind);
  if (!config) throw fail(400, 'Questo provider non consente l’accesso OAuth: usa la API key.', 'ai_oauth_kind');
  if (!code || !verifier) throw fail(400, 'Codice OAuth o verifier PKCE mancanti: riavvia l’accesso.', 'ai_oauth_code');
  const impl = fetchImpl || globalThis.fetch;
  if (config.mode === 'redirect') {
    const res = await tokenPost(config, { code, code_verifier: verifier, code_challenge_method: 'S256' }, { 'Content-Type': 'application/json' }, impl);
    if (!res.ok || !res.data?.key) {
      const badCode = res.status === 403 || res.status === 400;
      throw fail(badCode ? 400 : 502, badCode
        ? 'Accesso OpenRouter non riuscito: codice scaduto o non valido. Riprova.'
        : `Accesso OpenRouter non riuscito (HTTP ${res.status}): riprova tra poco.`, 'ai_oauth_exchange');
    }
    return { accessToken: String(res.data.key), refreshToken: null, expiresIn: null };
  }
  const payload = {
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    client_id: config.clientId,
    redirect_uri: config.redirectUri
  };
  if (state) payload.state = state;
  const res = await tokenPost(config, payload, { 'Content-Type': 'application/json', 'User-Agent': 'anthropic' }, impl);
  if (!res.ok || !res.data?.access_token) {
    const badCode = [400, 401, 403].includes(res.status);
    throw fail(badCode ? 400 : 502, badCode
      ? 'Accesso Claude non riuscito: codice scaduto o non valido. Riprova.'
      : `Accesso Claude non riuscito (HTTP ${res.status}): riprova tra poco.`, 'ai_oauth_exchange');
  }
  return tokenResult(res.data);
}

/** Rinnova il token OAuth con il refresh token (Claude). */
export async function refreshAiOAuthToken(kind, { refreshToken, fetchImpl } = {}) {
  const config = aiOAuthConfig(kind);
  if (!config?.canRefresh) {
    throw fail(400, 'Questo provider non emette un refresh token: ricollega il provider in Coach → I tuoi coach AI.', 'ai_oauth_refresh');
  }
  if (!refreshToken) {
    throw fail(401, 'Sessione OAuth scaduta: ricollega il provider in Coach → I tuoi coach AI.', 'ai_oauth_expired');
  }
  const impl = fetchImpl || globalThis.fetch;
  const res = await tokenPost(config, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: config.clientId }, { 'Content-Type': 'application/json', 'User-Agent': 'anthropic' }, impl);
  if (!res.ok || !res.data?.access_token) {
    throw fail(401, 'Sessione OAuth scaduta o revocata: ricollega il provider in Coach → I tuoi coach AI.', 'ai_oauth_expired');
  }
  return tokenResult(res.data);
}

/** Blob da cifrare con encryptSecret: access token, refresh e scadenza. */
export function aiOAuthTokenBlob(token) {
  const blob = { accessToken: String(token?.accessToken || '') };
  if (token?.refreshToken) blob.refreshToken = String(token.refreshToken);
  if (Number(token?.expiresIn) > 0) blob.expiresAt = Date.now() + Number(token.expiresIn) * 1000;
  return serializeTokenBlob(blob);
}
