import test from 'node:test';
import assert from 'node:assert/strict';
import { bestEfforts, bestDistanceEfforts, criticalPower, decoupling, vo2maxFromPace, vo2maxFromPower, racePredictions, activityAnalysis, analysisSummary, normalizeStreams } from '../server/analysis.mjs';

function ramp(seconds, step, fn) {
  const time = [];
  const watts = [];
  const hr = [];
  const distance = [];
  for (let i = 0; i <= seconds / step; i++) {
    time.push(i * step);
    watts.push(Math.round(fn(i * step)));
    hr.push(120 + Math.round(i * step / 60));
    distance.push(i * step * 6);
  }
  return { time, watts, hr, distance };
}

test('normalizeStreams accetta array e oggetto', () => {
  assert.deepEqual(normalizeStreams([{ type: 'watts', data: [1, 2] }]).watts, [1, 2]);
  assert.deepEqual(normalizeStreams({ time: [0, 1], watts: [200, 210] }).watts, [200, 210]);
  assert.deepEqual(normalizeStreams(null), {});
});

test('bestEfforts trova la media migliore e ignora le durate troppo lunghe', () => {
  const time = Array.from({ length: 301 }, (_, i) => i);
  const values = Array.from({ length: 301 }, (_, i) => (i >= 100 && i < 160 ? 400 : 200));
  const bests = bestEfforts(values, time, [30, 60, 600]);
  const b30 = bests.find((b) => b.seconds === 30);
  const b60 = bests.find((b) => b.seconds === 60);
  assert.equal(b30.value, 400);
  assert.equal(b60.value, 400);
  assert.equal(bests.some((b) => b.seconds === 600), false);
});

test('criticalPower ricava CP e W′ dai due best effort', () => {
  const cp = criticalPower([{ seconds: 180, value: 400 }, { seconds: 720, value: 310 }]);
  assert.ok(cp.cp > 250 && cp.cp < 320, `cp inatteso: ${cp.cp}`);
  assert.ok(cp.wPrime > 10000);
  assert.equal(criticalPower([{ seconds: 300, value: 200 }]), null);
});

test('decoupling misura la deriva tra le due metà', () => {
  const effort = Array.from({ length: 240 }, (_, i) => (i < 120 ? 250 : 230));
  const hr = Array.from({ length: 240 }, () => 150);
  const d = decoupling(effort, hr);
  assert.ok(d.pct > 7 && d.pct < 10, `deriva inattesa: ${d.pct}`);
  assert.equal(decoupling([1, 2], [1, 2]), null);
});

test('bestDistanceEfforts trova il miglior tempo sulle distanze', () => {
  const distance = Array.from({ length: 1201 }, (_, i) => i * 10);
  const time = Array.from({ length: 1201 }, (_, i) => i * 3);
  const bests = bestDistanceEfforts(distance, time, [1000, 5000]);
  assert.equal(bests[0].distance, 1000);
  assert.equal(bests[0].seconds, 300);
  assert.equal(bests[1].seconds, 1500);
});

test('VO2max e previsioni restano stime dichiarate', () => {
  const p = vo2maxFromPower(4);
  assert.ok(p.value > 40 && p.value < 60);
  assert.match(p.source, /stima/);
  const v = vo2maxFromPace(5000, 1200);
  assert.ok(v.value > 45 && v.value < 80, `vo2max ${v.value}`);
  assert.match(v.source, /stima/);
  const preds = racePredictions({ distance: 5000, seconds: 1200 }, [5000, 10000, 21097]);
  assert.equal(preds[0].seconds, 1200);
  assert.ok(preds[1].seconds > 1200);
  assert.match(preds[1].source, /Riegel/);
});

test('activityAnalysis combina stream e riepilogo', () => {
  const time = Array.from({ length: 1801 }, (_, i) => i);
  const watts = time.map((t) => 300 - t / 30);
  const hr = time.map((t) => 130 + t / 90);
  const distance = time.map((t) => t * 8);
  const activity = { id: 'int-1', name: 'Test', date: '2026-01-02', movingMin: 30, sportGroup: 'Bici', type: 'Ride', avgHr: 140 };
  const a = activityAnalysis(activity, { time, watts, hr, distance }, { weightKg: 75 });
  assert.equal(a.activityId, 'int-1');
  assert.ok(a.powerBests.length >= 4, `best efforts: ${a.powerBests.length}`);
  assert.ok(a.criticalPower, 'CP non calcolata');
  assert.ok(a.criticalPower.cp > 0);
  assert.equal(a.source, 'intervals stream');
  const summary = analysisSummary([a]);
  assert.equal(summary.sessions, 1);
  assert.ok(summary.powerCurve.length >= 4);
  assert.ok(summary.criticalPower.cp > 0);
});