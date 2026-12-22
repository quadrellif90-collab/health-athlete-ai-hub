import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  pkcePair, protectedResourceMetadataUrls, authorizationServerMetadataUrls, resourceMetadataFromChallenge,
  discoverMcpOAuth, registerOAuthClient, buildAuthorizeUrl, exchangeOAuthCode, refreshOAuthToken,
  serializeTokenBlob, parseTokenBlob, expiresAtFrom, tokenNeedsRefresh
} from '../server/mcp-oauth.mjs';

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

/** Server finto: una risposta per URL, con la possibilità di guardare le chiamate. */
function stub(routes) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const key = String(url);
    calls.push({ url: key, method: init.method || 'GET', body: init.body });
    const handler = routes[key];
    if (!handler) return new Response('not found', { status: 404, headers: { 'content-type': 'text/html' } });
    return typeof handler === 'function' ? handler(init, calls) : handler;
  };
  return { fetchImpl, calls };
}

const RESOURCE = 'https://mp.example/garmin/mcp';
const AS_META = 'https://mp.example/.well-known/oauth-authorization-server/garmin';
const PR_META = 'https://mp.example/.well-known/oauth-protected-resource/garmin/mcp';

test('i metadati OAuth si cercano inserendo il percorso nel well-known', () => {
  assert.deepEqual(protectedResourceMetadataUrls(RESOURCE), [
    'https://mp.example/.well-known/oauth-protected-resource/garmin/mcp',
    'https://mp.example/.well-known/oauth-protected-resource'
  ]);
  const asUrls = authorizationServerMetadataUrls('https://mp.example/garmin');
  assert.equal(asUrls[0], 'https://mp.example/.well-known/oauth-authorization-server/garmin');
  assert.ok(asUrls.includes('https://mp.example/garmin/.well-known/oauth-authorization-server'));
  assert.equal(resourceMetadataFromChallenge('Bearer resource_metadata="https://x/.well-known/oauth-protected-resource/a"'), 'https://x/.well-known/oauth-protected-resource/a');
  assert.equal(resourceMetadataFromChallenge(''), null);
});

test('PKCE produce una challenge S256 coerente con il verifier', () => {
  const { verifier, challenge } = pkcePair();
  assert.match(verifier, /^[A-Za-z0-9_-]{40,}$/);
  const expected = Buffer.from(crypto.createHash('sha256').update(verifier).digest()).toString('base64url');
  assert.equal(challenge, expected);
});

test('la discovery trova authorization server e endpoint del gateway MCP', async () => {
  const { fetchImpl, calls } = stub({
    [RESOURCE]: json({ error: 'unauthorized' }, 401),
    [PR_META]: json({ resource: RESOURCE, authorization_servers: ['https://mp.example/garmin'] }),
    [AS_META]: json({
      issuer: 'https://mp.example/garmin',
      authorization_endpoint: 'https://mp.example/garmin/oauth/authorize',
      token_endpoint: 'https://mp.example/garmin/oauth/token',
      registration_endpoint: 'https://mp.example/garmin/oauth/register',
      code_challenge_methods_supported: ['S256']
    })
  });
  const meta = await discoverMcpOAuth(RESOURCE, { fetchImpl });
  assert.equal(meta.resource, RESOURCE);
  assert.equal(meta.issuer, 'https://mp.example/garmin');
  assert.equal(meta.authorizationEndpoint, 'https://mp.example/garmin/oauth/authorize');
  assert.equal(meta.tokenEndpoint, 'https://mp.example/garmin/oauth/token');
  assert.equal(meta.registrationEndpoint, 'https://mp.example/garmin/oauth/register');
  assert.ok(calls.some((call) => call.url === PR_META));
});

test('la discovery segue il resource_metadata dell header 401', async () => {
  const hinted = 'https://mp.example/meta/protected';
  const { fetchImpl } = stub({
    [RESOURCE]: () => json({ error: 'unauthorized' }, 401, { 'www-authenticate': `Bearer resource_metadata="${hinted}"` }),
    [hinted]: json({ resource: RESOURCE, authorization_servers: ['https://mp.example/garmin'] }),
    [AS_META]: json({ authorization_endpoint: 'https://mp.example/garmin/oauth/authorize', token_endpoint: 'https://mp.example/garmin/oauth/token' })
  });
  const meta = await discoverMcpOAuth(RESOURCE, { fetchImpl });
  assert.equal(meta.authorizationEndpoint, 'https://mp.example/garmin/oauth/authorize');
  assert.equal(meta.registrationEndpoint, null, 'senza endpoint di registrazione il chiamante lo segnala');
});

