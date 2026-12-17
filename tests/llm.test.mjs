import test from 'node:test';
import assert from 'node:assert/strict';
import { chatWithProvider } from '../server/llm.mjs';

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
