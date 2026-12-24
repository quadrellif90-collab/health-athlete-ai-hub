import test from 'node:test';
import assert from 'node:assert/strict';
import { monthWeightTrend, monthWeightDayLabel } from '../web/src/month-weight-trend.mjs';

test('trend peso: solo punti del mese, ordinati, scala 20–100% e misura prioritaria', () => {
  const trend = monthWeightTrend({
    averageKg: 74.5,
    days: 3,
    points: [
      { date: '2026-12-10', kg: 74.9, source: 'misura' },
      { date: '2026-12-02', kg: 74.2, source: 'wellness' },
      { date: '2026-12-02', kg: 74.4, source: 'misura' },
      { date: '2026-12-02', kg: 74.1, source: 'wellness' },
      { date: '2026-12-20', kg: 74.5, source: 'misura' },
      { date: '2026-11-30', kg: 80, source: 'misura' },
      { date: '2026-12-05', kg: null, source: 'misura' }
    ]
  }, '2026-12');
  assert.equal(trend.available, true);
  assert.equal(trend.daysInMonth, 31);
  assert.equal(trend.averageKg, 74.5);
  assert.equal(trend.days, 3);
  assert.equal(trend.minKg, 74.4);
  assert.equal(trend.maxKg, 74.9);
  assert.deepEqual(trend.points.map((point) => [point.date, point.day, point.kg, point.source, point.heightPercent]), [
    ['2026-12-02', 2, 74.4, 'misura', 20],
    ['2026-12-10', 10, 74.9, 'misura', 100],
    ['2026-12-20', 20, 74.5, 'misura', Math.round(20 + ((74.5 - 74.4) / 0.5) * 80)]
  ]);
});

test('trend peso: un solo punto o valori uguali, media e giorni di riserva', () => {
  const trend = monthWeightTrend({
    points: [{ date: '2026-02-14', kg: 70.04, source: 'wellness' }]
  }, '2026-02');
  assert.equal(trend.available, true);
  assert.equal(trend.daysInMonth, 28);
  assert.equal(trend.averageKg, 70);
  assert.equal(trend.days, 1);
  assert.equal(trend.minKg, 70);
  assert.equal(trend.maxKg, 70);
  assert.deepEqual(trend.points, [{ date: '2026-02-14', kg: 70, source: 'wellness', day: 14, heightPercent: 60 }]);
});

test('trend peso: mese vuoto o non valido resta non disponibile', () => {
  assert.deepEqual(monthWeightTrend({}, '2026-12'), {
    available: false,
    points: [],
    averageKg: null,
    days: 0,
    minKg: null,
    maxKg: null,
    daysInMonth: 31
  });
  assert.equal(monthWeightTrend({ points: [] }, 'mese'), null);
  assert.equal(monthWeightTrend({ points: [{ date: '2026-11-01', kg: 70, source: 'misura' }] }, '2026-12').available, false);
  assert.equal(monthWeightDayLabel('2026-12-01'), '1 dic');
  assert.equal(monthWeightDayLabel('non-data'), '');
});