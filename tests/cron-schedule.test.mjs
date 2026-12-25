import test from 'node:test';
import assert from 'node:assert/strict';
import { nightlyDueKey, weeklyDueKey, weeklyCycleKey, monthlyDueKey, monthlyCycleKey, diaryCheckKey, dueCronJobs } from '../server/cron-schedule.mjs';

test('cron notturno: dovuto dalle 03:00 locali e recuperabile in giornata', () => {
  // Inverno a Roma: UTC+1. 01:59 UTC = 02:59 locali, non ancora.
  assert.equal(nightlyDueKey(new Date('2026-12-24T01:59:00.000Z'), 'Europe/Rome'), '');
  // 02:00 UTC = 03:00 locali: in finestra.
  assert.equal(nightlyDueKey(new Date('2026-12-24T02:00:00.000Z'), 'Europe/Rome'), '2026-12-24');
  // 08:58 UTC = 09:58 locali: il ping GitHub in ritardo recupera il job.
  assert.equal(nightlyDueKey(new Date('2026-12-23T08:58:00.000Z'), 'Europe/Rome'), '2026-12-23');
  // Estate a Roma: UTC+2. 01:00 UTC = 03:00 locali.
  assert.equal(nightlyDueKey(new Date('2026-07-01T01:00:00.000Z'), 'Europe/Rome'), '2026-07-01');
  // Fuso atleta diverso dal server: rispetta il fuso passato.
  assert.equal(nightlyDueKey(new Date('2026-12-24T07:00:00.000Z'), 'America/New_York'), '');
  assert.equal(nightlyDueKey(new Date('2026-12-24T08:00:00.000Z'), 'America/New_York'), '2026-12-24');
});

test('cron settimanale: domenica dalle 18:00 locali, recupero lunedì mattina', () => {
  // Domenica 27 dicembre 2026, inverno a Roma (UTC+1).
  assert.equal(weeklyDueKey(new Date('2026-12-27T16:59:00.000Z'), 'Europe/Rome'), '');
  assert.equal(weeklyDueKey(new Date('2026-12-27T17:00:00.000Z'), 'Europe/Rome'), '2026-12-27');
  // Lunedì mattina: recupero della domenica saltata.
  assert.equal(weeklyDueKey(new Date('2026-12-28T10:30:00.000Z'), 'Europe/Rome'), '2026-12-27');
  // Lunedì pomeriggio: finestra di recupero chiusa.
  assert.equal(weeklyDueKey(new Date('2026-12-28T11:00:00.000Z'), 'Europe/Rome'), '');
  // Martedì: nessun recap.
  assert.equal(weeklyDueKey(new Date('2026-12-29T09:00:00.000Z'), 'Europe/Rome'), '');
  // La chiave del ciclo resta la domenica anche fuori finestra.
  assert.equal(weeklyCycleKey(new Date('2026-12-27T10:00:00.000Z'), 'Europe/Rome'), '2026-12-27');
  assert.equal(weeklyCycleKey(new Date('2026-12-28T17:00:00.000Z'), 'Europe/Rome'), '2026-12-27');
  assert.equal(weeklyCycleKey(new Date('2026-12-23T10:00:00.000Z'), 'Europe/Rome'), '2026-12-20');
});

test('cron mensile: giorno 1 dalle 03:00 locali, recupero giorno 2 fino alle 12:00', () => {
  assert.equal(monthlyCycleKey(new Date('2027-01-15T12:00:00.000Z'), 'Europe/Rome'), '2026-12');
  assert.equal(monthlyCycleKey(new Date('2027-03-01T08:00:00.000Z'), 'Europe/Rome'), '2027-02');
  assert.equal(monthlyDueKey(new Date('2027-01-01T01:59:00.000Z'), 'Europe/Rome'), '');
  assert.equal(monthlyDueKey(new Date('2027-01-01T02:00:00.000Z'), 'Europe/Rome'), '2026-12');
  assert.equal(monthlyDueKey(new Date('2027-01-02T10:59:00.000Z'), 'Europe/Rome'), '2026-12');
  assert.equal(monthlyDueKey(new Date('2027-01-02T11:00:00.000Z'), 'Europe/Rome'), '');
  assert.equal(monthlyDueKey(new Date('2027-01-03T09:00:00.000Z'), 'Europe/Rome'), '');
});

