import test from 'node:test';
import assert from 'node:assert/strict';
import { NAV_ITEMS, PROFILE_SECTIONS, tabKeyTarget } from '../web/src/nav.mjs';

test('barra in basso: cinque voci sempre visibili e Profilo contiene le sezioni', () => {
  assert.deepEqual(NAV_ITEMS.map((i) => i.id), ['today', 'training', 'nutrition', 'body', 'profile']);
  assert.deepEqual(NAV_ITEMS.map((i) => i.label), ['Oggi', 'Allenamento', 'Nutrizione', 'Corpo', 'Profilo']);
  assert.equal(new Set(NAV_ITEMS.map((i) => i.id)).size, NAV_ITEMS.length);
  assert.deepEqual(PROFILE_SECTIONS.map((i) => i.id), ['coach', 'connect', 'team', 'appearance']);
  assert.deepEqual(PROFILE_SECTIONS.map((i) => i.label), ['Coach', 'Integrazioni', 'Squadra', 'Aspetto']);
});

test('tastiera della barra: frecce, Home ed End', () => {
  assert.equal(tabKeyTarget('ArrowRight', 0, 5), 1);
  assert.equal(tabKeyTarget('ArrowRight', 4, 5), 0);
  assert.equal(tabKeyTarget('ArrowLeft', 0, 5), 4);
  assert.equal(tabKeyTarget('Home', 3, 5), 0);
  assert.equal(tabKeyTarget('End', 1, 5), 4);
  assert.equal(tabKeyTarget('Enter', 1, 5), -1);
  assert.equal(tabKeyTarget('ArrowRight', -1, 5), -1);
  assert.equal(tabKeyTarget('ArrowRight', 0, 0), -1);
});
