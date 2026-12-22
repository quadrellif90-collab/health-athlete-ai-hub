import test from 'node:test';
import assert from 'node:assert/strict';
import { fmt, clock, archivePeriodLabel, categoryLabel, sportTypeLabel, workoutTargetText, comparisonMeasure, comparisonPace, comparisonOptional, csvCell, comparisonCsv } from '../web/src/views-format.mjs';

test('fmt/clock: valori assenti e durate', () => {
  assert.equal(fmt(null), '—');
  assert.equal(fmt(''), '—');
  assert.equal(fmt(234.56, 1), '234,6');
  assert.equal(clock(65), '1:05');
  assert.equal(clock(3661), '1:01:01');
  assert.equal(clock(null), '0:00');
});

test('etichette e periodo archivio', () => {
  assert.equal(categoryLabel('race_a'), 'Gara A');
  assert.equal(categoryLabel(''), 'Allenamento');
  assert.equal(sportTypeLabel('Ride'), 'Bici');
  assert.equal(sportTypeLabel('Yoga'), 'Yoga');
  assert.match(archivePeriodLabel('2026-12-01', '2026-12-07'), /2026/);
});

test('target workout e misure di confronto', () => {
  assert.equal(workoutTargetText(null), 'Nessun target');
  assert.equal(workoutTargetText({ kind: 'power', from: 90, to: 95 }), '90–95% FTP');
  assert.equal(workoutTargetText({ kind: 'pace', from: 300 }), '5:00/km');
  assert.equal(comparisonMeasure('Potenza', null, 'W', 5), 'Potenza: —');
  assert.match(comparisonMeasure('Potenza', 200, 'W', 5), /\+5 W vs target/);
  assert.equal(comparisonPace(300, null), 'Passo: 5:00/km');
  assert.equal(comparisonOptional('HRV', null, 'ms'), 'HRV: non disponibile');
});

test('CSV confronto: escaping e riepilogo senza intervalli', () => {
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  const csv = comparisonCsv({ date: '2026-12-22', name: 'Test', stepComparison: { workSummary: { workTimeSec: 600 } } }, { includeIntervals: false });
  assert.match(csv, /tempo_lavoro_sec,600/);
  assert.match(csv, /riepilogo seduta|tempo_lavoro_sec/);
});
