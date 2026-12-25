import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_HASH, isValidMonth, normalizeRoute, parseHash, routeToHash } from '../web/src/hash-route.mjs';

const TODAY = { tab: 'today', profileSection: 'hub', trainingSection: '', month: '' };

test('hash vuoto o sconosciuto apre Oggi', () => {
  for (const value of ['', '#', '#/', '#/sconosciuto', '#/oggi/extra', null, undefined]) {
    assert.deepEqual(parseHash(value), TODAY);
  }
  assert.equal(DEFAULT_HASH, '#/oggi');
});

test('schede principali e sezioni del profilo', () => {
  assert.equal(parseHash('#/oggi').tab, 'today');
  assert.equal(parseHash('#/allenamento').tab, 'training');
  assert.equal(parseHash('#/nutrizione').tab, 'nutrition');
  assert.equal(parseHash('#/corpo').tab, 'body');
  assert.equal(parseHash('#/profilo').tab, 'profile');
  assert.equal(parseHash('#/profilo').profileSection, 'hub');
  assert.equal(parseHash('#/profilo/coach').profileSection, 'coach');
  assert.equal(parseHash('#/profilo/integrazioni').profileSection, 'connect');
  assert.equal(parseHash('#/profilo/squadra').profileSection, 'team');
  assert.equal(parseHash('#/profilo/aspetto').profileSection, 'appearance');
  const unknown = parseHash('#/profilo/sconosciuta');
  assert.equal(unknown.tab, 'profile');
  assert.equal(unknown.profileSection, 'hub');
  assert.equal(routeToHash({ tab: 'profile', profileSection: 'connect' }), '#/profilo/integrazioni');
  assert.equal(routeToHash({ tab: 'profile', profileSection: 'appearance' }), '#/profilo/aspetto');
  assert.equal(routeToHash({ tab: 'profile', profileSection: 'boh' }), '#/profilo');
});

test('revisione e mese nell’allenamento', () => {
  assert.deepEqual(parseHash('#/allenamento/revisione'), { tab: 'training', profileSection: 'hub', trainingSection: 'revisione', month: '' });
  assert.deepEqual(parseHash('#/allenamento/mese/2026-12'), { tab: 'training', profileSection: 'hub', trainingSection: 'mese', month: '2026-12' });
  assert.deepEqual(parseHash('#/allenamento/mese'), { tab: 'training', profileSection: 'hub', trainingSection: 'mese', month: '' });
  assert.equal(parseHash('#/allenamento/mese/2026-13').month, '');
  assert.equal(parseHash('#/allenamento/mese/1999-12').month, '');
  assert.equal(parseHash('#/allenamento/altro').trainingSection, '');
  assert.equal(routeToHash({ tab: 'training', trainingSection: 'revisione' }), '#/allenamento/revisione');
  assert.equal(routeToHash({ tab: 'training', trainingSection: 'mese', month: '2026-12' }), '#/allenamento/mese/2026-12');
  assert.equal(routeToHash({ tab: 'training', trainingSection: 'mese' }), '#/allenamento/mese');
  assert.equal(routeToHash({ tab: 'training' }), '#/allenamento');
});

test('mesi validi tra 2000-01 e 2200-12', () => {
  assert.equal(isValidMonth('2000-01'), true);
  assert.equal(isValidMonth('2200-12'), true);
  assert.equal(isValidMonth('2026-12'), true);
  assert.equal(isValidMonth('1999-12'), false);
  assert.equal(isValidMonth('2201-01'), false);
  assert.equal(isValidMonth('2026-00'), false);
  assert.equal(isValidMonth('2026-1'), false);
  assert.equal(isValidMonth(''), false);
  assert.equal(isValidMonth(null), false);
});

test('mese mancante o non valido prende il mese di ripiego', () => {
  assert.equal(routeToHash(normalizeRoute(parseHash('#/allenamento/mese'), '2026-12')), '#/allenamento/mese/2026-12');
  assert.equal(routeToHash(normalizeRoute(parseHash('#/allenamento/mese/2026-99'), '2026-12')), '#/allenamento/mese/2026-12');
  assert.equal(normalizeRoute(parseHash('#/allenamento/revisione'), '2026-12').month, '');
  assert.deepEqual(normalizeRoute({ tab: 'nutrition' }, '2026-12'), { tab: 'nutrition', profileSection: 'hub', trainingSection: '', month: '' });
  assert.deepEqual(normalizeRoute(null, '2026-12'), TODAY);
});

test('maiuscole, barre finali, indirizzo completo e roundtrip', () => {
  assert.equal(parseHash('#/Allenamento/Mese/2026-12/').month, '2026-12');
  assert.equal(parseHash('#/profilo/Integrazioni').profileSection, 'connect');
  assert.equal(parseHash('https://example.test/app#/allenamento/mese/2026-12').month, '2026-12');
  for (const hash of ['#/oggi', '#/allenamento', '#/allenamento/revisione', '#/allenamento/mese/2026-12', '#/profilo', '#/profilo/coach', '#/profilo/integrazioni', '#/profilo/squadra', '#/profilo/aspetto']) {
    assert.equal(routeToHash(parseHash(hash)), hash);
  }
  assert.equal(routeToHash({}), '#/oggi');
  assert.equal(routeToHash(null), '#/oggi');
  assert.equal(parseHash('#/allenamento/%E0%A4%A').tab, 'today');
});
