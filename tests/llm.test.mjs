import test from 'node:test';
import assert from 'node:assert/strict';
import { buildContext, chatWithProvider, localCoach } from '../server/llm.mjs';

const EMPTY_CTX = buildContext(
  { profile: { name: 'Test' }, intervals: { wellness: [{ date: '2026-01-01' }], activities: [], events: [] }, nutrition: {}, diet: {} },
  'Test'
);

test('Gemini riceve la API key nell’header, mai nell’URL', async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl;
  let requestOptions;
  globalThis.fetch = async (url, options) => {
    requestUrl = String(url);
    requestOptions = options;
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Risposta di prova' }] } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  };
  try {
    const result = await chatWithProvider(
      { kind: 'google', model: 'gemini-2.5-flash' },
      'test-secret-key',
      [{ role: 'user', content: 'Ciao' }],
      { summary: 'Contesto di prova' }
    );
    assert.equal(result, 'Risposta di prova');
    assert.equal(new URL(requestUrl).search, '');
    assert.equal(requestOptions.headers['x-goog-api-key'], 'test-secret-key');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('coach locale: risponde senza chiave e non chiama la rete', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; throw new Error('rete non attesa'); };
  try {
    const viaLocal = await chatWithProvider({ kind: 'local', name: 'Coach locale' }, null, [{ role: 'user', content: 'Come sto oggi?' }], EMPTY_CTX);
    const viaNoProvider = await chatWithProvider(null, null, [{ role: 'user', content: 'Come sto oggi?' }], EMPTY_CTX);
    assert.equal(viaLocal, localCoach(EMPTY_CTX));
    assert.equal(viaNoProvider, localCoach(EMPTY_CTX));
    assert.match(viaLocal, /Check-in del/);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('provider senza API key: errore italiano, non una risposta locale finta', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls += 1; throw new Error('rete non attesa'); };
  try {
    await assert.rejects(
      () => chatWithProvider({ kind: 'openai', name: 'OpenAI personale' }, null, [{ role: 'user', content: 'Ciao' }], EMPTY_CTX),
      (err) => {
        assert.equal(err.status, 422);
        assert.equal(err.code, 'ai_key_missing');
        assert.match(err.message, /API key mancante per «OpenAI personale»/);
        return true;
      }
    );
    assert.equal(calls, 0, 'nessuna chiamata al provider senza chiave');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('errore HTTP del provider: messaggio italiano senza il testo grezzo con la chiave', async () => {
  const originalFetch = globalThis.fetch;
  const cases = [
    { status: 401, code: 'ai_key', pattern: /Chiave API rifiutata dal provider \(HTTP 401\)/ },
    { status: 403, code: 'ai_key', pattern: /Chiave API rifiutata dal provider \(HTTP 403\)/ },
    { status: 429, code: 'ai_rate_limit', pattern: /limite di richieste \(HTTP 429\)/ },
    { status: 404, code: 'ai_model', pattern: /Provider o modello non trovato \(HTTP 404\)/ },
    { status: 503, code: 'ai_unavailable', pattern: /non è disponibile al momento \(HTTP 503\)/ },
    { status: 400, code: 'ai_request', pattern: /ha rifiutato la richiesta \(HTTP 400\)/ }
  ];
  try {
    for (const c of cases) {
      globalThis.fetch = async () => new Response(
        JSON.stringify({ error: { message: 'Incorrect API key provided: sk-segreta' } }),
        { status: c.status, headers: { 'Content-Type': 'application/json' } }
      );
      await assert.rejects(
        () => chatWithProvider({ kind: 'openai', name: 'OpenAI' }, 'chiave-segreta', [{ role: 'user', content: 'Ciao' }], EMPTY_CTX),
        (err) => {
          assert.equal(err.status, 502, `HTTP ${c.status}`);
          assert.equal(err.code, c.code, `HTTP ${c.status}`);
          assert.match(err.message, c.pattern);
          assert.doesNotMatch(err.message, /sk-segreta|Incorrect API key/, 'niente testo grezzo del provider');
          return true;
        }
      );
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('rete giù o timeout: errore italiano, mai un successo finto', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    await assert.rejects(
      () => chatWithProvider({ kind: 'anthropic', name: 'Claude' }, 'chiave', [{ role: 'user', content: 'Ciao' }], EMPTY_CTX),
      (err) => {
        assert.equal(err.status, 502);
        assert.equal(err.code, 'ai_network');
        assert.match(err.message, /non è raggiungibile/);
        return true;
      }
    );
    globalThis.fetch = async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    };
    await assert.rejects(
      () => chatWithProvider({ kind: 'openai' }, 'chiave', [{ role: 'user', content: 'Ciao' }], EMPTY_CTX),
      (err) => {
        assert.equal(err.status, 504);
        assert.equal(err.code, 'ai_timeout');
        assert.match(err.message, /non ha risposto in tempo/);
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('risposta vuota o illeggibile del provider: errore, non una finta risposta', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ choices: [{ message: { content: '   ' } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    await assert.rejects(
      () => chatWithProvider({ kind: 'openai' }, 'chiave', [{ role: 'user', content: 'Ciao' }], EMPTY_CTX),
      (err) => {
        assert.equal(err.status, 502);
        assert.equal(err.code, 'ai_empty');
        assert.match(err.message, /senza testo/);
        return true;
      }
    );
    globalThis.fetch = async () => new Response('<html>non json</html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    await assert.rejects(
      () => chatWithProvider({ kind: 'google' }, 'chiave', [{ role: 'user', content: 'Ciao' }], EMPTY_CTX),
      (err) => {
        assert.equal(err.status, 502);
        assert.equal(err.code, 'ai_response');
        assert.match(err.message, /formato non leggibile/);
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('OpenAI riceve chiave nell’header, modello, istruzioni e cronologia', async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl = '';
  let requestOptions;
  globalThis.fetch = async (url, options) => {
    requestUrl = String(url);
    requestOptions = options;
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Risposta del provider' } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const result = await chatWithProvider(
      { kind: 'openai', name: 'OpenAI', model: 'gpt-test' },
      'chiave-segreta',
      [{ role: 'user', content: 'Prima domanda' }, { role: 'assistant', content: 'Prima risposta' }, { role: 'user', content: 'Seconda domanda' }],
      { summary: 'Contesto di prova' }
    );
    assert.equal(result, 'Risposta del provider');
    assert.equal(requestUrl, 'https://api.openai.com/v1/chat/completions');
    assert.ok(!requestUrl.includes('chiave-segreta'), 'chiave mai nell’URL');
    assert.equal(requestOptions.headers.Authorization, 'Bearer chiave-segreta');
    const sent = JSON.parse(requestOptions.body);
    assert.equal(sent.model, 'gpt-test');
    assert.equal(sent.messages[0].role, 'system');
    assert.match(sent.messages[0].content, /Contesto di prova/);
    assert.deepEqual(sent.messages.slice(1).map((m) => m.role), ['user', 'assistant', 'user']);
    assert.equal(sent.messages[3].content, 'Seconda domanda');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Claude con OAuth: Bearer, beta OAuth, identità Claude Code e nessuna API key', async () => {
  const originalFetch = globalThis.fetch;
  let requestUrl = '';
  let requestOptions;
  globalThis.fetch = async (url, options) => {
    requestUrl = String(url);
    requestOptions = options;
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'Risposta OAuth' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const blob = JSON.stringify({ v: 1, accessToken: 'sk-ant-oat01-test', refreshToken: 'sk-ant-ort01-test', expiresAt: Date.now() + 3600_000 });
    const result = await chatWithProvider({ kind: 'anthropic', name: 'Claude OAuth' }, blob, [{ role: 'user', content: 'Ciao' }], EMPTY_CTX);
    assert.equal(result, 'Risposta OAuth');
    assert.equal(requestUrl, 'https://api.anthropic.com/v1/messages');
    assert.equal(requestOptions.headers.Authorization, 'Bearer sk-ant-oat01-test');
    assert.equal(requestOptions.headers['anthropic-beta'], 'oauth-2025-04-20');
    assert.equal(requestOptions.headers['x-api-key'], undefined, 'token OAuth non passato come API key');
    const sent = JSON.parse(requestOptions.body);
    assert.ok(Array.isArray(sent.system));
    assert.equal(sent.system[0].text, "You are Claude Code, Anthropic's official CLI for Claude.");
    assert.match(sent.system[1].text, /coach AI/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Claude con OAuth rifiutato: codice ai_oauth per il rinnovo automatico', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'invalid bearer token' } }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  try {
    const blob = JSON.stringify({ v: 1, accessToken: 'sk-ant-oat01-old', refreshToken: 'sk-ant-ort01-old', expiresAt: Date.now() + 3600_000 });
    await assert.rejects(
      () => chatWithProvider({ kind: 'anthropic', name: 'Claude OAuth' }, blob, [{ role: 'user', content: 'Ciao' }], EMPTY_CTX),
      (err) => {
        assert.equal(err.status, 502);
        assert.equal(err.code, 'ai_oauth');
        assert.match(err.message, /Collegamento OAuth non più valido o scaduto \(HTTP 401\)/);
        return true;
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
