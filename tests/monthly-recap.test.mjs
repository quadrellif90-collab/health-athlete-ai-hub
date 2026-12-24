import test from 'node:test';
import assert from 'node:assert/strict';
import { monthLabel, monthlyRecapContent } from '../server/monthly-recap.mjs';

const state = {
  profile: { timezone: 'Europe/Rome' },
  intervals: {
    events: [
      { id: 'e1', date: '2026-12-02', name: 'Soglia', load: 100, movingMin: 60, sportGroup: 'Bici' }
    ],
    activities: [
      { id: 'a1', date: '2026-12-02', name: 'Soglia', load: 50, movingMin: 55, sportGroup: 'Bici' },
      { id: 'a2', date: '2026-12-15', name: 'Recupero', load: 30, movingMin: 40, sportGroup: 'Bici' }
    ],
    wellness: [
      { date: '2026-12-01', sleepHours: 7.2, hrv: 52, source: 'intervals' },
      { date: '2026-12-02', sleepHours: 7.6, hrv: 56, source: 'intervals' }
    ]
  },
  monthNotes: { '2026-12': { text: 'Mese solido, nessun dolore.', savedAt: '2026-12-31T18:00:00.000Z' } }
};

test('recap mensile: carico, sessioni, aderenza, sonno/HRV e note', () => {
  const recap = monthlyRecapContent({
    state,
    name: 'Filippo',
    month: '2026-12',
    today: '2027-01-01',
    weekNotes: { '2026-12-07': 'Settimana solida' },
    analysisNotes: { a1: 'Nota analisi' }
  });
  assert.equal(recap.subject, 'Health Athlete AI Hub — recap mensile · dicembre 2026');
  assert.match(recap.text, /^Ciao Filippo,/);
  assert.match(recap.text, /Carico: svolto 80, pianificato 100/);
  assert.match(recap.text, /Sessioni: 2 completate, 1 pianificate/);
  assert.match(recap.text, /Aderenza: 80%/);
  assert.match(recap.text, /Sonno medio: 7,4 h \(2 giorni registrati\)/);
  assert.match(recap.text, /HRV media: 54,0 ms \(2 giorni registrati\)/);
  assert.match(recap.text, /Note: «Mese solido, nessun dolore\.» · 2 note di settimana o analisi/);
  assert.equal(recap.push.kind, 'monthly-recap');
  assert.equal(recap.push.title, 'Recap mensile');
  assert.match(recap.push.text, /^Riepilogo dicembre 2026/);
  assert.match(recap.push.text, /carico 80/);
  assert.match(recap.push.text, /sessioni 2/);
  assert.match(recap.push.text, /aderenza 80%/);
  assert.match(recap.push.text, /sonno 7,4 h/);
  assert.match(recap.push.text, /HRV 54,0 ms/);
  assert.match(recap.push.text, /note nota del mese/);
  assert.ok(recap.push.text.length <= 180, 'il testo push resta nel limite del payload');
});

test('recap mensile: dati mancanti dichiarati non disponibili', () => {
  const recap = monthlyRecapContent({ state: { profile: {} }, name: '', month: '2026-11', today: '2026-12-01' });
  assert.match(recap.text, /Aderenza: non disponibile/);
  assert.match(recap.text, /Sonno medio: non disponibile/);
  assert.match(recap.text, /HRV media: non disponibile/);
  assert.match(recap.text, /Note: non disponibile/);
  assert.match(recap.push.text, /carico 0/);
  assert.match(recap.push.text, /aderenza non disponibile/);
  assert.match(recap.push.text, /sonno non disponibile/);
  assert.match(recap.push.text, /HRV non disponibile/);
  assert.match(recap.push.text, /note non disponibile/);
  assert.ok(recap.push.text.length <= 180);
  assert.equal(monthlyRecapContent({ state: {}, month: '2026-13' }), null);
  assert.equal(monthLabel('2026-13'), null);
  assert.equal(monthLabel('2026-01'), 'gennaio 2026');
});