test('un server MCP senza OAuth viene riconosciuto e un server senza metadati spiega il perche', async () => {
  const open = stub({ [RESOURCE]: json({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26' } }) });
  await assert.rejects(() => discoverMcpOAuth(RESOURCE, { fetchImpl: open.fetchImpl }), /senza autenticazione/);

  const blind = stub({ [RESOURCE]: json({ error: 'unauthorized' }, 401) });
  await assert.rejects(() => discoverMcpOAuth(RESOURCE, { fetchImpl: blind.fetchImpl }), (err) => {
    assert.equal(err.status, 424);
    assert.match(err.message, /metadati OAuth/);
    return true;
  });
});

test('la registrazione dinamica del client invia la callback e accetta il fallback senza secret', async () => {
  const attempts = [];
  const fetchImpl = async (url, init) => {
    attempts.push(JSON.parse(init.body));
    if (attempts.length === 1) return json({ error: 'invalid_client_metadata' }, 400);
    return json({ client_id: 'client-1', token_endpoint_auth_method: 'none' }, 201);
  };
  const client = await registerOAuthClient({ registrationEndpoint: 'https://mp.example/garmin/oauth/register', clientName: 'Health Athlete AI Hub', redirectUri: 'https://app.example/api/connections/mcp/oauth/callback', fetchImpl });
  assert.equal(client.clientId, 'client-1');
  assert.equal(client.clientSecret, null);
  assert.deepEqual(attempts[0].redirect_uris, ['https://app.example/api/connections/mcp/oauth/callback']);
  assert.equal(attempts[1].token_endpoint_auth_method, 'none');
});

test('l URL di autorizzazione contiene PKCE, state e resource', () => {
  const url = new URL(buildAuthorizeUrl({
    authorizationEndpoint: 'https://mp.example/garmin/oauth/authorize',
    clientId: 'client-1', redirectUri: 'https://app.example/cb', challenge: 'CH', state: 'ST', resource: RESOURCE
  }));
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('code_challenge'), 'CH');
  assert.equal(url.searchParams.get('state'), 'ST');
  assert.equal(url.searchParams.get('resource'), RESOURCE);
});

test('scambio del codice e refresh usano il form corretto', async () => {
  const bodies = [];
  const fetchImpl = async (url, init) => {
    bodies.push(Object.fromEntries(new URLSearchParams(init.body)));
    return json({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 3600, token_type: 'Bearer' });
  };
  const token = await exchangeOAuthCode({ tokenEndpoint: 'https://mp.example/garmin/oauth/token', code: 'c1', redirectUri: 'https://app.example/cb', verifier: 'v1', clientId: 'client-1', clientSecret: 's1', resource: RESOURCE, fetchImpl });
  assert.equal(token.accessToken, 'at-1');
  assert.equal(bodies[0].grant_type, 'authorization_code');
  assert.equal(bodies[0].code_verifier, 'v1');
  assert.equal(bodies[0].client_secret, 's1');

  const refreshed = await refreshOAuthToken({ tokenEndpoint: 'https://mp.example/garmin/oauth/token', refreshToken: 'rt-1', clientId: 'client-1', fetchImpl });
  assert.equal(refreshed.accessToken, 'at-1');
  assert.equal(bodies[1].grant_type, 'refresh_token');
  assert.equal(bodies[1].refresh_token, 'rt-1');
});

test('un errore del token endpoint diventa un errore leggibile', async () => {
  const fetchImpl = async () => json({ error: 'invalid_grant', error_description: 'code expired' }, 400);
  await assert.rejects(
    () => exchangeOAuthCode({ tokenEndpoint: 'https://mp.example/garmin/oauth/token', code: 'c', redirectUri: 'r', verifier: 'v', clientId: 'i', fetchImpl }),
    (err) => {
      assert.equal(err.status, 401);
      assert.match(err.message, /code expired/);
      return true;
    }
  );
});

test('il blob del token distingue OAuth da una API key e conosce la scadenza', () => {
  const blob = serializeTokenBlob({ accessToken: 'at', refreshToken: 'rt', clientId: 'c', tokenEndpoint: 't', resource: RESOURCE, expiresAt: expiresAtFrom(3600) });
  const parsed = parseTokenBlob(blob);
  assert.equal(parsed.kind, 'oauth');
  assert.equal(parsed.accessToken, 'at');
  assert.equal(parsed.refreshToken, 'rt');
  assert.equal(tokenNeedsRefresh(parsed), false);
  assert.equal(tokenNeedsRefresh({ ...parsed, expiresAt: Date.now() + 1000 }), true);
  assert.equal(parseTokenBlob('semplice-api-key').kind, 'token');
  assert.equal(parseTokenBlob('semplice-api-key').accessToken, 'semplice-api-key');
  assert.equal(parseTokenBlob(''), null);
  assert.equal(expiresAtFrom(null), null);
});
