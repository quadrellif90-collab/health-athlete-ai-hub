/**
 * Web Push senza dipendenze: VAPID (JWT ES256), cifratura aes128gcm
 * (RFC 8291 / RFC 8188) e invio HTTP. Le chiavi VAPID vivono solo nelle env
 * del server; la privata non esce mai dal server. Test in tests/web-push.test.mjs.
 */
import crypto from 'node:crypto';

const MAX_PAYLOAD_BYTES = 3800;
const PUSH_TTL_SECONDS = 12 * 60 * 60;
const RECORD_SIZE = 4096;
const B64URL = /^[A-Za-z0-9_-]+$/;
export const PUSH_KINDS = Object.freeze(['weekly-recap', 'monthly-recap', 'hard-workout', 'low-readiness', 'diary-reminder']);

function decodeKey(value) {
  const text = String(value || '').trim();
  if (!text || !B64URL.test(text)) return null;
  try {
    const buf = Buffer.from(text, 'base64url');
    return buf.length && buf.toString('base64url') === text ? buf : null;
  } catch { return null; }
}

/**
 * Configurazione VAPID dalle env: pubblica 65 byte (punto non compresso P-256,
 * base64url), privata 32 byte (base64url), subject mailto: o https. Se manca
 * o non è coerente, configured=false e il push resta spento.
 */
export function vapidConfig(env = {}) {
  const publicKey = String(env?.VAPID_PUBLIC_KEY || '').trim();
  const privateKey = String(env?.VAPID_PRIVATE_KEY || '').trim();
  const subject = String(env?.VAPID_SUBJECT || '').trim();
  const empty = { configured: false, publicKey: null, privateKey: null, subject: null };
  if (!publicKey || !privateKey || !subject) return empty;
  if (!/^(mailto:|https:\/\/)/.test(subject) || subject.length > 320) return empty;
  const pub = decodeKey(publicKey);
  const priv = decodeKey(privateKey);
  if (!pub || pub.length !== 65 || pub[0] !== 4) return empty;
  if (!priv || priv.length !== 32) return empty;
  try {
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.setPrivateKey(priv);
    if (!ecdh.getPublicKey().equals(pub)) return empty;
  } catch { return empty; }
  return { configured: true, publicKey: pub.toString('base64url'), privateKey: priv.toString('base64url'), subject };
}

/** JWT VAPID ES256 (raw R||S, come richiesto da RFC 8292). */
export function vapidJwt(endpoint, config, now = new Date()) {
  if (!config?.configured) throw new Error('VAPID non configurate.');
  let audience = '';
  try { audience = new URL(String(endpoint || '')).origin; } catch { throw new Error('Endpoint push non valido.'); }
  const nowSec = Math.floor(new Date(now).getTime() / 1000);
  const header = Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })).toString('base64url');
  const claims = Buffer.from(JSON.stringify({ aud: audience, exp: nowSec + 12 * 3600, sub: config.subject })).toString('base64url');
  const pub = decodeKey(config.publicKey);
  const priv = decodeKey(config.privateKey);
  if (!pub || !priv) throw new Error('Chiavi VAPID non valide.');
  const key = crypto.createPrivateKey({
    key: {
      kty: 'EC', crv: 'P-256',
      d: priv.toString('base64url'),
      x: pub.subarray(1, 33).toString('base64url'),
      y: pub.subarray(33, 65).toString('base64url')
    },
    format: 'jwk'
  });
  const signature = crypto.sign('sha256', Buffer.from(`${header}.${claims}`), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `${header}.${claims}.${signature}`;
}

function hkdfExpand(prk, info, length, counter) {
  const block = crypto.createHmac('sha256', prk).update(Buffer.concat([info, Buffer.from([counter])])).digest();
  return block.subarray(0, length);
}

/**
 * Corpo aes128gcm (RFC 8291): salt(16) || rs(4) || idlen(1) || chiave server(65)
 * || cifrato || tag(16). Il plaintext finisce con 0x02 (ultimo record).
 */
