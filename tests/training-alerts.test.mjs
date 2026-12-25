import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { withDefaults } from '../server/store.mjs';
import {
  assessReadiness,
  hasTrainingAlertAttempt,
  hasWeeklyRecapAttempt,
  hasMonthlyRecapAttempt,
  hasDiaryReminderAttempt,
  liveEmailDeliveryAllowed,
  normalizeTrainingAlertPreferences,
  normalizePushSubscription,
  normalizePushSubscriptions,
  addPushSubscription,
  removePushSubscription,
  normalizePushLast,
  pushDeliveryKey,
  MAX_PUSH_SUBSCRIPTIONS,
  trainingAlertCandidates,
  weekRecapPeriod
} from '../server/training-alerts.mjs';

const today = '2026-03-08';

function pushKeys() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  return { p256dh: ecdh.getPublicKey().toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') };
}

test('abilita email reali solo con APP_URL HTTPS pubblico non-preview', () => {
  assert.equal(liveEmailDeliveryAllowed(''), false);
  assert.equal(liveEmailDeliveryAllowed('https://siviglino-cycling-xcwd--preview.freemilk.app'), false);
  assert.equal(liveEmailDeliveryAllowed('http://health-athlete.example'), false);
  assert.equal(liveEmailDeliveryAllowed('https://health-athlete.example'), true);
});

test('le preferenze alert sono opt-out per default e accettano solo true booleani', () => {
  assert.deepEqual(normalizeTrainingAlertPreferences(), {
    weeklyRecap: false,
    monthlyRecap: false,
    hardWorkoutReminder: false,
    lowReadiness: false,
    diaryReminder: false,
    push: false
  });
  assert.deepEqual(normalizeTrainingAlertPreferences({ weeklyRecap: true, monthlyRecap: true, hardWorkoutReminder: 1, push: true, diaryReminder: true, unknown: true }), {
    weeklyRecap: true,
    monthlyRecap: true,
    hardWorkoutReminder: false,
    lowReadiness: false,
    diaryReminder: true,
    push: true
  });
  assert.deepEqual(withDefaults({}).preferences.trainingAlerts, {
    weeklyRecap: false,
    monthlyRecap: false,
    hardWorkoutReminder: false,
    lowReadiness: false,
    diaryReminder: false,
    push: false
  });
});

test('seleziona solo workout di domani con carico almeno 60', () => {
  const state = { intervals: { events: [
    { date: '2026-03-09', category: 'WORKOUT', load: 60, startTime: '18:00', name: 'Soglia' },
    { date: '2026-03-09', category: 'WORKOUT', load: 59, name: 'Facile' },
    { date: '2026-03-08', category: 'WORKOUT', load: 90, name: 'Oggi' },
    { date: '2026-03-09', category: 'RACE', load: 120, name: 'Gara' },
    { date: '2026-03-09', category: 'NOTE', load: 100, name: 'Nota' }
  ] } };
  const [alert] = trainingAlertCandidates(state, today);
  assert.equal(alert.type, 'hard-workout');
  assert.equal(alert.key, 'hard-workout:2026-03-09');
  assert.deepEqual(alert.workouts.map((event) => event.name), ['Soglia']);
});

test('la readiness misurata prevale sulla stima e la stima è marcata', () => {
  const measured = assessReadiness({ intervals: { wellness: [
    { date: today, readiness: 54, sleepHours: 8, hrv: 70, restingHr: 48, ctl: 50, atl: 40 }
  ] } }, today);
  assert.deepEqual(measured, { score: 54, source: 'intervals', date: today });

  const estimated = assessReadiness({ intervals: { wellness: [
    { date: today, readiness: null, sleepHours: 4, hrv: 40, restingHr: 60, ctl: 40, atl: 65 }
  ] } }, today);
  assert.deepEqual(estimated, { score: 28, source: 'stima', date: today });
  assert.equal(assessReadiness({ intervals: { wellness: [{ date: '2026-03-06', readiness: 20 }] } }, today), null);
});

test('l’alert readiness usa la soglia stretta sotto 55 e non dati vecchi', () => {
  const atThreshold = { intervals: { wellness: [{ date: today, readiness: 55 }] } };
  assert.deepEqual(trainingAlertCandidates(atThreshold, today), []);
  const belowThreshold = { intervals: { wellness: [{ date: today, readiness: 54 }] } };
  assert.equal(trainingAlertCandidates(belowThreshold, today)[0].type, 'low-readiness');
  assert.deepEqual(trainingAlertCandidates({ intervals: { wellness: [{ date: '2026-03-06', readiness: 20 }] } }, today), []);
});

