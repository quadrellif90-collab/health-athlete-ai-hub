import test from 'node:test';
import assert from 'node:assert/strict';
import { readResponseText, readResponseJson, MAX_PROVIDER_RESPONSE_BYTES } from '../server/provider-http.mjs';
import { createRateLimiter, createDedupe, sanitizeLogText } from '../server/rate-limit.mjs';
import { stampSession, isSessionCurrent, SESSION_MAX_AGE_SECONDS } from '../server/session.mjs';
import { mcpTokenFor, parseMcpToken, normalizeMcpTokenVersion, mcpTokenSecretProblem } from '../server/mcp-token.mjs';
import { resolveRuntimeConfig, demoEnabled, nhostAuthUrl, nhostGraphqlUrl } from '../server/runtime-config.mjs';
import { discoverMcpOAuth } from '../server/mcp-oauth.mjs';
import { mcpTools } from '../server/mcp-sources.mjs';
import { liveEmailDeliveryAllowed } from '../server/training-alerts.mjs';

test('cap risposte provider: oltre soglia errore chiaro, sotto soglia testo integro', async () => {
  assert.equal(MAX_PROVIDER_RESPONSE_BYTES, 5 * 1024 * 1024);
  const ok = new Response('x'.repeat(100));
  assert.equal((await readResponseText(ok, { maxBytes: 200 })).length, 100);
  const big = new Response('x'.repeat(5000));
  await assert.rejects(() => readResponseText(big, { maxBytes: 1024, label: 'del server MCP' }), (err) => {
    assert.equal(err.status, 502);
    assert.match(err.message, /troppo grande/);
    return true;
  });
  // content-length dichiarato oltre cap: rifiuto senza leggere il corpo
  const declared = new Response('ok', { headers: { 'content-length': '99999999' } });
  await assert.rejects(() => readResponseText(declared, { maxBytes: 1024 }), /troppo grande/);
  assert.deepEqual(await readResponseJson(new Response('{"a":1}')), { a: 1 });
  assert.equal(await readResponseJson(new Response('non json')), null);
});

test('rate limiter: finestra fissa per chiave, retry-after e reset', () => {
  const limiter = createRateLimiter({ limit: 3, windowMs: 60000 });
  const t0 = 1000000;
  assert.equal(limiter.check('ip:1', t0).allowed, true);
  assert.equal(limiter.check('ip:1', t0 + 1000).allowed, true);
  assert.equal(limiter.check('ip:1', t0 + 2000).allowed, true);
  const blocked = limiter.check('ip:1', t0 + 3000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 56 && blocked.retryAfterSec <= 57);
  assert.equal(limiter.check('ip:2', t0 + 3000).allowed, true, 'chiavi indipendenti');
  assert.equal(limiter.check('ip:1', t0 + 60000).allowed, true, 'nuova finestra');
});

test('dedupe e sanitizzazione log: niente newline né flood identici', () => {
  const dedupe = createDedupe({ windowMs: 60000 });
  assert.equal(dedupe.first('errore', 0), true);
  assert.equal(dedupe.first('errore', 1000), false);
  assert.equal(dedupe.first('errore', 61000), true);
  assert.equal(sanitizeLogText('riga1\nriga2\r\n[client-error] falso\u0000', 500), 'riga1 riga2 [client-error] falso');
  assert.equal(sanitizeLogText('x'.repeat(100), 10).length, 10);
});

