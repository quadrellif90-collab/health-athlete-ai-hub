import test from 'node:test';
import assert from 'node:assert/strict';
import { applySecurityHeaders, sendJson, sendError, clientIp, enforceRateLimit, readJson, cookieValue, authTokens } from '../server/http-helpers.mjs';

function fakeRes() {
  return {
    headers: {}, headersSent: false, status: null, body: '',
    setHeader(name, value) { this.headers[name] = value; },
    writeHead(status, headers) { this.status = status; Object.assign(this.headers, headers); this.headersSent = true; },
    end(body = '') { this.body = body; }
  };
}

test('header di sicurezza: CSP/HSTS solo in produzione, niente font esterni', () => {
  const dev = fakeRes(); applySecurityHeaders(dev, false);
  assert.equal(dev.headers['X-Frame-Options'], 'DENY');
  assert.equal(dev.headers['Content-Security-Policy'], undefined);
  const prod = fakeRes(); applySecurityHeaders(prod, true);
  assert.match(prod.headers['Strict-Transport-Security'], /max-age=/);
  assert.ok(!prod.headers['Content-Security-Policy'].includes('googleapis'));
  assert.ok(!prod.headers['Content-Security-Policy'].includes('gstatic'));
});

test('sendJson/sendError: forma stabile e no-op se header già inviati', () => {
  const res = fakeRes(); sendError(res, 400, 'x', 'Messaggio');
  assert.equal(res.status, 400);
  assert.deepEqual(JSON.parse(res.body), { ok: false, error: { code: 'x', message: 'Messaggio' } });
  sendJson(res, 200, { ok: true });
  assert.equal(res.status, 400);
});

test('clientIp, cookieValue e authTokens', () => {
  assert.equal(clientIp({ headers: { 'x-forwarded-for': '1.2.3.4, 5.6.7.8' }, socket: {} }), '1.2.3.4');
  assert.equal(clientIp({ headers: {}, socket: { remoteAddress: '127.0.0.1' } }), '127.0.0.1');
  assert.equal(cookieValue({ headers: { cookie: 'a=1; hah_session=abc%20def' } }, 'hah_session'), 'abc def');
  assert.equal(cookieValue({ headers: { cookie: 'a=%E0%A4%A' } }, 'a'), null);
  assert.deepEqual(authTokens({ body: { session: { access_token: 'A', refresh_token: 'R' } } }), { accessToken: 'A', refreshToken: 'R' });
  assert.deepEqual(authTokens(null), { accessToken: '', refreshToken: '' });
});

test('enforceRateLimit: 429 italiano con Retry-After', () => {
  const res = fakeRes();
  const limiter = { check: () => ({ allowed: false, retryAfterSec: 42 }) };
  assert.equal(enforceRateLimit({ headers: {}, socket: {} }, res, limiter, 'u1'), false);
  assert.equal(res.status, 429);
  assert.equal(res.headers['Retry-After'], '42');
  assert.match(JSON.parse(res.body).error.message, /42 secondi/);
});

test('readJson: content-type, limite e JSON non valido', async () => {
  const req = (text, type = 'application/json') => Object.assign((async function* () { yield Buffer.from(text); })(), { headers: { 'content-type': type } });
  assert.deepEqual(await readJson(req('{"a":1}')), { a: 1 });
  assert.deepEqual(await readJson(req('')), {});
  await assert.rejects(readJson(req('{}', 'text/plain')), (err) => err.status === 415);
  await assert.rejects(readJson(req('{"a":123456}', 'application/json'), 4), (err) => err.status === 413);
  await assert.rejects(readJson(req('{no')), (err) => err.status === 400);
});
