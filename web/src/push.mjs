// Logica pura notifiche push del browser (testata in tests/push.test.mjs).
// Nessuna chiave VAPID qui: la pubblica arriva dal server a runtime, la
// privata resta sul server. Il permesso si chiede solo al tocco dell'utente.

/** Disponibilità del browser: service worker, PushManager e Notification. */
export function pushEnvironment({ nav, win } = {}) {
  const n = nav || (typeof navigator !== 'undefined' ? navigator : null);
  const w = win || (typeof window !== 'undefined' ? window : null);
  const supported = !!(n && 'serviceWorker' in n && w && 'PushManager' in w && 'Notification' in w);
  return { supported, reason: supported ? null : 'unsupported' };
}

/** Chiave VAPID pubblica base64url → byte (Uint8Array) per applicationServerKey. */
export function urlBase64ToUint8Array(base64) {
  const text = String(base64 || '').trim().replace(/=+$/, '');
  if (!text || !/^[A-Za-z0-9_-]+$/.test(text)) throw new Error('Chiave push non valida.');
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (text.length % 4)) % 4);
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

/** Opzioni di pushManager.subscribe: solo la chiave pubblica arriva dal server. */
export function subscribeOptions(publicKey) {
  const applicationServerKey = urlBase64ToUint8Array(publicKey);
  if (applicationServerKey.length !== 65 || applicationServerKey[0] !== 4) {
    throw new Error('Chiave pubblica VAPID non valida.');
  }
  return { userVisibleOnly: true, applicationServerKey };
}

/** Iscrizione del browser → JSON accettato da POST /api/push/subscribe. */
export function subscriptionPayload(subscription) {
  const json = subscription && typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription;
  const endpoint = String(json?.endpoint || '').trim();
  const p256dh = String(json?.keys?.p256dh || '').trim();
  const auth = String(json?.keys?.auth || '').trim();
  if (!endpoint || !p256dh || !auth) throw new Error('Iscrizione push non valida.');
  return { endpoint, keys: { p256dh, auth } };
}

/** Stato dell'ultimo invio push in Integrazioni (italiano, senza dettagli tecnici). */
export function pushLastText(lastPush) {
  if (!lastPush || !lastPush.at) return 'Nessun invio push finora.';
  const date = new Date(lastPush.at);
  const when = Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
  const kind = { 'weekly-recap': 'Recap settimanale', 'monthly-recap': 'Recap mensile', 'hard-workout': 'Sedute dure', 'low-readiness': 'Readiness bassa', 'diary-reminder': 'Promemoria diario' }[lastPush.kind] || 'Avviso';
  const state = lastPush.ok
    ? `Riuscito${lastPush.sent ? ` · ${lastPush.sent} dispositivi` : ''}`
    : (lastPush.sent === 0 && lastPush.failed === 0 ? 'Nessun dispositivo attivo' : 'Fallito');
  return `${kind} · ${state}${when ? ` · ${when}` : ''}`;
}
