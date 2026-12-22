import test from 'node:test';
import assert from 'node:assert/strict';
import { syncDecision, recordSyncMeta, isTransientError, retryDelayMs, withRetry, SYNC_STALE_MS } from '../server/sync-policy.mjs';

const NOW = Date.parse('2026-12-22T18:00:00.000Z');
const ago = (ms) => new Date(NOW - ms).toISOString();

test('syncDecision: fresco sotto 6h non è dovuto, stantio sopra sì', () => {
  assert.equal(syncDecision({ lastSyncAt: ago(SYNC_STALE_MS - 1000), now: NOW }).due, false);
  const stale = syncDecision({ lastSyncAt: ago(SYNC_STALE_MS + 1000), now: NOW });
  assert.equal(stale.due, true);
  assert.equal(stale.reason, 'stantio');
  assert.equal(syncDecision({ lastSyncAt: null, now: NOW }).reason, 'mai-sincronizzato');
});

test('syncDecision: backoff e tentativo recente bloccano l’auto-sync', () => {
  const meta = { lastSuccessAt: ago(24 * 3600e3), lastAttemptAt: ago(60e3), failures: 2, nextAttemptAt: new Date(NOW + 30 * 60e3).toISOString() };
  const blocked = syncDecision({ meta, now: NOW });
  assert.equal(blocked.due, false);
  assert.equal(blocked.reason, 'backoff');
  assert.ok(blocked.nextAttemptAt);
  const recent = syncDecision({ meta: { ...meta, nextAttemptAt: null }, now: NOW });
  assert.equal(recent.due, false);
  assert.equal(recent.reason, 'tentativo-recente');
});

test('recordSyncMeta: successo azzera, errore incrementa con backoff crescente', () => {
  const ok = recordSyncMeta({ failures: 3, nextAttemptAt: 'x' }, { ok: true, at: ago(0), tools: [{ name: 'get_sleep', status: 'ok', rows: 7, error: null }] });
  assert.equal(ok.failures, 0);
  assert.equal(ok.nextAttemptAt, null);
  assert.equal(ok.tools[0].name, 'get_sleep');
  const e1 = recordSyncMeta(null, { ok: false, at: ago(0), error: 'boom', random: () => 0.5 });
  const e2 = recordSyncMeta(e1, { ok: false, at: ago(0), error: 'boom', random: () => 0.5 });
  assert.equal(e1.failures, 1);
  assert.equal(e2.failures, 2);
  assert.ok(Date.parse(e2.nextAttemptAt) > Date.parse(e1.nextAttemptAt));
});

test('isTransientError: 429/5xx/timeout sì, auth/validazione no', () => {
  assert.equal(isTransientError({ status: 429 }), true);
  assert.equal(isTransientError({ status: 503 }), true);
  assert.equal(isTransientError({ status: 502, upstreamStatus: 400 }), false);
  assert.equal(isTransientError({ status: 401 }), false);
  assert.equal(isTransientError(new Error('fetch failed')), true);
  assert.equal(isTransientError(new Error('validation error: date required')), false);
});

test('withRetry: ritenta transitori, si ferma sui permanenti', async () => {
  let calls = 0;
  const out = await withRetry(async () => {
    calls += 1;
    if (calls < 3) { const e = new Error('rate'); e.status = 429; throw e; }
    return 'ok';
  }, { sleep: async () => {}, random: () => 0.5 });
  assert.equal(out, 'ok');
  assert.equal(calls, 3);
  let permanent = 0;
  await assert.rejects(withRetry(async () => {
    permanent += 1;
    const e = new Error('no'); e.status = 401; throw e;
  }, { sleep: async () => {} }));
  assert.equal(permanent, 1);
  assert.ok(retryDelayMs(0, () => 0.5) <= retryDelayMs(2, () => 0.5));
});
