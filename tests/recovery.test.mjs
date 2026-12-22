import test from 'node:test';
import assert from 'node:assert/strict';
import {
  recoveryTrends, sourceKind, subjectiveTrend, upsertCheckin, validateCheckin
} from '../server/recovery.mjs';
import { buildContext } from '../server/llm.mjs';

const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};

test('il check-in richiede almeno una voce e valori interi 1..5', () => {
  assert.equal(validateCheckin({ fatigue: 2 }).ok, true);
  assert.equal(validateCheckin({ fatigue: 2, soreness: 4, stress: 1, mood: 5 }).value.mood, 5);
  assert.equal(validateCheckin({}).ok, false, 'nessuna voce non basta');
  const bad = validateCheckin({ fatigue: 9 });
  assert.equal(bad.ok, false);
  assert.match(bad.errors[0], /Fatica/);
  assert.equal(validateCheckin({ fatigue: 2.5 }).ok, false, 'solo interi');
  assert.equal(validateCheckin({ fatigue: 2, date: day(5) }).ok, false, 'nessun futuro');
});

test('il check-in viene salvato per data senza duplicati', () => {
  let list = [];
  list = upsertCheckin(list, { date: '2026-03-01', fatigue: 3, source: 'manuale' });
  list = upsertCheckin(list, { date: '2026-03-01', fatigue: 1, source: 'manuale' });
  assert.equal(list.length, 1);
  assert.equal(list[0].fatigue, 1, 'la seconda voce aggiorna la prima');
  list = upsertCheckin(list, { date: '2026-03-02', mood: 4, source: 'manuale' });
  assert.equal(list.length, 2);
  assert.equal(list[0].date, '2026-03-01', 'ordinato per data');
});

test('la fonte viene classificata: misurato, manuale, stima o demo', () => {
  assert.equal(sourceKind('intervals'), 'measured');
  assert.equal(sourceKind('garmin'), 'measured');
  assert.equal(sourceKind('manuale'), 'manual');
  assert.equal(sourceKind('stima'), 'estimate');
  assert.equal(sourceKind('demo'), 'demo');
  assert.equal(sourceKind(''), 'unknown');
});

test('le finestre 7/28/42 giorni usano solo i giorni con un valore e riportano la fonte', () => {
  const wellness = [
    { date: day(0), hrv: 60, source: 'intervals' },
    { date: day(-2), hrv: 64, source: 'garmin' },
    { date: day(-5), hrv: 52, source: 'stima' },
    { date: day(-40), hrv: 70, source: 'intervals' },
    { date: day(-1), sleepHours: 7.5, source: 'intervals' }
  ];
  const trends = recoveryTrends(wellness, { asOf: day(0) });
  const hrv = trends.metrics.hrv;
  assert.deepEqual(Object.keys(hrv.windows).map(Number), [7, 28, 42]);
  assert.equal(hrv.windows[7].n, 3);
  assert.equal(hrv.windows[7].avg, Math.round((60 + 64 + 52) / 3));
  assert.equal(hrv.windows[28].n, 3, 'il valore fuori dai 28 giorni resta fuori');
  assert.equal(hrv.windows[42].n, 4, 'la finestra più larga include il valore vecchio');
  const sources = hrv.windows[7].sources.map((s) => s.kind).sort();
  assert.deepEqual(sources, ['estimate', 'measured'], 'le fonti sono aggregate per tipo');
  const measured = hrv.windows[7].sources.find((s) => s.kind === 'measured');
  assert.equal(measured.n, 2);
  assert.match(measured.label, /misurato/, 'i misurati sono dichiarati come misurati');
  const estimate = hrv.windows[7].sources.find((s) => s.kind === 'estimate');
  assert.match(estimate.label, /stima/, 'le stime sono dichiarate come stime');
  assert.match(hrv.windows[7].sourceLabel, /misurato \(2\).*stima \(1\)/, 'le fonti miste restano distinte');
  assert.equal(trends.metrics.sleepHours.windows[7].n, 1, 'il sonno manca dove non c è');
  assert.equal(trends.metrics.sleepHours.windows[7].avg, 7.5);
  assert.match(trends.note, /stima/i);
});

test('le finestre senza valori restituiscono null', () => {
  const trends = recoveryTrends([], { asOf: day(0) });
  assert.equal(trends.metrics.hrv.windows[7].avg, null);
  assert.equal(trends.metrics.hrv.windows[7].sourceLabel, 'nessun dato');
});

test('la media soggettiva riassume il check-in della finestra', () => {
  const checkins = [
    { date: day(0), fatigue: 2, soreness: 3, source: 'manuale' },
    { date: day(-1), fatigue: 4, soreness: 3, source: 'manuale' }
  ];
  const trend = subjectiveTrend(checkins, day(0), 7);
  assert.equal(trend.n, 2);
  assert.equal(trend.fatigue, 3);
  assert.equal(trend.soreness, 3);
  assert.equal(trend.stress, null, 'nessun valore misurato, non inventato');
});


test('il contesto del coach esplicita scale soggettive e fonti misurate o stimate', () => {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = day(-1);
  const context = buildContext({
    checkins: [{ date: today, fatigue: 4, soreness: 2, stress: 3, mood: 5, source: 'manuale' }],
    intervals: {
      wellness: [
        { date: yesterday, sleepHours: 8, hrv: 60, restingHr: 50, source: 'intervals' },
        { date: today, sleepHours: 7, hrv: 55, restingHr: 54, source: 'stima', estimated: true }
      ],
      activities: [],
      events: []
    }
  }, 'Atleta');
  assert.match(context.recovery, /Check-in manuale .*Fatica molto \(4\/5\)/);
  assert.match(context.recovery, /fatica 1=fresco, 5=distrutto/);
  assert.match(context.recovery, /misurato \(1\) \[intervals\] \+ stima \(1\)/);
  assert.match(context.summary, /Sonno 7 h \(stima\)/);
  assert.match(context.summary, /HRV 55 ms \(stima\)/);
});