export function encryptPushPayload(payload, keys) {
  const text = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload ?? ''), 'utf8');
  if (text.length > MAX_PAYLOAD_BYTES) throw new Error('Payload push troppo grande.');
  const uaPublic = decodeKey(keys?.p256dh);
  const authSecret = decodeKey(keys?.auth);
  if (!uaPublic || uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('Chiave p256dh non valida.');
  if (!authSecret || authSecret.length !== 16) throw new Error('Chiave auth non valida.');
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const info = Buffer.concat([Buffer.from('WebPush: info\0', 'utf8'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, info, 32));
  const salt = crypto.randomBytes(16);
  const prk = crypto.createHmac('sha256', salt).update(ikm).digest();
  const cekInfo = Buffer.from('Content-Encoding: aes128gcm\0', 'utf8');
  const cek = hkdfExpand(prk, cekInfo, 16, 1);
  const nonce = hkdfExpand(prk, cekInfo, 12, 2);
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce, { authTagLength: 16 });
  const encrypted = Buffer.concat([cipher.update(Buffer.concat([text, Buffer.from([2])])), cipher.final()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, encrypted, cipher.getAuthTag()]);
}

/** Payload JSON breve per la notifica: titolo e testo compattati e limitati. */
export function pushAlertPayload({ kind, title, text, url = '/' } = {}) {
  if (!PUSH_KINDS.includes(kind)) throw new Error('Tipo di avviso push non valido.');
  const clean = (value, max) => String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
  const target = typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? url.slice(0, 200) : '/';
  return JSON.stringify({ title: clean(title, 80) || 'Health Athlete AI Hub', body: clean(text, 180), url: target, kind });
}

async function sendWebPush(subscription, payload, vapid, options = {}) {
  if (!vapid?.configured || !vapid.publicKey || !vapid.privateKey || !vapid.subject) {
    return { ok: false, status: 0, gone: false, error: 'VAPID non configurate' };
  }
  let endpoint = '';
  try {
    const url = new URL(String(subscription?.endpoint || ''));
    if (url.protocol !== 'https:') throw new Error('https');
    endpoint = url.href;
  } catch { return { ok: false, status: 0, gone: false, error: 'Endpoint push non valido' }; }
  let body = null;
  try { body = encryptPushPayload(payload, subscription?.keys); }
  catch { return { ok: false, status: 0, gone: false, error: 'Cifratura push non riuscita' }; }
  let authorization = '';
  try { authorization = `vapid t=${vapidJwt(endpoint, vapid, options.now || new Date())}, k=${vapid.publicKey}`; }
  catch { return { ok: false, status: 0, gone: false, error: 'Firma VAPID non riuscita' }; }
  const fetchImpl = options.fetchImpl || fetch;
  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: authorization,
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(PUSH_TTL_SECONDS),
        Urgency: 'normal'
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(Number(options.timeoutMs) || 10000)
    });
    const status = Number(res?.status) || 0;
    const gone = status === 404 || status === 410;
    return { ok: !!res?.ok, status, gone, error: res?.ok ? null : `Push ${status}` };
  } catch { return { ok: false, status: 0, gone: false, error: 'Rete push non disponibile' }; }
}

/**
 * Invia lo stesso payload a tutte le iscrizioni: tiene le riuscite e quelle
 * fallite in modo transitorio, scarta le scadute (404/410). Restituisce i
 * conteggi e l'elenco `kept` da salvare nello stato.
 */
export async function sendPushCampaign(subscriptions, payload, vapid, options = {}) {
  if (!vapid?.configured) return { kept: [], sent: 0, failed: 0, removed: 0 };
  const list = Array.isArray(subscriptions) ? subscriptions : [];
  const kept = [];
  let sent = 0;
  let failed = 0;
  let removed = 0;
  for (const subscription of list) {
    const result = await sendWebPush(subscription, payload, vapid, options);
    if (result.gone) { removed += 1; continue; }
    kept.push(subscription);
    if (result.ok) sent += 1;
    else failed += 1;
  }
  return { kept, sent, failed, removed };
}
