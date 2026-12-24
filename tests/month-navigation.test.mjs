import test from 'node:test';
import assert from 'node:assert/strict';
import { monthTitle, shiftMonth } from '../web/src/month-navigation.mjs';

test('cambio mese tra anni e validazione', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-03', -1), '2026-02');
  assert.equal(shiftMonth('2026-12', 0), '2026-12');
  assert.equal(shiftMonth('2026-13', 1), null);
  assert.equal(shiftMonth('2026-1', 1), null);
  assert.equal(shiftMonth('', -1), null);
  assert.equal(shiftMonth('2026-12', 3000), null);
});

test('titolo del mese in italiano con iniziale maiuscola', () => {
  assert.equal(monthTitle('2026-12'), 'Dicembre 2026');
  assert.equal(monthTitle('2026-01'), 'Gennaio 2026');
  assert.equal(monthTitle('bad'), '');
});