test('deduplica recap per settimana e alert per chiave anche dopo un fallimento', () => {
  const period = weekRecapPeriod(today);
  assert.equal(period, '2026-03-02');
  assert.equal(hasWeeklyRecapAttempt({ period, status: 'sent' }, period, `${today}T12:00:00.000Z`), true);
  assert.equal(hasWeeklyRecapAttempt({ period, status: 'failed' }, period, `${today}T12:00:00.000Z`), true);
  assert.equal(hasWeeklyRecapAttempt({ period, status: 'simulated' }, period, `${today}T12:00:00.000Z`), true);
  assert.equal(hasWeeklyRecapAttempt({ period: '2026-02-23', status: 'sent' }, period, `${today}T12:00:00.000Z`), false);
  assert.equal(hasTrainingAlertAttempt([{ key: 'low-readiness:2026-03-08', status: 'failed' }], 'low-readiness:2026-03-08'), true);
  assert.equal(hasTrainingAlertAttempt([{ key: 'low-readiness:2026-03-08', status: 'simulated' }], 'low-readiness:2026-03-08'), true);
  assert.equal(hasTrainingAlertAttempt([{ key: 'low-readiness:2026-03-08', status: 'sent' }], 'low-readiness:2026-03-09'), false);
  assert.equal(hasWeeklyRecapAttempt({ period, status: 'sending', attemptedAt: '2026-03-08T11:59:00.000Z' }, period, `${today}T12:00:00.000Z`), true);
  assert.equal(hasWeeklyRecapAttempt({ period, status: 'sending', attemptedAt: '2026-03-08T11:00:00.000Z' }, period, `${today}T12:00:00.000Z`), false);
  assert.equal(hasMonthlyRecapAttempt({ period: '2026-02', status: 'sent' }, '2026-02', `${today}T12:00:00.000Z`), true);
  assert.equal(hasMonthlyRecapAttempt({ period: '2026-02', status: 'failed' }, '2026-02', `${today}T12:00:00.000Z`), true);
  assert.equal(hasMonthlyRecapAttempt({ period: '2026-01', status: 'sent' }, '2026-02', `${today}T12:00:00.000Z`), false);
  assert.equal(hasMonthlyRecapAttempt({ period: '2026-02', status: 'sending', attemptedAt: '2026-03-08T11:59:00.000Z' }, '2026-02', `${today}T12:00:00.000Z`), true);
  assert.equal(hasMonthlyRecapAttempt({ period: '2026-02', status: 'sending', attemptedAt: '2026-03-08T11:00:00.000Z' }, '2026-02', `${today}T12:00:00.000Z`), false);
  assert.equal(hasDiaryReminderAttempt({ period: today, status: 'sent' }, today, `${today}T19:30:00.000Z`), true);
  assert.equal(hasDiaryReminderAttempt({ period: today, status: 'failed' }, today, `${today}T19:30:00.000Z`), true);
  assert.equal(hasDiaryReminderAttempt({ period: '2026-03-07', status: 'sent' }, today, `${today}T19:30:00.000Z`), false);
  assert.equal(hasDiaryReminderAttempt({ period: today, status: 'sending', attemptedAt: '2026-03-08T19:29:00.000Z' }, today, `${today}T19:30:00.000Z`), true);
  assert.equal(hasDiaryReminderAttempt({ period: today, status: 'sending', attemptedAt: '2026-03-08T18:30:00.000Z' }, today, `${today}T19:30:00.000Z`), false);
});


test('iscrizione push: endpoint https pubblico e chiavi p256dh/auth valide', () => {
  const keys = pushKeys();
  const ok = normalizePushSubscription({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys });
  assert.equal(ok.id.length, 22);
  assert.equal(ok.endpoint, 'https://fcm.googleapis.com/fcm/send/abc123');
  assert.equal(ok.keys.p256dh, keys.p256dh);
  assert.equal(ok.keys.auth, keys.auth);

  assert.equal(normalizePushSubscription({ endpoint: 'http://fcm.googleapis.com/fcm/send/abc', keys }), null, 'solo https');
  assert.equal(normalizePushSubscription({ endpoint: 'https://localhost/push', keys }), null, 'niente localhost');
  assert.equal(normalizePushSubscription({ endpoint: 'https://192.168.1.10/push', keys }), null, 'niente IP');
  assert.equal(normalizePushSubscription({ endpoint: 'https://fcm.googleapis.com/push', keys: { ...keys, auth: 'corto' } }), null, 'auth 16 byte');
  assert.equal(normalizePushSubscription({ endpoint: 'https://fcm.googleapis.com/push', keys: { ...keys, p256dh: 'A'.repeat(86) } }), null, 'p256dh valida');
  const other = crypto.createECDH('prime256v1'); other.generateKeys();
  const compressed = Buffer.concat([Buffer.from([2]), other.getPublicKey().subarray(1)]).toString('base64url');
  assert.equal(normalizePushSubscription({ endpoint: 'https://fcm.googleapis.com/push', keys: { ...keys, p256dh: compressed } }), null, 'punto non compresso');
});

