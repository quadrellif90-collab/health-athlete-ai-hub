import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { pushEnvironment, urlBase64ToUint8Array, subscribeOptions, subscriptionPayload, pushLastText } from '../web/src/push.mjs';

test('disponibilità push solo con service worker, PushManager e Notification', () => {
  const win = { PushManager: function PushManager() {}, Notification: function Notification() {} };
  assert.deepEqual(pushEnvironment({ nav: { serviceWorker: {} }, win }), { supported: true, reason: null });
  assert.equal(pushEnvironment({ nav: {}, win }).supported, false);
  assert.equal(pushEnvironment({ nav: { serviceWorker: {} }, win: { Notification: win.Notification } }).supported, false);
  assert.equal(pushEnvironment({ nav: { serviceWorker: {} }, win: { PushManager: win.PushManager } }).supported, false);
});

test('chiave VAPID pubblica dal server: byte corretti e opzioni subscribe', () => {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const pub = ecdh.getPublicKey();
  const b64 = pub.toString('base64url');
  const bytes = urlBase64ToUint8Array(b64);
  assert.equal(bytes.length, 65);
  assert.equal(bytes[0], 4);
  assert.deepEqual([...bytes], [...pub]);
  const opts = subscribeOptions(b64);
  assert.equal(opts.userVisibleOnly, true);
  assert.equal(opts.applicationServerKey.length, 65);
  assert.throws(() => urlBase64ToUint8Array('***'), /non valida/);
  assert.throws(() => subscribeOptions(Buffer.from([4, 1, 2]).toString('base64url')), /VAPID/);
});

test('iscrizione browser → payload JSON per il server', () => {
  const payload = subscriptionPayload({
    endpoint: 'https://fcm.googleapis.com/fcm/send/abc',
    toJSON() { return { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'chiave-pubblica', auth: 'segreto' } }; }
  });
  assert.deepEqual(payload, { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'chiave-pubblica', auth: 'segreto' } });
  assert.throws(() => subscriptionPayload({ endpoint: 'https://esempio.example', keys: {} }), /non valida/);
});

test('stato ultimo invio push in italiano', () => {
  assert.equal(pushLastText(null), 'Nessun invio push finora.');
  assert.match(pushLastText({ at: '2026-12-23T18:00:00.000Z', kind: 'weekly-recap', ok: true, sent: 2, failed: 0 }), /^Recap settimanale · Riuscito · 2 dispositivi/);
  assert.match(pushLastText({ at: '2026-12-31T18:00:00.000Z', kind: 'monthly-recap', ok: true, sent: 1, failed: 0 }), /^Recap mensile · Riuscito · 1 dispositivi/);
  assert.match(pushLastText({ at: '2026-12-23T18:00:00.000Z', kind: 'low-readiness', ok: false, sent: 0, failed: 1 }), /^Readiness bassa · Fallito/);
  assert.match(pushLastText({ at: '2026-12-23T18:00:00.000Z', kind: 'hard-workout', ok: false, sent: 0, failed: 0 }), /^Sedute dure · Nessun dispositivo attivo/);
  assert.match(pushLastText({ at: '2026-12-23T19:30:00.000Z', kind: 'diary-reminder', ok: true, sent: 1, failed: 0 }), /^Promemoria diario · Riuscito · 1 dispositivi/);
});
