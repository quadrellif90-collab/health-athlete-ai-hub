import test from 'node:test';
import assert from 'node:assert/strict';
import { isJsonContentType, isSameOriginRequest, requestOrigin } from '../server/http-security.mjs';

function request(headers = {}, socket = {}) {
  return { headers, socket };
}

test('accetta solo l’origine applicativa configurata', () => {
  const req = request({ host: 'preview.example.test', origin: 'https://app.example.test', 'x-forwarded-host': 'attacker.example', 'x-forwarded-proto': 'https' });
  assert.equal(isSameOriginRequest(req, 'https://app.example.test'), true);
  assert.equal(isSameOriginRequest(req, 'https://other.example.test'), false);
});

test('non considera x-forwarded-host attendibile senza Fetch Metadata same-origin', () => {
  const req = request({ host: 'app.example.test', origin: 'https://attacker.example', 'x-forwarded-host': 'attacker.example', 'x-forwarded-proto': 'https' });
  assert.equal(requestOrigin(req), 'https://app.example.test');
  assert.equal(isSameOriginRequest(req), false);
});

test('accetta la stessa origine pubblica dietro proxy solo con Fetch Metadata same-origin', () => {
  const req = request({
    host: 'service.internal',
    origin: 'https://preview.example.test',
    'x-forwarded-host': 'preview.example.test',
    'x-forwarded-proto': 'https',
    'sec-fetch-site': 'same-origin'
  });
  assert.equal(isSameOriginRequest(req, 'https://app.example.test'), true);
  req.headers['sec-fetch-site'] = 'cross-site';
  assert.equal(isSameOriginRequest(req, 'https://app.example.test'), false);
});

test('rifiuta forwarded host ambiguo o senza metadati same-origin', () => {
  const req = request({
    host: 'service.internal',
    origin: 'https://preview.example.test',
    'x-forwarded-host': 'preview.example.test, attacker.example',
    'x-forwarded-proto': 'https',
    'sec-fetch-site': 'same-origin'
  });
  assert.equal(isSameOriginRequest(req), false);
  req.headers['x-forwarded-host'] = 'preview.example.test';
  delete req.headers['sec-fetch-site'];
  assert.equal(isSameOriginRequest(req), false);
});

test('accetta origine host/protocollo corrispondenti e rifiuta Origin cross-site anche con fetch metadata contraddittori', () => {
  const req = request({ host: 'app.example.test', origin: 'https://app.example.test', 'x-forwarded-proto': 'https', 'sec-fetch-site': 'same-origin' });
  assert.equal(isSameOriginRequest(req), true);
  req.headers.origin = 'https://evil.example';
  assert.equal(isSameOriginRequest(req), false);
});

test('senza Origin richiede Fetch Metadata same-origin', () => {
  assert.equal(isSameOriginRequest(request({ host: 'localhost:8080', 'sec-fetch-site': 'same-origin' })), true);
  assert.equal(isSameOriginRequest(request({ host: 'localhost:8080', 'sec-fetch-site': 'same-site' })), false);
  assert.equal(isSameOriginRequest(request({ host: 'localhost:8080' })), false);
});

test('accetta solo richieste JSON, anche con charset', () => {
  assert.equal(isJsonContentType(request({ 'content-type': 'application/json; charset=utf-8' })), true);
  assert.equal(isJsonContentType(request({ 'content-type': 'text/plain' })), false);
  assert.equal(isJsonContentType(request()), false);
});