test('iscrizioni push: deduplica per dispositivo, tetto 8 e rimozione per endpoint', () => {
  const keys = pushKeys();
  let list = [];
  for (let i = 0; i < MAX_PUSH_SUBSCRIPTIONS + 1; i += 1) {
    list = addPushSubscription(list, { endpoint: `https://fcm.googleapis.com/fcm/send/dev-${i}`, keys }, new Date(Date.UTC(2026, 2, 8, 10, i)));
  }
  assert.equal(list.length, MAX_PUSH_SUBSCRIPTIONS);
  assert.ok(!list.some((item) => item.endpoint.endsWith('dev-0')), 'scarta la più vecchia');

  const again = addPushSubscription(list, { endpoint: 'https://fcm.googleapis.com/fcm/send/dev-1', keys }, new Date(Date.UTC(2026, 2, 8, 11)));
  assert.equal(again.length, MAX_PUSH_SUBSCRIPTIONS);
  assert.equal(again.filter((item) => item.endpoint.endsWith('dev-1')).length, 1, 'niente duplicati');
  assert.equal(again.find((item) => item.endpoint.endsWith('dev-1')).createdAt, '2026-03-08T10:01:00.000Z', 'conserva createdAt');

  const removed = removePushSubscription(again, 'https://fcm.googleapis.com/fcm/send/dev-1');
  assert.equal(removed.length, MAX_PUSH_SUBSCRIPTIONS - 1);
  assert.ok(!removed.some((item) => item.endpoint.endsWith('dev-1')));

  const stored = withDefaults({ trainingAlerts: { pushSubscriptions: again, pushLast: { at: '2026-03-08T10:30:00.000Z', kind: 'weekly-recap', ok: true, sent: 2, failed: 0 } } });
  assert.equal(stored.trainingAlerts.pushSubscriptions.length, MAX_PUSH_SUBSCRIPTIONS);
  assert.deepEqual(stored.trainingAlerts.pushLast, { at: '2026-03-08T10:30:00.000Z', kind: 'weekly-recap', ok: true, sent: 2, failed: 0 });
  const monthly = withDefaults({ trainingAlerts: { monthlyRecap: { period: '2026-02', status: 'sent', attemptedAt: '2026-03-01T08:00:00.000Z' } } });
  assert.deepEqual(monthly.trainingAlerts.monthlyRecap, { period: '2026-02', status: 'sent', attemptedAt: '2026-03-01T08:00:00.000Z' });
  assert.equal(withDefaults({ trainingAlerts: { monthlyRecap: { period: '2026-02-01', status: 'sent', attemptedAt: 'x' } } }).trainingAlerts.monthlyRecap, null);
  const diary = withDefaults({ trainingAlerts: { diaryReminder: { period: '2026-03-08', status: 'simulated', attemptedAt: '2026-03-08T19:30:00.000Z' } } });
  assert.deepEqual(diary.trainingAlerts.diaryReminder, { period: '2026-03-08', status: 'simulated', attemptedAt: '2026-03-08T19:30:00.000Z' });
  assert.equal(withDefaults({ trainingAlerts: { diaryReminder: { period: '2026-03', status: 'sent', attemptedAt: 'x' } } }).trainingAlerts.diaryReminder, null);
});

test('ultimo invio push e chiave di consegna dedicata', () => {
  assert.deepEqual(normalizePushLast({ at: '2026-03-08T10:30:00.000Z', kind: 'hard-workout', ok: false, sent: 0, failed: 1 }), { at: '2026-03-08T10:30:00.000Z', kind: 'hard-workout', ok: false, sent: 0, failed: 1 });
  assert.equal(normalizePushLast({ at: 'non-data', kind: 'weekly-recap', ok: true, sent: 1, failed: 0 }), null);
  assert.equal(normalizePushLast({ at: '2026-03-08T10:30:00.000Z', kind: 'altro', ok: true, sent: 1, failed: 0 }), null);
  assert.deepEqual(normalizePushLast({ at: '2026-03-08T19:30:00.000Z', kind: 'diary-reminder', ok: true, sent: 1, failed: 0 }), { at: '2026-03-08T19:30:00.000Z', kind: 'diary-reminder', ok: true, sent: 1, failed: 0 });
  assert.equal(pushDeliveryKey('hard-workout:2026-03-09'), 'push:hard-workout:2026-03-09');
  assert.equal(hasTrainingAlertAttempt([{ key: 'push:hard-workout:2026-03-09', status: 'sent' }], pushDeliveryKey('hard-workout:2026-03-09')), true);
});