test('controllo promemoria diario: chiave oraria nel fuso del server', () => {
  assert.equal(diaryCheckKey(new Date('2026-12-24T19:05:00.000Z'), 'Europe/Rome'), '2026-12-24-20');
  assert.equal(diaryCheckKey(new Date('2026-12-24T20:55:00.000Z'), 'Europe/Rome'), '2026-12-24-21');
  assert.equal(diaryCheckKey(new Date('2026-07-01T18:00:00.000Z'), 'Europe/Rome'), '2026-07-01-20');
});

test('job dovuti: una sola volta per chiave, indipendenti tra loro', () => {
  const now = new Date('2026-12-28T10:00:00.000Z'); // lunedì 11:00 a Roma
  assert.deepEqual(dueCronJobs({ now, timezone: 'Europe/Rome', marks: {} }), [
    { job: 'nightly', key: '2026-12-28' },
    { job: 'weekly', key: '2026-12-27' },
    { job: 'diary', key: '2026-12-28-11' }
  ]);
  assert.deepEqual(dueCronJobs({ now, timezone: 'Europe/Rome', marks: { nightly: '2026-12-28', weekly: '2026-12-27', diary: '2026-12-28-11' } }), []);
  assert.deepEqual(dueCronJobs({ now, timezone: 'Europe/Rome', marks: { nightly: '2026-12-28', diary: '2026-12-28-11' } }), [
    { job: 'weekly', key: '2026-12-27' }
  ]);
  // Il giorno dopo la notturna torna dovuta, il recap no; il controllo diario ha la nuova ora.
  const nextDay = new Date('2026-12-29T09:00:00.000Z');
  assert.deepEqual(dueCronJobs({ now: nextDay, timezone: 'Europe/Rome', marks: { nightly: '2026-12-28', weekly: '2026-12-27', diary: '2026-12-28-11' } }), [
    { job: 'nightly', key: '2026-12-29' },
    { job: 'diary', key: '2026-12-29-10' }
  ]);
  // Il primo del mese: notturna e recap mensile insieme, una sola volta per chiave.
  const firstDay = new Date('2027-01-01T08:00:00.000Z'); // venerdì 09:00 a Roma
  assert.deepEqual(dueCronJobs({ now: firstDay, timezone: 'Europe/Rome', marks: {} }), [
    { job: 'nightly', key: '2027-01-01' },
    { job: 'monthly', key: '2026-12' },
    { job: 'diary', key: '2027-01-01-09' }
  ]);
  assert.deepEqual(dueCronJobs({ now: firstDay, timezone: 'Europe/Rome', marks: { nightly: '2027-01-01', monthly: '2026-12', diary: '2027-01-01-09' } }), []);
  // Stessa ora: il controllo diario non si ripete; l'ora dopo sì.
  const sameHour = new Date('2026-12-28T10:50:00.000Z');
  assert.deepEqual(dueCronJobs({ now: sameHour, timezone: 'Europe/Rome', marks: { nightly: '2026-12-28', weekly: '2026-12-27', diary: '2026-12-28-11' } }), []);
  const nextHour = new Date('2026-12-28T11:00:00.000Z');
  assert.deepEqual(dueCronJobs({ now: nextHour, timezone: 'Europe/Rome', marks: { nightly: '2026-12-28', weekly: '2026-12-27', diary: '2026-12-28-11' } }), [
    { job: 'diary', key: '2026-12-28-12' }
  ]);
});
