import test from 'node:test';
import assert from 'node:assert/strict';
import { validTimezone, resolveTimezone, dayInTimezone, isoDayInTimezone, hourInTimezone, DEFAULT_TIMEZONE } from '../server/timezone.mjs';

test('solo nomi IANA validi, fallback dichiarato Europe/Rome', () => {
  assert.equal(validTimezone('Europe/Rome'), 'Europe/Rome');
  assert.equal(validTimezone('America/New_York'), 'America/New_York');
  assert.equal(validTimezone('Fuso/Inventato'), null);
  assert.equal(validTimezone(''), null);
  assert.equal(resolveTimezone({ timezone: 'Asia/Tokyo' }), 'Asia/Tokyo');
  assert.equal(resolveTimezone({}), DEFAULT_TIMEZONE);
  assert.equal(resolveTimezone(null), DEFAULT_TIMEZONE);
});

test('giorno civile nel fuso atleta, non UTC', () => {
  // 23:30 UTC del 10 gennaio = 00:30 dell'11 a Roma, 18:30 del 10 a New York.
  const instant = new Date('2026-01-10T23:30:00.000Z');
  assert.equal(dayInTimezone(instant, 'Europe/Rome'), '2026-01-11');
  assert.equal(dayInTimezone(instant, 'America/New_York'), '2026-01-10');
  assert.equal(dayInTimezone(instant, 'Fuso/Inventato'), '2026-01-11', 'fallback Roma');
  assert.equal(isoDayInTimezone(-1, 'Europe/Rome', instant), '2026-01-10');
  assert.equal(isoDayInTimezone(6, 'America/New_York', instant), '2026-01-16');
});

test('ora locale per finestre cron con DST', () => {
  // Estate: Roma UTC+2.
  assert.equal(hourInTimezone(new Date('2026-07-01T02:30:00.000Z'), 'Europe/Rome'), 4);
  // Inverno: Roma UTC+1.
  assert.equal(hourInTimezone(new Date('2026-01-01T02:30:00.000Z'), 'Europe/Rome'), 3);
});
