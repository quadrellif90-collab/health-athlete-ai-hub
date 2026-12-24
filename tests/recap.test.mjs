import test from 'node:test';
import assert from 'node:assert/strict';
import { filteredState, weekRecapText, trainingAlertEmail, trainingAlertTestEmail } from '../server/recap.mjs';

test('filteredState espone solo gli scope consentiti', () => {
  const state = {
    profile: { sex: 'F', birthYear: 1990, heightCm: 165, weightKg: 60, ftp: 200 },
    intervals: { fetchedAt: 'x', wellness: [{ date: '2026-01-09' }], activities: [{ id: 1 }], events: [] },
    body: { measurements: [] }, rules: 'regole', nutrition: { a: 1 }, diet: { goal: 'cut' }
  };
  const only = filteredState(state, ['wellness']);
  assert.equal(only.profile.ftp, undefined, 'FTP fuori scope wellness');
  assert.equal(only.rules, undefined);
  assert.equal(only.nutrition, undefined);
  const full = filteredState(state, ['wellness', 'activities', 'notes', 'nutrition']);
  assert.equal(full.rules, 'regole');
  assert.equal(full.intervals.activities.length, 1);
});

test('recap settimanale senza valori inventati', () => {
  const text = weekRecapText({ profile: { timezone: 'Europe/Rome' }, intervals: { wellness: [], activities: [] } }, 'Filippo', new Date('2026-01-11T12:00:00.000Z'));
  assert.match(text, /Ciao Filippo/);
  assert.match(text, /Attività: 0/);
  assert.doesNotMatch(text, /Sonno medio|Fitness/);
});

test('email avvisi seduta dura e readiness', () => {
  const hard = trainingAlertEmail({ displayName: 'Filippo' }, { type: 'hard-workout', date: '2026-01-12', workouts: [{ startTime: '18:00', name: 'Soglia', load: 88.4 }] });
  assert.match(hard.subject, /2026-01-12/);
  assert.match(hard.text, /Soglia · carico 88/);
  const low = trainingAlertEmail({}, { type: 'low-readiness', date: '2026-01-11', readiness: { score: 40, source: 'intervals', date: '2026-01-11' } });
  assert.match(low.text, /40\/100 \(Intervals/);
});

test('email di prova degli avvisi: breve, italiana e senza modifiche ai consensi', () => {
  const mail = trainingAlertTestEmail({ displayName: '  Filippo  ' });
  assert.equal(mail.subject, 'Health Athlete AI Hub — email di prova degli avvisi');
  assert.match(mail.text, /^Ciao Filippo,/);
  assert.match(mail.text, /email di prova degli avvisi/);
  assert.match(mail.text, /non modifica i consensi né lo stato degli ultimi recap/);
  assert.match(trainingAlertTestEmail({}).text, /^Ciao Atleta,/);
  assert.ok(trainingAlertTestEmail({ displayName: 'x'.repeat(200) }).text.split('\n')[0].length < 100);
});
