import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { vapidConfig, vapidJwt, encryptPushPayload, pushAlertPayload, sendPushCampaign } from '../server/web-push.mjs';

function vapidKeys() {
  const pair = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = pair.publicKey.export({ format: 'jwk' });
  const priv = pair.privateKey.export({ format: 'jwk' });
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]);
  return {
    env: { VAPID_PUBLIC_KEY: pub.toString('base64url'), VAPID_PRIVATE_KEY: priv.d, VAPID_SUBJECT: 'mailto:test@example.com' },
    publicObject: pair.publicKey,
    publicKey: pub.toString('base64url')
  };
}

function subscriberKeys() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const publicKey = ecdh.getPublicKey();
  const auth = crypto.randomBytes(16);
  return {
    ecdh,
    publicKey,
    auth,
    keys: { p256dh: publicKey.toString('base64url'), auth: auth.toString('base64url') }
  };
}

test('configurazione VAPID: chiavi valide, mancanti o incoerenti spengono il push', () => {
  const good = vapidKeys();
  const config = vapidConfig(good.env);
  assert.equal(config.configured, true);
  assert.equal(config.publicKey, good.publicKey);
  assert.equal(config.subject, 'mailto:test@example.com');
  assert.equal(typeof config.privateKey, 'string');

  assert.equal(vapidConfig({}).configured, false);
  assert.equal(vapidConfig({ ...good.env, VAPID_SUBJECT: 'test@example.com' }).configured, false, 'subject mailto/https');
  assert.equal(vapidConfig({ ...good.env, VAPID_PUBLIC_KEY: 'corto' }).configured, false);
  assert.equal(vapidConfig({ ...good.env, VAPID_PRIVATE_KEY: 'corto' }).configured, false);
  const other = vapidKeys();
  assert.equal(vapidConfig({ ...good.env, VAPID_PRIVATE_KEY: other.env.VAPID_PRIVATE_KEY }).configured, false, 'coppia incoerente');
});

test('JWT VAPID ES256: firma verificabile, audience e scadenza', () => {
  const good = vapidKeys();
  const config = vapidConfig(good.env);
  const now = new Date('2026-12-23T12:00:00.000Z');
  const jwt = vapidJwt('https://fcm.googleapis.com/fcm/send/abc?token=1', config, now);
  const [header, claims, signature] = jwt.split('.');
  assert.equal(header && claims && signature ? true : false, true);
  assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url').toString('utf8')), { typ: 'JWT', alg: 'ES256' });
  const payload = JSON.parse(Buffer.from(claims, 'base64url').toString('utf8'));
  assert.equal(payload.aud, 'https://fcm.googleapis.com');
  assert.equal(payload.sub, 'mailto:test@example.com');
  assert.equal(payload.exp, Math.floor(now.getTime() / 1000) + 12 * 3600);
  const ok = crypto.verify('sha256', Buffer.from(`${header}.${claims}`), { key: good.publicObject, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
  assert.equal(ok, true);
  assert.throws(() => vapidJwt('https://fcm.googleapis.com/push', { configured: false }), /VAPID/);
});

test('cifratura aes128gcm: il destinatario decifra payload e record finale 0x02', () => {
  const good = vapidKeys();
  const sub = subscriberKeys();
  const payload = JSON.stringify({ title: 'Recap settimanale', body: 'Settimana pronta', url: '/' });
  const body = encryptPushPayload(payload, sub.keys);

  assert.equal(body.readUInt32BE(16), 4096, 'record size');
  const idLen = body[20];
  assert.equal(idLen, 65);
  const asPublic = body.subarray(21, 21 + idLen);
  assert.equal(asPublic[0], 4);
  assert.equal(asPublic.length, 65);
  const salt = body.subarray(0, 16);
  const record = body.subarray(21 + idLen);
  assert.equal(record.length, Buffer.byteLength(payload) + 1 + 16);

  const ecdh = crypto.createECDH('prime256v1');
  ecdh.setPrivateKey(sub.ecdh.getPrivateKey());
  const shared = ecdh.computeSecret(asPublic);
  const info = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), sub.publicKey, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, sub.auth, info, 32));
  const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
  const expand = (infoBuf, length, counter) => crypto.createHmac('sha256', prk).update(Buffer.concat([infoBuf, Buffer.from([counter])])).digest().subarray(0, length);
  const cekInfo = Buffer.from('Content-Encoding: aes128gcm\0', 'utf8');
  const cek = expand(cekInfo, 16, 1);
  const nonce = expand(cekInfo, 12, 2);
  const decipher = crypto.createDecipheriv('aes-128-gcm', cek, nonce, { authTagLength: 16 });
  decipher.setAuthTag(record.subarray(record.length - 16));
  const plain = Buffer.concat([decipher.update(record.subarray(0, record.length - 16)), decipher.final()]);
  assert.equal(plain[plain.length - 1], 2, 'record finale 0x02');
  assert.equal(plain.subarray(0, plain.length - 1).toString('utf8'), payload);

  const again = encryptPushPayload(payload, sub.keys);
  assert.ok(!again.equals(body), 'salt e chiave effimera cambiano a ogni invio');
  assert.throws(() => encryptPushPayload(payload, { p256dh: 'x', auth: sub.keys.auth }), /p256dh/);
  assert.throws(() => encryptPushPayload('x'.repeat(4000), sub.keys), /grande/);
});

