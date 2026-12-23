import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aiOAuthKinds, aiOAuthConfig, isAiOAuthKind, aiOAuthMode, aiOAuthRedirectUri,
  buildAiOAuthAuthorizeUrl, parsePastedCode, exchangeAiOAuthCode, refreshAiOAuthToken, aiOAuthTokenBlob
} from '../server/ai-oauth.mjs';
import { parseTokenBlob } from '../server/mcp-oauth.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('solo i provider che consentono OAuth sono abilitati; gli altri restano con la API key', () => {
  const kinds = aiOAuthKinds();
  assert.deepEqual(kinds.sort(), ['anthropic', 'openrouter']);
  assert.equal(isAiOAuthKind('openrouter'), true);
  assert.equal(isAiOAuthKind('anthropic'), true);
  assert.equal(isAiOAuthKind('openai'), false);
  assert.equal(isAiOAuthKind('google'), false);
  assert.equal(aiOAuthMode('openrouter'), 'redirect');
  assert.equal(aiOAuthMode('anthropic'), 'code');
  assert.equal(aiOAuthConfig('groq'), null);
  assert.throws(() => buildAiOAuthAuthorizeUrl('openai', { state: 's', challenge: 'c' }), /non consente l’accesso OAuth/);
  assert.equal(aiOAuthRedirectUri('https://app.example/'), 'https://app.example/api/ai/oauth/callback');
});

test('OpenRouter: URL di consenso PKCE con callback del nostro server e state', () => {
  const url = new URL(buildAiOAuthAuthorizeUrl('openrouter', {
    state: 'STATE-1', challenge: 'CHALLENGE-1', callbackUri: 'https://app.example/api/ai/oauth/callback', keyLabel: 'Health Athlete AI Hub'
  }));
  assert.equal(url.origin + url.pathname, 'https://openrouter.ai/auth');
  assert.equal(url.searchParams.get('callback_url'), 'https://app.example/api/ai/oauth/callback');
  assert.equal(url.searchParams.get('code_challenge'), 'CHALLENGE-1');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('state'), 'STATE-1');
  assert.equal(url.searchParams.get('key_label'), 'Health Athlete AI Hub');
  assert.ok(!url.toString().includes('client_secret'));
});

test('Claude: URL di consenso del client pubblico con PKCE, scope e redirect ufficiale', () => {
  const url = new URL(buildAiOAuthAuthorizeUrl('anthropic', { state: 'VERIFIER-1', challenge: 'CHALLENGE-2' }));
  assert.equal(url.origin + url.pathname, 'https://claude.ai/oauth/authorize');
  assert.equal(url.searchParams.get('code'), 'true');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('client_id'), '9d1c250a-e61b-44d9-88ed-5944d1962f5e');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://console.anthropic.com/oauth/code/callback');
  assert.equal(url.searchParams.get('scope'), 'org:create_api_key user:profile user:inference');
  assert.equal(url.searchParams.get('code_challenge'), 'CHALLENGE-2');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('state'), 'VERIFIER-1');
});

test('il codice incollato da Claude è codice#state (anche senza #)', () => {
  assert.deepEqual(parsePastedCode(' abc123#STATE '), { code: 'abc123', state: 'STATE' });
  assert.deepEqual(parsePastedCode('abc123'), { code: 'abc123', state: '' });
  assert.deepEqual(parsePastedCode('   '), { code: '', state: '' });
  assert.deepEqual(parsePastedCode('x'.repeat(5000)), { code: '', state: '' });
});