test('sessione: exp assoluta 30 giorni, cookie senza iat/exp rifiutati, refresh conserva iat', () => {
  const now = 1700000000;
  const session = stampSession({ accessToken: 'a', refreshToken: 'r' }, now);
  assert.equal(session.iat, now);
  assert.equal(session.exp, now + SESSION_MAX_AGE_SECONDS);
  assert.equal(isSessionCurrent(session, now + 1000), true);
  assert.equal(isSessionCurrent(session, session.exp - 1), true);
  assert.equal(isSessionCurrent(session, session.exp), false);
  assert.equal(isSessionCurrent({ accessToken: 'a', refreshToken: 'r' }, now), false, 'cookie vecchio senza exp');
  assert.equal(isSessionCurrent({ iat: now, exp: now + SESSION_MAX_AGE_SECONDS * 2 }, now), false, 'finestra troppo lunga');
  const refreshed = stampSession({ accessToken: 'b', refreshToken: 'r2', iat: session.iat, exp: session.exp }, now + 86400);
  assert.equal(refreshed.iat, session.iat);
  assert.equal(refreshed.exp, session.exp);
});

test('token MCP versionato: rotazione invalida, vecchi token e firme sbagliate rifiutati', () => {
  const secret = 'segreto-di-test-abbastanza-lungo-123456';
  const v1 = mcpTokenFor('utente-1', 1, secret);
  assert.deepEqual(parseMcpToken(v1, secret), { userId: 'utente-1', version: 1 });
  const v2 = mcpTokenFor('utente-1', 2, secret);
  assert.notEqual(v1, v2);
  assert.deepEqual(parseMcpToken(v2, secret), { userId: 'utente-1', version: 2 });
  // la verifica di versione lato server confronta con lo stato: v1 non matcha più la versione 2
  assert.notEqual(parseMcpToken(v1, secret).version, normalizeMcpTokenVersion(2));
  assert.equal(parseMcpToken(v1, 'altro-segreto-abbastanza-lungo-123456'), null);
  assert.equal(parseMcpToken('utente-1.firma-vecchia-senza-versione', secret), null, 'formato deterministico vecchio');
  assert.equal(parseMcpToken(`${v1}x`, secret), null);
  assert.equal(parseMcpToken('', secret), null);
  assert.equal(normalizeMcpTokenVersion(undefined), 1);
  assert.equal(normalizeMcpTokenVersion('3'), 3);
  assert.equal(normalizeMcpTokenVersion(-5), 1);
  assert.match(mcpTokenSecretProblem('corto'), /troppo corto/);
  assert.equal(mcpTokenSecretProblem(''), null);
  assert.equal(mcpTokenSecretProblem(secret), null);
});

test('config fail-closed: nessun default di produzione, demo vera, produzione esigente', () => {
  assert.equal(nhostAuthUrl({}), '');
  assert.equal(nhostGraphqlUrl({}), '');
  assert.equal(nhostAuthUrl({ NHOST_SUBDOMAIN: 'abc', NHOST_REGION: 'eu-central-1' }), 'https://abc.auth.eu-central-1.nhost.run/v1');
  assert.equal(demoEnabled({ NODE_ENV: 'development', DEMO_MODE: 'true' }), true);
  assert.equal(demoEnabled({ NODE_ENV: 'development', DEMO_MODE: 'true', NHOST_SUBDOMAIN: 'abc' }), false);
  assert.equal(demoEnabled({ NODE_ENV: 'production', DEMO_MODE: 'true' }), false);

  const prodMissing = resolveRuntimeConfig({ NODE_ENV: 'production' }, { encryptionConfigured: false });
  assert.equal(prodMissing.errors.length, 3, 'Nhost, admin secret e chiave cifratura');
  assert.equal(prodMissing.warnings.length, 1, 'APP_URL mancante è warning, non errore');

  const prodOk = resolveRuntimeConfig({
    NODE_ENV: 'production', NHOST_SUBDOMAIN: 'abc', NHOST_GRAPHQL_ADMIN_SECRET: 'x',
    APP_URL: 'https://app.example'
  }, { encryptionConfigured: true });
  assert.deepEqual(prodOk.errors, []);
  assert.deepEqual(prodOk.warnings, []);

  const prodPreview = resolveRuntimeConfig({
    NODE_ENV: 'production', NHOST_SUBDOMAIN: 'abc', NHOST_GRAPHQL_ADMIN_SECRET: 'x',
    APP_URL: 'https://qualcosa--preview.freemilk.app'
  }, { encryptionConfigured: true });
  assert.deepEqual(prodPreview.errors, []);
  assert.match(prodPreview.warnings[0], /preview/);

  const prodWeakSecret = resolveRuntimeConfig({
    NODE_ENV: 'production', NHOST_SUBDOMAIN: 'abc', NHOST_GRAPHQL_ADMIN_SECRET: 'x',
    APP_URL: 'https://app.example', MCP_TOKEN_SECRET: 'corto'
  }, { encryptionConfigured: true });
  assert.match(prodWeakSecret.errors[0], /MCP_TOKEN_SECRET/);
});

