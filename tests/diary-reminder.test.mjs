import test from 'node:test';
import assert from 'node:assert/strict';
import { diaryReminderPeriod, hasDiaryMeals, diaryReminderCheck, diaryReminderContent, DIARY_REMINDER_START_HOUR } from '../server/diary-reminder.mjs';

test('promemoria diario: solo dalle 20:00 nel fuso dell’atleta', () => {
  assert.equal(DIARY_REMINDER_START_HOUR, 20);
  // Inverno a Roma (UTC+1): 19:59 locali non ancora, 20:00 sì.
  assert.equal(diaryReminderPeriod(new Date('2026-12-24T18:59:00.000Z'), 'Europe/Rome'), '');
  assert.equal(diaryReminderPeriod(new Date('2026-12-24T19:00:00.000Z'), 'Europe/Rome'), '2026-12-24');
  // Estate a Roma (UTC+2): 18:00 UTC = 20:00 locali.
  assert.equal(diaryReminderPeriod(new Date('2026-07-01T17:59:00.000Z'), 'Europe/Rome'), '');
  assert.equal(diaryReminderPeriod(new Date('2026-07-01T18:00:00.000Z'), 'Europe/Rome'), '2026-07-01');
  // New York (UTC-5): le 20:00 del 24 sono le 01:00 UTC del 25.
  assert.equal(diaryReminderPeriod(new Date('2026-12-25T00:59:00.000Z'), 'America/New_York'), '');
  assert.equal(diaryReminderPeriod(new Date('2026-12-25T01:00:00.000Z'), 'America/New_York'), '2026-12-24');
  // Fuso assente o non valido: cade sul default dichiarato Europe/Rome.
  assert.equal(diaryReminderPeriod(new Date('2026-12-24T19:00:00.000Z'), null), '2026-12-24');
  assert.equal(diaryReminderPeriod(new Date('2026-12-24T19:00:00.000Z'), 'Non/Valido'), '2026-12-24');
});

test('diario vuoto: basta un pasto valido del giorno per non avere il promemoria', () => {
  assert.equal(hasDiaryMeals({}, '2026-12-24'), false);
  assert.equal(hasDiaryMeals({ nutrition: {} }, '2026-12-24'), false);
  assert.equal(hasDiaryMeals({ nutrition: { '2026-12-24': { meals: [] } } }, '2026-12-24'), false);
  assert.equal(hasDiaryMeals({ nutrition: { '2026-12-24': { meals: 'x' } } }, '2026-12-24'), false);
  assert.equal(hasDiaryMeals({ nutrition: { '2026-12-24': { meals: [null, 'x'] } } }, '2026-12-24'), false);
  assert.equal(hasDiaryMeals({ nutrition: { '2026-12-24': { meals: [{ name: 'Pasta 80 g', kcal: 280 }] } } }, '2026-12-24'), true);
  // Un pasto di ieri non riempie il diario di oggi.
  assert.equal(hasDiaryMeals({ nutrition: { '2026-12-23': { meals: [{ name: 'Ieri' }] } } }, '2026-12-24'), false);
});

test('controllo per utente: dovuto solo la sera e con diario vuoto', () => {
  const evening = new Date('2026-12-24T19:30:00.000Z'); // 20:30 a Roma
  const empty = diaryReminderCheck({ profile: { timezone: 'Europe/Rome' }, nutrition: {} }, evening);
  assert.equal(empty.due, true);
  assert.equal(empty.period, '2026-12-24');
  assert.equal(empty.reason, null);

  const filled = diaryReminderCheck({ profile: { timezone: 'Europe/Rome' }, nutrition: { '2026-12-24': { meals: [{ name: 'Cena' }] } } }, evening);
  assert.equal(filled.due, false);
  assert.equal(filled.reason, 'diario-compilato');
  assert.equal(filled.period, '2026-12-24');

  const early = diaryReminderCheck({ profile: { timezone: 'Europe/Rome' }, nutrition: {} }, new Date('2026-12-24T18:30:00.000Z'));
  assert.equal(early.due, false);
  assert.equal(early.reason, 'fuori-finestra');
  assert.equal(early.period, '');

  const otherDay = diaryReminderCheck({ profile: { timezone: 'Europe/Rome' }, nutrition: { '2026-12-23': { meals: [{ name: 'Ieri' }] } } }, evening);
  assert.equal(otherDay.due, true);
});

test('contenuto del promemoria: email italiana e push con tipo dedicato', () => {
  const content = diaryReminderContent({ displayName: '  Filippo  ' }, '2026-12-24');
  assert.equal(content.period, '2026-12-24');
  assert.match(content.subject, /promemoria diario · 2026-12-24/);
  assert.match(content.text, /^Ciao Filippo,/);
  assert.match(content.text, /non hai ancora registrato nessun pasto/);
  assert.match(content.text, /Nutrizione → Diario/);
  assert.match(content.text, /«Promemoria diario»/);
  assert.equal(content.push.kind, 'diary-reminder');
  assert.equal(content.push.title, 'Promemoria diario');
  assert.equal(content.push.url, '/');
  assert.ok(content.push.text.length <= 180);
  assert.match(diaryReminderContent({}, '2026-12-24').text, /^Ciao Atleta,/);
  assert.equal(diaryReminderContent({ displayName: 'Filippo' }, ''), null);
  assert.equal(diaryReminderContent({ displayName: 'Filippo' }, '24-12-2026'), null);
});