test('OpenRouter: lo scambio del codice chiama /api/v1/auth/keys e restituisce la chiave', async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl = '';
  let requestOptions;
  globalThis.fetch = async (url, options) => {
    requestUrl = String(url);
    requestOptions = options;
    return json({ key: 'sk-or-v1-test' });
  };
  try {
    const token = await exchangeAiOAuthCode('openrouter', { code: 'CODE-1', verifier: 'VERIFIER-1' });
    assert.equal(requestUrl, 'https://openrouter.ai/api/v1/auth/keys');
    assert.equal(requestOptions.method, 'POST');
    const sent = JSON.parse(requestOptions.body);
    assert.deepEqual(sent, { code: 'CODE-1', code_verifier: 'VERIFIER-1', code_challenge_method: 'S256' });
    assert.equal(token.accessToken, 'sk-or-v1-test');
    assert.equal(token.refreshToken, null);
    assert.equal(token.expiresIn, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Claude: lo scambio del codice usa il token endpoint JSON con il verifier', async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl = '';
  let requestOptions;
  globalThis.fetch = async (url, options) => {
    requestUrl = String(url);
    requestOptions = options;
    return json({ access_token: 'sk-ant-oat01-test', refresh_token: 'sk-ant-ort01-test', expires_in: 3600 });
  };
  try {
    const token = await exchangeAiOAuthCode('anthropic', { code: 'CODE-2', state: 'VERIFIER-2', verifier: 'VERIFIER-2' });
    assert.equal(requestUrl, 'https://platform.claude.com/v1/oauth/token');
    assert.equal(requestOptions.headers['Content-Type'], 'application/json');
    assert.equal(requestOptions.headers['User-Agent'], 'anthropic');
    const sent = JSON.parse(requestOptions.body);
    assert.equal(sent.grant_type, 'authorization_code');
    assert.equal(sent.code, 'CODE-2');
    assert.equal(sent.code_verifier, 'VERIFIER-2');
    assert.equal(sent.client_id, '9d1c250a-e61b-44d9-88ed-5944d1962f5e');
    assert.equal(sent.redirect_uri, 'https://console.anthropic.com/oauth/code/callback');
    assert.equal(sent.state, 'VERIFIER-2');
    assert.equal(token.accessToken, 'sk-ant-oat01-test');
    assert.equal(token.refreshToken, 'sk-ant-ort01-test');
    assert.equal(token.expiresIn, 3600);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Claude: se platform.claude.com risponde 404 si riprova sul vecchio host del token', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push(String(url));
    if (String(url).startsWith('https://platform.claude.com/')) return json({ error: 'not_found' }, 404);
    assert.equal(JSON.parse(options.body).grant_type, 'refresh_token');
    return json({ access_token: 'sk-ant-oat01-old-host', refresh_token: 'sk-ant-ort01-old-host', expires_in: 3600 });
  };
  try {
    const token = await refreshAiOAuthToken('anthropic', { refreshToken: 'sk-ant-ort01-x' });
    assert.deepEqual(calls, [
      'https://platform.claude.com/v1/oauth/token',
      'https://console.anthropic.com/v1/oauth/token'
    ]);
    assert.equal(token.accessToken, 'sk-ant-oat01-old-host');
    assert.equal(token.refreshToken, 'sk-ant-ort01-old-host');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Claude: il refresh rinnova access e refresh token; un refresh rifiutato chiede di ricollegare', async () => {
  const originalFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_url, options) => {
    sent = JSON.parse(options.body);
    return json({ access_token: 'sk-ant-oat01-new', refresh_token: 'sk-ant-ort01-new', expires_in: 7200 });
  };
  try {
    const token = await refreshAiOAuthToken('anthropic', { refreshToken: 'sk-ant-ort01-old' });
    assert.equal(sent.grant_type, 'refresh_token');
    assert.equal(sent.refresh_token, 'sk-ant-ort01-old');
    assert.equal(sent.client_id, '9d1c250a-e61b-44d9-88ed-5944d1962f5e');
    assert.equal(token.accessToken, 'sk-ant-oat01-new');
    assert.equal(token.refreshToken, 'sk-ant-ort01-new');
    assert.equal(token.expiresIn, 7200);

    globalThis.fetch = async () => json({ error: 'invalid_grant' }, 400);
    await assert.rejects(
      () => refreshAiOAuthToken('anthropic', { refreshToken: 'sk-ant-ort01-old' }),
      (err) => {
        assert.equal(err.status, 401);
        assert.equal(err.code, 'ai_oauth_expired');
        assert.match(err.message, /Sessione OAuth scaduta o revocata/);
        return true;
      }
    );
    await assert.rejects(
      () => refreshAiOAuthToken('anthropic', { refreshToken: '' }),
      (err) => err.code === 'ai_oauth_expired'
    );
    await assert.rejects(
      () => refreshAiOAuthToken('openrouter', { refreshToken: 'x' }),
      (err) => err.code === 'ai_oauth_refresh'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('errori di scambio e di rete sono in italiano e non simulano un successo', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => json({ error: 'Authorization code expired' }, 403);
    await assert.rejects(
      () => exchangeAiOAuthCode('openrouter', { code: 'c', verifier: 'v' }),
      (err) => {
        assert.equal(err.status, 400);
        assert.equal(err.code, 'ai_oauth_exchange');
        assert.match(err.message, /Accesso OpenRouter non riuscito: codice scaduto o non valido/);
        return true;
      }
    );
    globalThis.fetch = async () => json({ error: 'invalid_grant' }, 400);
    await assert.rejects(
      () => exchangeAiOAuthCode('anthropic', { code: 'c', verifier: 'v' }),
      (err) => {
        assert.equal(err.status, 400);
        assert.match(err.message, /Accesso Claude non riuscito: codice scaduto o non valido/);
        return true;
      }
    );
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    await assert.rejects(
      () => exchangeAiOAuthCode('anthropic', { code: 'c', verifier: 'v' }),
      (err) => {
        assert.equal(err.status, 502);
        assert.equal(err.code, 'ai_oauth_network');
        assert.match(err.message, /non è raggiungibile/);
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('il blob OAuth conserva access token, refresh e scadenza (come i server MCP)', () => {
  const blob = parseTokenBlob(aiOAuthTokenBlob({ accessToken: 'sk-ant-oat01', refreshToken: 'sk-ant-ort01', expiresIn: 3600 }));
  assert.equal(blob.kind, 'oauth');
  assert.equal(blob.accessToken, 'sk-ant-oat01');
  assert.equal(blob.refreshToken, 'sk-ant-ort01');
  assert.ok(blob.expiresAt > Date.now());
  const openrouter = parseTokenBlob(aiOAuthTokenBlob({ accessToken: 'sk-or-v1-x', refreshToken: null, expiresIn: null }));
  assert.equal(openrouter.kind, 'oauth');
  assert.equal(openrouter.accessToken, 'sk-or-v1-x');
  assert.equal(openrouter.refreshToken, undefined);
  assert.equal(openrouter.expiresAt, undefined);
  const plain = parseTokenBlob('sk-plain-key');
  assert.equal(plain.kind, 'token');
  assert.equal(plain.accessToken, 'sk-plain-key');
});