test('email reali solo da APP_URL configurata non-preview', () => {
  assert.equal(liveEmailDeliveryAllowed(''), false);
  assert.equal(liveEmailDeliveryAllowed('https://qualcosa--preview.freemilk.app'), false);
  assert.equal(liveEmailDeliveryAllowed('https://qualcosa.freemilk.app'), true, 'solo se è APP_URL configurata, mai da Host');
  assert.equal(liveEmailDeliveryAllowed('http://app.example'), false);
});

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

test('SSRF: hint resource_metadata interno ignorato, fetch OAuth senza redirect', async () => {
  const resource = 'https://mp.example/garmin/mcp';
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), redirect: init.redirect });
    if (String(url) === resource) {
      return json({ error: 'unauthorized' }, 401, { 'www-authenticate': 'Bearer resource_metadata="http://169.254.169.254/latest/meta-data/"' });
    }
    if (String(url) === 'https://mp.example/.well-known/oauth-protected-resource/garmin/mcp') {
      return json({ resource, authorization_servers: ['https://mp.example/garmin'] });
    }
    if (String(url) === 'https://mp.example/.well-known/oauth-authorization-server/garmin') {
      return json({ authorization_endpoint: 'https://mp.example/garmin/oauth/authorize', token_endpoint: 'https://mp.example/garmin/oauth/token' });
    }
    return new Response('not found', { status: 404 });
  };
  const meta = await discoverMcpOAuth(resource, { fetchImpl });
  assert.equal(meta.tokenEndpoint, 'https://mp.example/garmin/oauth/token');
  assert.ok(!calls.some((c) => c.url.includes('169.254')), 'hint interno mai fetchato');
  assert.ok(calls.every((c) => c.redirect === 'error'), 'redirect vietati su discovery');
});

test('SSRF: endpoint OAuth dichiarati interni rifiutati', async () => {
  const resource = 'https://mp.example/mcp';
  const fetchImpl = async (url) => {
    if (String(url) === resource) return json({ error: 'unauthorized' }, 401);
    if (String(url).includes('oauth-protected-resource')) return json({ resource, authorization_servers: ['https://mp.example'] });
    if (String(url).includes('oauth-authorization-server')) {
      return json({ authorization_endpoint: 'https://mp.example/authorize', token_endpoint: 'http://127.0.0.1/token' });
    }
    return new Response('not found', { status: 404 });
  };
  await assert.rejects(() => discoverMcpOAuth(resource, { fetchImpl }), /token_endpoint/);
});

test('MCP rpc: redirect vietati e niente X-API-Key, solo Bearer', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers, redirect: init.redirect });
    const message = JSON.parse(init.body);
    if (message.method === 'initialize') return json({ jsonrpc: '2.0', id: message.id, result: {} });
    return json({ jsonrpc: '2.0', id: message.id, result: { tools: [{ name: 'get_sleep' }] } });
  };
  const tools = await mcpTools('https://example.com/mcp', 'tok-123', { fetchImpl });
  assert.equal(tools[0].name, 'get_sleep');
  assert.ok(calls.every((c) => c.redirect === 'error'));
  assert.equal(calls[0].headers.Authorization, 'Bearer tok-123');
  assert.equal(calls[0].headers['X-API-Key'], undefined);
});
