import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequestId, logLine, logEvent, healthPayload } from '../server/observability.mjs';

test('request id casuale e non vuoto', () => {
  const a = createRequestId();
  const b = createRequestId();
  assert.ok(a.length >= 12);
  assert.notEqual(a, b);
});

test('log JSON strutturato senza campi sensibili né newline', () => {
  const line = logLine('error', 'richiesta\nfallita', {
    requestId: 'abc', status: 500, path: '/api/state',
    token: 'segreto', email: 'a@b.c', authorization: 'Bearer x', nested: { a: 1 }
  }, new Date('2026-12-22T10:00:00Z'));
  const parsed = JSON.parse(line);
  assert.equal(parsed.ts, '2026-12-22T10:00:00.000Z');
  assert.equal(parsed.level, 'error');
  assert.equal(parsed.event, 'richiesta fallita');
  assert.equal(parsed.status, 500);
  assert.ok(!line.includes('segreto'));
  assert.ok(!line.includes('a@b.c'));
  assert.equal(parsed.nested, undefined);
});

test('logEvent scrive una sola riga col writer iniettato', () => {
  const lines = [];
  logEvent('info', 'avvio', { port: 8080 }, (l) => lines.push(l));
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).port, 8080);
});

test('health dichiara componenti senza segreti', () => {
  const prod = healthPayload({ version: '0.8.0', graphql: true, demo: false, encryptionConfigured: true, authConfigured: true, uptimeSec: 42.6 });
  assert.equal(prod.ok, true);
  assert.equal(prod.graphql, true);
  assert.equal(prod.components.database, 'configurato');
  assert.equal(prod.uptimeSec, 43);
  const demo = healthPayload({ version: '0.8.0', graphql: false, demo: true, encryptionConfigured: false, authConfigured: false, uptimeSec: -1 });
  assert.equal(demo.components.database, 'demo-in-memoria');
  assert.equal(demo.components.auth, 'demo');
  assert.equal(demo.uptimeSec, 0);
  const cron = healthPayload({ version: '1.1.1', graphql: true, demo: false, encryptionConfigured: true, authConfigured: true, uptimeSec: 1, cronSecretChars: 64 });
  assert.equal(cron.components.cron, 'configurato');
  assert.equal(cron.cronSecretChars, 64);
  const short = healthPayload({ version: '1.1.1', graphql: true, demo: false, encryptionConfigured: true, authConfigured: true, uptimeSec: 1, cronSecretChars: 12 });
  assert.equal(short.components.cron, 'non-configurato');
  assert.equal(short.cronSecretChars, 12);
});
