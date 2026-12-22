import test from 'node:test';
import assert from 'node:assert/strict';
import { withDefaults } from '../server/store.mjs';
import {
  assessReadiness,
  hasTrainingAlertAttempt,
  hasWeeklyRecapAttempt,
  liveEmailDeliveryAllowed,
  normalizeTrainingAlertPreferences,
  trainingAlertCandidates,
  weekRecapPeriod
} from '../server/training-alerts.mjs';

const today = '2026-03-08';

test('abilita email reali solo con APP_URL HTTPS pubblico non-preview', () => {
  assert.equal(liveEmailDeliveryAllowed(''), false);
  assert.equal(liveEmailDeliveryAllowed('https://siviglino-cycling-xcwd--preview.freemilk.app'), false);
  assert.equal(liveEmailDeliveryAllowed('http://health-athlete.example'), false);
  assert.equal(liveEmailDeliveryAllowed('https://health-athlete.example'), true);
});

test('le preferenze alert sono opt-out per default e accettano solo true booleani', () => {
  assert.deepEqual(normalizeTrainingAlertPreferences(), {
    weeklyRecap: false,
    hardWorkoutReminder: false,
    lowReadiness: false
  });
  assert.deepEqual(normalizeTrainingAlertPreferences({ weeklyRecap: true, hardWorkoutReminder: 1, unknown: true }), {
    weeklyRecap: true,
    hardWorkoutReminder: false,
    lowReadiness: false
  });
  assert.deepEqual(withDefaults({}).preferences.trainingAlerts, {
    weeklyRecap: false,
    hardWorkoutReminder: false,
    lowReadiness: false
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
});