test('payload notifica: breve, senza righe multiple, tipo valido', () => {
  const raw = pushAlertPayload({ kind: 'hard-workout', title: `Allenamento   intenso\ndomani ${'x'.repeat(120)}`, text: `Ciao Filippo,\n\nDomani hai ${'una seduta dura '.repeat(30)}` });
  const data = JSON.parse(raw);
  assert.equal(data.kind, 'hard-workout');
  assert.equal(data.url, '/');
  assert.ok(data.title.length <= 80);
  assert.ok(data.body.length <= 180);
  assert.ok(!/\s{2,}/.test(data.title) && !data.title.includes('\n'));
  assert.equal(pushAlertPayload({ kind: 'low-readiness', title: 'Bassa', text: 'Riposo', url: 'https://evil.example' }).includes('"url":"/"'), true);
  assert.equal(JSON.parse(pushAlertPayload({ kind: 'monthly-recap', title: 'Recap mensile', text: 'Riepilogo' })).kind, 'monthly-recap');
  assert.equal(JSON.parse(pushAlertPayload({ kind: 'diary-reminder', title: 'Promemoria diario', text: 'Diario vuoto' })).kind, 'diary-reminder');
  assert.throws(() => pushAlertPayload({ kind: 'altro', title: 'x', text: 'y' }), /Tipo/);
});

test('invio campagna: 410 rimossa, 500 conta fallita, chiavi mai nel payload', async () => {
  const good = vapidKeys();
  const vapid = vapidConfig(good.env);
  const keys = subscriberKeys();
  const subs = [
    { id: 'a', endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: keys.keys },
    { id: 'b', endpoint: 'https://fcm.googleapis.com/fcm/send/b', keys: keys.keys },
    { id: 'c', endpoint: 'https://fcm.googleapis.com/fcm/send/c', keys: keys.keys }
  ];
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith('/a')) return { ok: true, status: 201 };
    if (url.endsWith('/b')) return { ok: false, status: 410 };
    return { ok: false, status: 500 };
  };
  const out = await sendPushCampaign(subs, '{"title":"x","body":"y","url":"/","kind":"weekly-recap"}', vapid, { fetchImpl });
  assert.equal(out.sent, 1);
  assert.equal(out.failed, 1);
  assert.equal(out.removed, 1);
  assert.deepEqual(out.kept.map((item) => item.id), ['a', 'c']);
  assert.equal(calls.length, 3);
  const headers = calls[0].init.headers;
  assert.match(headers.Authorization, /^vapid t=[^,]+, k=/);
  assert.equal(headers['Content-Encoding'], 'aes128gcm');
  assert.equal(headers['Content-Type'], 'application/octet-stream');
  assert.equal(headers.TTL, '43200');
  assert.ok(Buffer.isBuffer(calls[0].init.body));
  assert.ok(!JSON.stringify({ ...out, calls }).includes(good.env.VAPID_PRIVATE_KEY), 'privata VAPID mai nel risultato');
  assert.ok(!JSON.stringify(headers).includes(good.env.VAPID_PRIVATE_KEY), 'privata VAPID mai negli header');

  const noVapid = await sendPushCampaign(subs, 'x', { configured: false }, { fetchImpl });
  assert.deepEqual(noVapid, { kept: [], sent: 0, failed: 0, removed: 0 });
});
