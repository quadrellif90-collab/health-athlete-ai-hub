import test from 'node:test';
import assert from 'node:assert/strict';
import { bestEfforts, bestDistanceEfforts, criticalPower, decoupling, vo2maxFromPace, vo2maxFromPower, racePredictions, activityAnalysis, analysisSummary, normalizeStreams, compareWorkoutSteps, compareActivityInstances, earlierWorkoutInstance, completedIntervalBests, workoutIntervalPerformanceTrend, workoutCompletionConsistency, recentMedianComparison, measuredWorkoutTemplate, beatsPersonalRecord, withPersonalRecordFlags, fatigueNote, monthlyLoadBars, weeklyLoadBars, weeklyWorkPowerTrend, bestEffortTables, bestEffortRangeComparison, seasonMedianWorkPower, lowPowerSessionCount, zoneDistribution } from '../server/analysis.mjs';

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


test('confronta gli intervalli del workout con stream, stato e differenze misurate', () => {
  const time = Array.from({ length: 150 }, (_, i) => i);
  const streams = {
    time,
    watts: time.map(() => 190),
    heartrate: time.map(() => 150),
    velocity_smooth: time.map(() => 5)
  };
  const steps = [
    { kind: 'work', label: 'Potenza', durationMin: 1, target: { kind: 'power', from: 90, to: 100 } },
    { kind: 'work', label: 'Passo', durationMin: 1, target: { kind: 'pace', from: 190, to: 210 } },
    { kind: 'work', label: 'Frequenza', durationMin: 1, target: { kind: 'hr', from: 85, to: 95 } },
    { kind: 'work', label: 'Non svolto', durationMin: 1, target: { kind: 'power', from: 90, to: 100 } }
  ];
  const result = compareWorkoutSteps(steps, streams, { ftp: 200, lthr: 170 }, { type: 'Ride' });

  assert.deepEqual(result.intervals.map((step) => step.status), ['completed', 'completed', 'partial', 'missed']);
  assert.equal(result.intervals[0].actual.avgPower, 190);
  assert.equal(result.intervals[0].differences.powerW, 0);
  assert.equal(result.intervals[1].actual.avgPaceSecPerKm, 200);
  assert.equal(result.intervals[1].differences.paceSecPerKm, 0);
  assert.equal(result.intervals[2].actual.avgHr, 150);
  assert.equal(result.intervals[2].differences.hrBpm, -3);
  assert.equal(result.source.actual, 'stream Intervals');
  assert.equal(result.decoupling.pct, 0);
});

test('espande ripetizioni lavoro-recupero in blocchi alternati e non stima target senza soglia', () => {
  const time = Array.from({ length: 300 }, (_, i) => i);
  const steps = [
    { kind: 'work', label: 'Soglia', durationMin: 1, repeat: 3, target: { kind: 'power', from: 90, to: 100 } },
    { kind: 'recovery', label: 'Recupero', durationMin: 1, repeat: 2, target: { kind: 'power', from: 50, to: 60 } }
  ];
  const result = compareWorkoutSteps(steps, {
    time,
    watts: time.map(() => 180),
    hr: time.map(() => 145)
  }, {}, { type: 'Ride' });

  assert.deepEqual(result.intervals.map((step) => step.kind), ['work', 'recovery', 'work', 'recovery', 'work']);
  assert.deepEqual(result.intervals.map((step) => step.status), ['completed', 'completed', 'completed', 'completed', 'completed']);
  assert.equal(result.intervals[0].differences.powerW, null);
  assert.equal(result.decoupling.pct, 0);
});

test('raggruppa le ripetizioni di lavoro e misura la variazione rispetto alla prima', () => {
  const time = Array.from({ length: 301 }, (_, i) => i);
  const power = time.map((t) => {
    if (t < 60) return 200;
    if (t < 120) return 100;
    if (t < 180) return 210;
    if (t < 240) return 100;
    return 225;
  });
  const hr = time.map((t) => 150 + Math.floor(t / 120) * 5);
  const steps = [
    { kind: 'work', label: 'Soglia', durationMin: 1, repeat: 3, target: { kind: 'power', from: 90, to: 100 } },
    { kind: 'recovery', label: 'Recupero', durationMin: 1, repeat: 2, target: { kind: 'power', from: 40, to: 50 } }
  ];
  const result = compareWorkoutSteps(steps, { time, watts: power, heartrate: hr }, { ftp: 220 }, { type: 'Ride' });

  assert.equal(result.repetitions.length, 1, 'un solo gruppo di ripetizioni');
  const group = result.repetitions[0];
  assert.equal(group.label, 'Soglia');
  assert.equal(group.repetitionsCount, 3);
  assert.deepEqual(group.rows.map((row) => row.repetition), [1, 2, 3]);
  assert.deepEqual(group.metrics, ['power', 'hr']);
  assert.equal(group.rows[0].changeFromFirst, null);
  assert.equal(group.rows[1].changeFromFirst.powerW, 10);
  assert.equal(group.rows[2].changeFromFirst.powerW, 25);
  assert.equal(group.rows[1].changeFromFirst.paceSecPerKm, null, 'nessun passo negli stream');
  assert.ok(group.rows[1].changeFromFirst.hrBpm > 0);
  assert.equal(group.target.kind, 'power');
  assert.equal(group.target.unit, '% FTP');
});

test('senza metriche misurate o senza ripetizioni il gruppo non compare', () => {
  const time = Array.from({ length: 181 }, (_, i) => i);
  const steps = [
    { kind: 'work', label: 'Soglia', durationMin: 1, repeat: 3, target: { kind: 'power', from: 90, to: 100 } },
    { kind: 'recovery', label: 'Recupero', durationMin: 1, repeat: 2, target: { kind: 'power', from: 40, to: 50 } }
  ];
  const noChannels = compareWorkoutSteps(steps, { time }, { ftp: 220 }, { type: 'Ride' });
  assert.deepEqual(noChannels.repetitions, []);

  const single = compareWorkoutSteps(
    [{ kind: 'work', label: 'Solo', durationMin: 1, target: { kind: 'power', from: 90, to: 100 } }],
    { time, watts: time.map(() => 200) },
    { ftp: 220 },
    { type: 'Ride' }
  );
  assert.deepEqual(single.repetitions, [], 'una sola ripetizione non è un confronto');
});

test('cadenza e velocità compaiono solo con gli stream che le contengono, con unità per sport', () => {
  const time = Array.from({ length: 121 }, (_, i) => i);
  const ride = compareWorkoutSteps(
    [{ kind: 'work', durationMin: 2, target: { kind: 'power', from: 90, to: 100 } }],
    { time, watts: time.map(() => 200), cadence: time.map(() => 88), velocity_smooth: time.map(() => 8) },
    { ftp: 220 },
    { sportGroup: 'Bici', type: 'Ride' }
  );
  assert.equal(ride.intervals[0].actual.avgCadence, 88);
  assert.equal(ride.intervals[0].actual.avgSpeedKmh, 28.8);
  assert.deepEqual(ride.units, { cadence: 'rpm', speed: 'km/h' });

  const run = compareWorkoutSteps(
    [{ kind: 'work', durationMin: 2, target: { kind: 'pace', from: 240, to: 260 } }],
    { time, velocity_smooth: time.map(() => 4) },
    {},
    { sportGroup: 'Corsa', type: 'Run' }
  );
  assert.equal(run.units.cadence, 'passi/min');
  assert.equal(run.intervals[0].actual.avgCadence, null, 'nessuna cadenza negli stream');
  assert.equal(run.intervals[0].actual.avgSpeedKmh, 14.4);

  const distanceOnly = compareWorkoutSteps(
    [{ kind: 'work', durationMin: 2, target: { kind: 'power', from: 90, to: 100 } }],
    { time, distance: time.map((t) => t * 6.5) },
    {},
    { type: 'Ride' }
  );
  assert.equal(distanceOnly.intervals[0].actual.avgCadence, null);
  assert.equal(distanceOnly.intervals[0].actual.avgSpeedKmh, 23.4);

  const bare = compareWorkoutSteps(
    [{ kind: 'work', durationMin: 2, target: { kind: 'power', from: 90, to: 100 } }],
    { time },
    {},
    { type: 'Ride' }
  );
  assert.equal(bare.intervals[0].actual.avgSpeedKmh, null);
});

test('confronta due esecuzioni dello stesso workout solo dove entrambe hanno il dato', () => {
  const time = Array.from({ length: 121 }, (_, i) => i);
  const steps = [
    { kind: 'work', label: 'Soglia', durationMin: 1, target: { kind: 'power', from: 90, to: 100 } },
    { kind: 'work', label: 'Sprint', durationMin: 1, target: { kind: 'power', from: 120, to: 130 } }
  ];
  const earlier = compareWorkoutSteps(steps, {
    time,
    watts: time.map((t) => (t < 60 ? 200 : 300)),
    velocity_smooth: time.map(() => 5),
    heartrate: time.map(() => 150)
  }, { ftp: 220 }, { type: 'Ride' });
  const current = compareWorkoutSteps(steps, {
    time,
    watts: time.map((t) => (t < 60 ? 215 : 290)),
    velocity_smooth: time.map(() => 5.5)
  }, { ftp: 220 }, { type: 'Ride' });

  const result = compareActivityInstances(current, earlier);
  assert.deepEqual(result.metrics, ['power', 'pace'], 'la FC manca nella seduta corrente');
  assert.equal(result.aligned, true);
  assert.equal(result.intervals[0].changes.powerW, 15);
  assert.equal(result.intervals[1].changes.powerW, -10);
  assert.equal(result.intervals[0].changes.paceSecPerKm, -18);
  assert.equal(result.intervals[0].changes.hrBpm, null);
  assert.equal(result.decoupling, null, 'senza FC non c’è deriva confrontabile');
  assert.equal(result.source.current, 'stream Intervals');

  const withHr = compareActivityInstances(
    compareWorkoutSteps(steps, { time, watts: time.map(() => 210), heartrate: time.map(() => 155) }, {}, { type: 'Ride' }),
    compareWorkoutSteps(steps, { time, watts: time.map(() => 200), heartrate: time.map(() => 150) }, {}, { type: 'Ride' })
  );
  assert.deepEqual(withHr.metrics, ['power', 'hr']);
  assert.equal(withHr.intervals[0].changes.hrBpm, 5);
  assert.equal(withHr.decoupling.changePct, 0);

  assert.equal(compareActivityInstances(null, earlier), null);
});

test('trova l’istanza precedente dello stesso workout tra le analisi salvate', () => {
  const analyses = [
    { activityId: 'a1', date: '2026-03-01', stepComparison: { workoutName: 'Soglia 3x8', intervals: [{ index: 1 }] } },
    { activityId: 'a2', date: '2026-03-08', stepComparison: { workoutName: 'Soglia 3x8', intervals: [{ index: 1 }] } },
    { activityId: 'a3', date: '2026-03-05', stepComparison: { workoutName: 'Altro', intervals: [{ index: 1 }] } },
    { activityId: 'a4', date: '2026-02-20', stepComparison: { workoutName: 'Soglia 3x8', intervals: [] } }
  ];
  const current = { activityId: 'a9', date: '2026-03-15', stepComparison: { workoutName: 'Soglia 3x8' } };
  const found = earlierWorkoutInstance(analyses, current);
  assert.equal(found.activityId, 'a2', 'la più recente con intervalli confrontabili');
  assert.equal(earlierWorkoutInstance(analyses, { activityId: 'a9', date: '2026-01-01', stepComparison: { workoutName: 'Soglia 3x8' } }), null);
  assert.equal(earlierWorkoutInstance(analyses, { activityId: 'a9', date: '2026-03-20', stepComparison: {} }), null);
});

test('confronta i best misurati solo sui lavori completati dello stesso workout', () => {
  const current = {
    activityId: 'current', name: 'Seduta corrente', date: '2026-03-15',
    stepComparison: { workoutName: 'Soglia 3x8', intervals: [
      { index: 1, kind: 'warmup', status: 'completed', actual: { avgPower: 100, avgPaceSecPerKm: 400 } },
      { index: 2, kind: 'work', label: 'Soglia 1/2', status: 'completed', actual: { avgPower: 210, avgPaceSecPerKm: 300 } },
      { index: 3, kind: 'work', label: 'Soglia 2/2', status: 'partial', actual: { avgPower: 260, avgPaceSecPerKm: 240 } },
      { index: 4, kind: 'work', label: 'Sprint', status: 'completed', actual: { avgPower: null, avgPaceSecPerKm: 250 } },
      { index: 5, kind: 'recovery', status: 'completed', actual: { avgPower: 80, avgPaceSecPerKm: 500 } }
    ] }
  };
  const analyses = [current,
    { activityId: 'older', name: 'Sessione vecchia', date: '2026-03-01', stepComparison: { workoutName: 'Soglia 3x8', intervals: [
      { index: 2, kind: 'work', status: 'completed', actual: { avgPower: 200, avgPaceSecPerKm: 280 } },
      { index: 3, kind: 'work', status: 'completed', actual: { avgPower: 300, avgPaceSecPerKm: 200 } },
      { index: 4, kind: 'work', status: 'completed', actual: { avgPower: 190, avgPaceSecPerKm: 230 } }
    ] } },
    { activityId: 'recent', name: 'Sessione recente', date: '2026-03-10', stepComparison: { workoutName: 'soglia 3x8', intervals: [
      { index: 2, kind: 'work', status: 'completed', actual: { avgPower: 220, avgPaceSecPerKm: 290 } },
      { index: 3, kind: 'work', status: 'completed', actual: { avgPower: 400, avgPaceSecPerKm: 180 } },
      { index: 4, kind: 'work', status: 'missed', actual: { avgPower: 999, avgPaceSecPerKm: 100 } }
    ] } },
    { activityId: 'other', name: 'Altro workout', date: '2026-03-12', stepComparison: { workoutName: 'VO2', intervals: [
      { index: 2, kind: 'work', status: 'completed', actual: { avgPower: 900, avgPaceSecPerKm: 100 } }
    ] } }
  ];

  const result = completedIntervalBests(analyses, current);
  assert.deepEqual(result.intervals.map((row) => row.index), [2, 4], 'esclude recuperi, riscaldamento e lavori incompleti');
  assert.deepEqual(result.intervals[0].power, {
    current: 210, best: 220, delta: -10,
    bestSource: { activityId: 'recent', date: '2026-03-10', name: 'Sessione recente', source: 'stream Intervals' }
  });
  assert.equal(result.intervals[0].pace.best, 280, 'sceglie il passo più veloce tra gli intervalli completi');
  assert.equal(result.intervals[0].pace.bestSource.activityId, 'older');
  assert.equal(result.intervals[0].pace.delta, 20);
  assert.equal(result.intervals[1].power, null, 'non inventa la potenza corrente assente');
  assert.equal(result.intervals[1].pace.best, 230);
  assert.equal(result.currentSource.source, 'stream Intervals');
  assert.equal(completedIntervalBests([current], current), null, 'senza altri best misurati non mostra un confronto');
});

test('la tendenza per intervallo usa fino a sette esecuzioni precedenti dello stesso workout in ordine cronologico', () => {
  const previous = Array.from({ length: 10 }, (_, offset) => {
    const day = String(offset + 1).padStart(2, '0');
    const isMissing = offset === 5;
    return {
      activityId: `prior-${day}`,
      date: `2026-03-${day}`,
      name: `Seduta ${day}`,
      stepComparison: {
        workoutName: 'Soglia 3x8',
        intervals: [
          {
            index: offset === 6 ? 99 : 2,
            kind: 'work',
            actual: {
              avgPower: offset === 4 || isMissing ? null : 190 + offset,
              avgPaceSecPerKm: isMissing ? null : 300 - offset
            }
          },
          {
            index: 4,
            kind: 'work',
            actual: { avgPower: null, avgPaceSecPerKm: 280 - offset }
          }
        ]
      }
    };
  });
  const current = {
    activityId: 'current',
    date: '2026-03-15',
    name: 'Soglia di oggi',
    stepComparison: {
      workoutName: 'soglia 3x8',
      intervals: [
        { index: 2, kind: 'work', label: 'Soglia', actual: { avgPower: 220, avgPaceSecPerKm: null } },
        { index: 4, kind: 'work', label: 'Sprint', actual: { avgPower: null, avgPaceSecPerKm: 245 } },
        { index: 5, kind: 'recovery', actual: { avgPower: 500, avgPaceSecPerKm: 100 } }
      ]
    }
  };
  const analyses = [
    ...previous,
    { activityId: 'different', date: '2026-03-14', name: 'Altra seduta', stepComparison: { workoutName: 'VO2', intervals: [{ index: 2, kind: 'work', actual: { avgPower: 999, avgPaceSecPerKm: 100 } }] } },
    { activityId: 'future', date: '2026-03-20', name: 'Seduta futura', stepComparison: { workoutName: 'Soglia 3x8', intervals: [{ index: 2, kind: 'work', actual: { avgPower: 999, avgPaceSecPerKm: 100 } }] } },
    current
  ];

  const result = workoutIntervalPerformanceTrend(analyses, current);
  assert.equal(result.workoutName, 'soglia 3x8');
  assert.equal(result.source, 'stream Intervals');
  assert.deepEqual(result.intervals.map((interval) => interval.index), [2, 4], 'include solo gli intervalli di lavoro del workout selezionato');
  const threshold = result.intervals[0].points;
  assert.deepEqual(threshold.map((point) => point.date), [
    '2026-03-04', '2026-03-05', '2026-03-08', '2026-03-09', '2026-03-10', '2026-03-15'
  ], 'mantiene le sette analisi precedenti più quella selezionata, in ordine cronologico, e omette i punti senza misure');
  assert.equal(threshold[0].activityId, 'prior-04');
  assert.equal(threshold[0].name, 'Seduta 04');
  assert.equal(threshold[0].source, 'stream Intervals');
  assert.equal(threshold[1].power, null, 'la potenza assente resta assente');
  assert.equal(threshold[1].pace, 296, 'il passo misurato resta disponibile');
  assert.equal(threshold.some((point) => point.activityId === 'prior-06' || point.activityId === 'prior-07'), false, 'omette valori mancanti e non associa l’indice sbagliato');
  assert.equal(threshold.some((point) => point.activityId === 'different' || point.activityId === 'future'), false);
  assert.equal(threshold.at(-1).activityId, 'current');
  assert.equal(threshold.at(-1).power, 220);
  assert.equal(threshold.at(-1).pace, null);

  const sprint = result.intervals[1].points;
  assert.equal(sprint.at(-1).power, null, 'non stima la potenza quando manca');
  assert.equal(sprint.at(-1).pace, 245);
  assert.equal(sprint.some((point) => point.activityId === 'prior-06'), true, 'un punto con il solo passo misurato rimane disponibile');
  assert.equal(sprint.some((point) => point.activityId === 'prior-07'), true, 'usa il valore associato allo stesso indice di intervallo');
});

test('la tendenza non viene restituita senza workout, data o valori misurati', () => {
  const current = { activityId: 'current', date: '2026-03-15', stepComparison: { workoutName: 'Soglia', intervals: [{ index: 1, kind: 'work', actual: {} }] } };
  assert.equal(workoutIntervalPerformanceTrend([current], current), null);
  assert.equal(workoutIntervalPerformanceTrend([current], { ...current, date: '', stepComparison: { workoutName: 'Soglia', intervals: [] } }), null);
  assert.equal(workoutIntervalPerformanceTrend([current], { ...current, stepComparison: { workoutName: '', intervals: [] } }), null);
});

test('riassume completati, parziali e mancati negli ultimi otto confronti dello stesso workout', () => {
  const previous = Array.from({ length: 8 }, (_, offset) => ({
    activityId: `prior-${offset + 1}`,
    date: `2026-03-${String(offset + 1).padStart(2, '0')}`,
    stepComparison: {
      workoutName: 'Soglia 3x8',
      intervals: offset === 0
        ? [{ kind: 'work', status: 'partial' }]
        : [
          { kind: 'work', status: 'completed' },
          { kind: 'work', status: 'missed' },
          { kind: 'recovery', status: 'missed' },
          { kind: 'warmup', status: 'completed' }
        ]
    }
  }));
  const current = {
    activityId: 'current',
    date: '2026-03-15',
    stepComparison: {
      workoutName: 'soglia 3x8',
      intervals: [
        { kind: 'work', status: 'completed' },
        { kind: 'work', status: 'partial' },
        { kind: 'work', status: 'missed' },
        { kind: 'recovery', status: 'missed' },
        { kind: 'warmup', status: 'completed' }
      ]
    }
  };
  const analyses = [
    ...previous,
    { activityId: 'without-comparison', date: '2026-03-14', name: 'Senza confronto', stepComparison: null },
    { activityId: 'other-workout', date: '2026-03-14', stepComparison: { workoutName: 'VO2', intervals: [{ kind: 'work', status: 'missed' }] } },
    { activityId: 'future', date: '2026-03-20', stepComparison: { workoutName: 'Soglia 3x8', intervals: [{ kind: 'work', status: 'missed' }] } },
    current
  ];

  const result = workoutCompletionConsistency(analyses, current);
  assert.equal(result.workoutName, 'soglia 3x8');
  assert.equal(result.sampleSize, 8, 'include la sessione corrente e le sette esecuzioni confrontabili più recenti');
  assert.equal(result.totalWorkIntervals, 17, 'considera soltanto gli intervalli di lavoro');
  assert.deepEqual(result.counts, {
    completed: { count: 8, percentage: 47.1 },
    partial: { count: 1, percentage: 5.9 },
    missed: { count: 8, percentage: 47.1 }
  });
  assert.equal(result.source, 'stream Intervals');
});

test('esclude le sedute senza confronto e non conta riscaldamento o recupero come lavoro', () => {
  const current = {
    activityId: 'current', date: '2026-03-15',
    stepComparison: { workoutName: 'Soglia', intervals: [{ kind: 'work', status: 'completed' }, { kind: 'recovery', status: 'missed' }] }
  };
  const result = workoutCompletionConsistency([
    { activityId: 'uncompared', date: '2026-03-14', name: 'Soglia' },
    current
  ], current);
  assert.equal(result.sampleSize, 1);
  assert.equal(result.totalWorkIntervals, 1);
  assert.deepEqual(result.counts, {
    completed: { count: 1, percentage: 100 },
    partial: { count: 0, percentage: 0 },
    missed: { count: 0, percentage: 0 }
  });
  assert.equal(workoutCompletionConsistency([{ ...current, stepComparison: null }], { ...current, stepComparison: null }), null);
  assert.equal(workoutCompletionConsistency([{ ...current, stepComparison: { workoutName: 'Soglia', intervals: [{ kind: 'warmup', status: 'missed' }] } }], { ...current, stepComparison: { workoutName: 'Soglia', intervals: [{ kind: 'warmup', status: 'missed' }] } }), null);
});

test('il riepilogo sessione somma solo gli intervalli di lavoro', () => {
  const time = Array.from({ length: 301 }, (_, i) => i);
  const power = time.map((t) => {
    if (t < 60) return 100;
    if (t < 120) return 220;
    if (t < 180) return 100;
    return 230;
  });
  const hr = time.map((t) => 120 + Math.floor(t / 120) * 5);
  const steps = [
    { kind: 'warmup', durationMin: 1, target: { kind: 'power', from: 50, to: 60 } },
    { kind: 'work', label: 'Soglia', durationMin: 1, repeat: 2, target: { kind: 'power', from: 90, to: 100 } },
    { kind: 'recovery', label: 'Recupero', durationMin: 1, target: { kind: 'power', from: 40, to: 50 } }
  ];
  const result = compareWorkoutSteps(steps, { time, watts: power, heartrate: hr, velocity_smooth: time.map(() => 5) }, { ftp: 220 }, { type: 'Ride' });

  const summary = result.workSummary;
  assert.ok(summary, 'riepilogo presente');
  assert.equal(summary.workCount, 2, 'solo i due intervalli di lavoro');
  assert.equal(summary.workTimeSec, 120, 'esclusi riscaldamento e recupero');
  assert.equal(summary.avgPower, 225, 'media dei soli tratti di lavoro');
  assert.equal(summary.avgPaceSecPerKm, 200);
  assert.equal(summary.avgHr, 122.5);
  assert.equal(summary.source, 'stream Intervals');
  assert.equal(summary.plannedWorkMin, 2, 'due minuti di lavoro previsti');
  assert.equal(summary.measuredWorkMin, 2);
  assert.equal(summary.reachedPlanned, true);

  const short = compareWorkoutSteps(
    [
      { kind: 'work', label: 'Soglia', durationMin: 3, target: { kind: 'power', from: 90, to: 100 } },
      { kind: 'recovery', label: 'Recupero', durationMin: 1, target: { kind: 'power', from: 40, to: 50 } }
    ],
    { time: time.slice(0, 121), watts: power.slice(0, 121) },
    { ftp: 220 },
    { type: 'Ride' }
  );
  assert.equal(short.workSummary.plannedWorkMin, 3);
  assert.equal(short.workSummary.measuredWorkMin, 2);
  assert.equal(short.workSummary.reachedPlanned, false, 'sotto il previsto');

  const noWork = compareWorkoutSteps(
    [{ kind: 'warmup', durationMin: 1, target: { kind: 'power', from: 50, to: 60 } }],
    { time, watts: power },
    {},
    { type: 'Ride' }
  );
  assert.equal(noWork.workSummary, null, 'senza intervalli di lavoro non c’è riepilogo');

  const unrecorded = compareWorkoutSteps(
    [{ kind: 'work', durationMin: 1, repeat: 2, target: { kind: 'power', from: 90, to: 100 } }],
    { time: time.slice(0, 61), watts: power.slice(0, 61) },
    { ftp: 220 },
    { type: 'Ride' }
  );
  assert.equal(unrecorded.workSummary.workCount, 1, 'solo il tratto registrato');
  assert.equal(unrecorded.workSummary.workTimeSec, 60);
});

test('lo stato dell’intervallo indica la copertura registrata, non l’aderenza al target', () => {
  const result = compareWorkoutSteps(
    [{ kind: 'work', durationMin: 1, target: { kind: 'power', from: 90, to: 100 } }],
    { time: Array.from({ length: 61 }, (_, i) => i), watts: Array(61).fill(100) },
    { ftp: 200 },
    { type: 'Ride' }
  );

  assert.equal(result.intervals[0].status, 'completed');
  assert.equal(result.intervals[0].coveragePct, 100);
  assert.equal(result.intervals[0].differences.powerW, -90);
});

test('la timeline espone solo i canali presenti negli stream, con target e confini degli intervalli', () => {
  const time = Array.from({ length: 601 }, (_, i) => i);
  const steps = [
    { kind: 'warmup', durationMin: 5, target: { kind: 'power', from: 50, to: 60 } },
    { kind: 'work', durationMin: 5, target: { kind: 'power', from: 95, to: 100 } }
  ];

  const withPower = compareWorkoutSteps(steps, { time, watts: time.map(() => 200) }, { ftp: 250 }, { type: 'Ride' });
  assert.deepEqual(withPower.timeline.series, ['power']);
  assert.ok(withPower.timeline.durationSec >= 600 && withPower.timeline.durationSec <= 601);
  assert.ok(withPower.timeline.points.length > 0 && withPower.timeline.points.length <= 240);
  assert.ok(withPower.timeline.points.every((p) => p.paceSecPerKm === undefined && p.hr === undefined));
  assert.deepEqual(withPower.intervals[0].chartTarget, { series: 'power', low: 125, high: 150, unit: 'W', baseline: 'FTP 250 W' });
  assert.deepEqual([withPower.intervals[0].startSec, withPower.intervals[0].endSec], [0, 300]);
  assert.deepEqual([withPower.intervals[1].startSec, withPower.intervals[1].endSec], [300, 600]);

  const noBaseline = compareWorkoutSteps(steps, { time, watts: time.map(() => 200) }, {}, { type: 'Ride' });
  assert.equal(noBaseline.intervals[0].chartTarget, null);

  const runStreams = { time, velocity_smooth: time.map(() => 4), heartrate: time.map(() => 150) };
  const running = compareWorkoutSteps(
    [{ kind: 'work', durationMin: 10, target: { kind: 'pace', from: 240, to: 260 } }],
    runStreams,
    {},
    { type: 'Run' }
  );
  assert.deepEqual(running.timeline.series, ['pace', 'hr']);
  assert.deepEqual(running.intervals[0].chartTarget, { series: 'pace', low: 240, high: 260, unit: 's/km', baseline: 'passo pianificato' });
});

test('il template conserva durate e target e mette le medie misurate nelle note', () => {
  const steps = [
    { kind: 'warmup', durationMin: 1, target: { kind: 'power', from: 50, to: 60 } },
    { kind: 'work', label: 'Soglia', durationMin: 2, target: { kind: 'power', from: 90, to: 100 } }
  ];
  const time = Array.from({ length: 181 }, (_, i) => i);
  const comparison = compareWorkoutSteps(steps, {
    time,
    watts: time.map((t) => (t < 60 ? 120 : 210)),
    heartrate: time.map(() => 150),
    cadence: time.map(() => 88),
    velocity_smooth: time.map(() => 5)
  }, { ftp: 220 }, { type: 'Ride' });
  comparison.workoutName = 'Soglia 1×2';

  const template = measuredWorkoutTemplate(comparison, { date: '2026-03-10', name: 'Soglia Bike', type: 'Ride' });
  assert.equal(template.name, 'Soglia 1×2 · seduta 2026-03-10');
  assert.equal(template.type, 'Ride');
  assert.equal(template.steps.length, 2);
  assert.equal(template.steps[0].durationMin, 1);
  assert.deepEqual(template.steps[0].target, { kind: 'power', from: 50, to: 60 });
  assert.equal(template.steps[1].durationMin, 2);
  assert.equal(template.steps[1].kind, 'work');
  assert.equal(template.steps[1].label, 'Soglia');
  assert.match(template.steps[1].note, /potenza 210 W/);
  assert.match(template.steps[1].note, /FC 150 bpm/);
  assert.match(template.steps[1].note, /passo 3:20\/km/);
  assert.match(template.steps[1].note, /cadenza 88 rpm/);
  assert.ok(template.steps[1].note.length <= 120);

  assert.equal(measuredWorkoutTemplate(null, {}), null);
  assert.equal(measuredWorkoutTemplate({ intervals: [] }, {}), null);

  const adopted = measuredWorkoutTemplate(comparison, { date: '2026-03-10', name: 'Soglia Bike', type: 'Ride' }, { adoptMeasured: true, profile: { ftp: 220, lthr: 170 } });
  assert.deepEqual(adopted.steps[0].target, { kind: 'power', from: 54.5, to: 54.5 }, '120 W su FTP 220 = 54,5%');
  assert.deepEqual(adopted.steps[1].target, { kind: 'power', from: 95.5, to: 95.5 }, '210 W su FTP 220 = 95,5%');
  assert.match(adopted.steps[1].note, /potenza 210 W/, 'le note restano');

  const noBaseline = measuredWorkoutTemplate(comparison, { date: '2026-03-10', type: 'Ride' }, { adoptMeasured: true, profile: {} });
  assert.deepEqual(noBaseline.steps[1].target, { kind: 'power', from: 90, to: 100 }, 'senza FTP resta il target pianificato');

  const hrComparison = compareWorkoutSteps(
    [{ kind: 'work', durationMin: 1, target: { kind: 'hr', from: 85, to: 95 } }],
    { time: Array.from({ length: 61 }, (_, i) => i), heartrate: Array(61).fill(153) },
    { lthr: 170 },
    { type: 'Ride' }
  );
  const hrAdopted = measuredWorkoutTemplate(hrComparison, { date: '2026-03-10', type: 'Ride' }, { adoptMeasured: true, profile: { lthr: 170 } });
  assert.deepEqual(hrAdopted.steps[0].target, { kind: 'hr', from: 90, to: 90 }, '153 bpm su LTHR 170 = 90%');
});

test('il confronto con la mediana usa solo valori misurati delle attività simili', () => {
  const analyses = [
    { activityId: 'a1', date: '2026-03-01', type: 'Ride', name: 'Ride 1 (più vecchia)', workSummary: { avgPower: 100 }, decoupling: { pct: 50 } },
    { activityId: 'a2', date: '2026-03-03', type: 'Ride', name: 'Ride 2', workSummary: { avgPower: 200 }, decoupling: { pct: 2 } },
    { activityId: 'a3', date: '2026-03-05', type: 'Ride', name: 'Ride 3', workSummary: { avgPower: 220 }, decoupling: { pct: 4 } },
    { activityId: 'a4', date: '2026-03-06', type: 'Ride', name: 'Ride 4', workSummary: { avgPower: 240 }, decoupling: { pct: 6 } },
    { activityId: 'a5', date: '2026-03-07', type: 'Ride', name: 'Ride 5', workSummary: { avgPower: 260 }, decoupling: { pct: 8 } },
    { activityId: 'a6', date: '2026-03-04', type: 'Run', name: 'Corsa', workSummary: { avgPower: 500 }, decoupling: { pct: 50 } }
  ];
  const current = { activityId: 'a9', date: '2026-03-10', type: 'Ride', workSummary: { avgPower: 250 }, decoupling: { pct: 5 } };
  const result = recentMedianComparison(analyses, current);
  assert.equal(result.compared.length, 4, 'solo le ultime 4 attività simili');
  assert.deepEqual(result.compared.map((c) => c.activityId), ['a5', 'a4', 'a3', 'a2'], 'le 4 più recenti prima della seduta, la corsa esclusa');
  assert.equal(result.powerMedian, 230, 'mediana delle potenze di a2-a5');
  assert.equal(result.powerW, 20);
  assert.equal(result.decouplingMedian, 5);
  assert.equal(result.decouplingPct, 0);
  assert.equal(result.source, 'stream Intervals');

  const missingHr = recentMedianComparison(analyses, { activityId: 'a9', date: '2026-03-10', type: 'Ride', workSummary: { avgPower: 250 } });
  assert.equal(missingHr.powerW, 20);
  assert.equal(missingHr.decouplingPct, null, 'senza deriva misurata non c’è confronto');

  const tooFew = recentMedianComparison(analyses.slice(0, 1), current);
  assert.equal(tooFew, null, 'meno di due attività simili: niente confronto');

  const missingPower = recentMedianComparison([
    { activityId: 'a1', date: '2026-03-01', type: 'Ride', decoupling: { pct: 2 } },
    { activityId: 'a2', date: '2026-03-03', type: 'Ride', decoupling: { pct: 4 } }
  ], { activityId: 'a9', date: '2026-03-10', type: 'Ride', decoupling: { pct: 5 } });
  assert.equal(missingPower.powerW, null);
  assert.equal(missingPower.decouplingPct, 2);
});

test('l’avviso di fatica scatta solo quando la potenza è più dell’8% sotto la mediana', () => {
  assert.equal(fatigueNote(235, 250), null, 'sotto soglia (−6%)');
  assert.equal(fatigueNote(230, 250), null, 'esattamente −8% non supera la soglia');
  const note = fatigueNote(225, 250);
  assert.ok(note && note.lowPower);
  assert.equal(note.pctBelow, 10);
  assert.equal(note.deltaW, -25);
  assert.equal(fatigueNote(null, 250), null);
  assert.equal(fatigueNote(225, null), null);
  assert.equal(fatigueNote(250, 250), null, 'uguale alla mediana');
});

test('il record personale marca il valore attuale e segnala quando un best effort lo batte', () => {
  const records = [{ metric: 'power', key: 300, value: 300, activityId: 'a1' }, { metric: 'pace', key: 5000, value: 1300, activityId: 'a1' }];
  const power = [
    { seconds: 300, value: 300, activityId: 'a1' },
    { seconds: 300, value: 280, activityId: 'a2' },
    { seconds: 300, value: 320, activityId: 'a3' },
    { seconds: 600, value: 250, activityId: 'a3' }
  ];
  const flagged = withPersonalRecordFlags(records, power, 'power', 'seconds');
  assert.deepEqual(flagged.map((row) => row.pr), [
    { hasRecord: true, isRecord: true, beaten: false },
    { hasRecord: true, isRecord: false, beaten: false },
    { hasRecord: true, isRecord: false, beaten: true },
    { hasRecord: false, isRecord: false, beaten: false }
  ]);
  assert.equal(beatsPersonalRecord('pace', { value: 1300 }, 1250), true, 'passo più veloce batte il record');
  assert.equal(beatsPersonalRecord('pace', { value: 1300 }, 1350), false);
  assert.equal(beatsPersonalRecord('power', { value: 300 }, 300), false, 'stesso valore non è un nuovo record');
  assert.equal(beatsPersonalRecord('power', { value: null }, 300), false);
});

test('l’andamento settimanale usa solo la potenza di lavoro misurata nelle ultime 12 settimane', () => {
  const analyses = [
    { activityId: 'a1', date: '2026-03-02', stepComparison: { workSummary: { avgPower: 210 } } },
    { activityId: 'a2', date: '2026-03-04', stepComparison: { workSummary: { avgPower: 230 } } },
    { activityId: 'a3', date: '2026-02-24', stepComparison: { workSummary: { avgPower: 200 } } },
    { activityId: 'a4', date: '2026-03-05', stepComparison: { workSummary: {} } },
    { activityId: 'a5', date: '2025-11-01', stepComparison: { workSummary: { avgPower: 999 } } }
  ];
  const weeks = weeklyWorkPowerTrend(analyses, '2026-03-11');
  assert.equal(weeks.length, 12);
  assert.equal(weeks[11].week, '2026-03-09', 'ultima settimana: lunedì della data indicata');
  assert.equal(weeks[0].week, '2025-12-22', 'dodici settimane indietro');
  assert.equal(weeks[11].avgPower, null, 'settimana in corso senza misure');
  assert.equal(weeks[10].avgPower, 220, 'media delle due attività della stessa settimana');
  assert.equal(weeks[10].activities, 2);
  assert.equal(weeks[10].week, '2026-03-02');
  assert.equal(weeks[9].avgPower, 200, 'la settimana del 23 contiene il 24');
  assert.equal(weeks[0].avgPower, null, 'settimana senza misure resta vuota');
  assert.equal(weeks.some((w) => w.avgPower === 999), false, 'fuori finestra escluso');

  const empty = weeklyWorkPowerTrend([], '2026-03-11');
  assert.equal(empty.length, 12);
  assert.ok(empty.every((w) => w.avgPower === null));
});

test('il carico settimanale usa solo carichi registrati nel periodo, fino a 12 settimane', () => {
  const analyses = [
    { activityId: 'before', date: '2026-01-27', load: 90 },
    { activityId: 'a1', date: '2026-01-28', load: 20 },
    { activityId: 'a2', date: '2026-02-01', load: 25 },
    { activityId: 'missing', date: '2026-02-02' },
    { activityId: 'zero', date: '2026-02-03', load: 0 },
    { activityId: 'a3', date: '2026-02-10', load: 80 },
    { activityId: 'after', date: '2026-02-11', load: 100 },
    { activityId: 'negative', date: '2026-02-04', load: -1 }
  ];
  const weeks = weeklyLoadBars(analyses, '2026-01-28', '2026-02-10', '2026-02-10');

  assert.deepEqual(weeks.map(({ week, load, activities }) => ({ week, load, activities })), [
    { week: '2026-01-26', load: 45, activities: 2 },
    { week: '2026-02-02', load: 0, activities: 1 },
    { week: '2026-02-09', load: 80, activities: 1 }
  ]);
  assert.equal(weeklyLoadBars(analyses, '2026-02-12', '2026-02-10', '2026-02-10').length, 0, 'range invertito vuoto');
  const capped = weeklyLoadBars([{ date: '2025-12-22', load: 5 }], '2025-01-01', null, '2026-03-11');
  assert.equal(capped.length, 12);
  assert.equal(capped[0].week, '2025-12-22');
  assert.equal(capped[0].load, 5);
  const summary = analysisSummary(analyses, '2026-02', '2026-02-10');
  assert.deepEqual(summary.weeklyLoad, weeklyLoadBars(analyses, null, null, '2026-02-10'));
});

test('il carico mensile somma solo le attività analizzate degli ultimi 6 mesi', () => {
  const analyses = [
    { activityId: 'a1', date: '2026-03-04', load: 60 },
    { activityId: 'a2', date: '2026-03-20', load: 40 },
    { activityId: 'a3', date: '2026-02-10', load: 85 },
    { activityId: 'a4', date: '2025-12-31', load: 50 },
    { activityId: 'a5', date: '2025-09-15', load: 99 },
    { activityId: 'a6', date: '2026-03-05' }
  ];
  const bars = monthlyLoadBars(analyses, '2026-03');
  assert.deepEqual(bars.map((b) => b.month), ['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03']);
  assert.deepEqual(bars.map((b) => b.load), [0, 0, 50, 0, 85, 100]);
  assert.equal(bars[5].activities, 2);
  assert.equal(bars[3].activities, 0, 'analisi senza carico salvato non conta');

  const summary = analysisSummary(analyses, '2026-03');
  assert.deepEqual(summary.monthlyLoad, bars);
  assert.deepEqual(monthlyLoadBars([], '2026-03').map((b) => b.load), [0, 0, 0, 0, 0, 0]);
});

test('confronta i best effort del periodo con quelli fuori dal periodo', () => {
  const analyses = [
    { activityId: 'a1', date: '2026-03-01', powerBests: [{ seconds: 300, value: 300 }], paceBests: [{ distance: 5000, seconds: 1300 }] },
    { activityId: 'a2', date: '2026-03-08', powerBests: [{ seconds: 300, value: 320 }, { seconds: 1200, value: 250 }], paceBests: [{ distance: 5000, seconds: 1250 }] },
    { activityId: 'a3', date: '2026-04-02', powerBests: [{ seconds: 300, value: 280 }], paceBests: [{ distance: 5000, seconds: 1350 }, { distance: 10000, seconds: 2700 }] }
  ];
  const result = bestEffortRangeComparison(analyses, '2026-03-01', '2026-03-31');
  const power300 = result.power.find((row) => row.seconds === 300);
  assert.equal(power300.inRange, 320, 'migliore nel periodo');
  assert.equal(power300.outRange, 280, 'migliore fuori dal periodo');
  assert.equal(power300.change, 40);
  assert.equal(power300.changePct, 14.3);
  const power1200 = result.power.find((row) => row.seconds === 1200);
  assert.equal(power1200.outRange, null, 'nessun dato fuori dal periodo');
  assert.equal(power1200.change, null);
  assert.equal(power1200.changePct, null);
  const pace5k = result.pace.find((row) => row.distance === 5000);
  assert.equal(pace5k.inRange, 1250);
  assert.equal(pace5k.outRange, 1350);
  assert.equal(pace5k.change, -100, 'passo più veloce nel periodo');
  assert.equal(pace5k.changePct, -7.4);
  const pace10k = result.pace.find((row) => row.distance === 10000);
  assert.equal(pace10k.inRange, null);

  assert.equal(bestEffortRangeComparison(analyses, null, null), null, 'senza periodo non c’è confronto');
});

test('le tabelle dei best effort rispettano l’intervallo di date scelto', () => {
  const analyses = [
    { activityId: 'a1', date: '2026-03-01', powerBests: [{ seconds: 300, value: 300 }], paceBests: [{ distance: 5000, seconds: 1300 }] },
    { activityId: 'a2', date: '2026-03-08', powerBests: [{ seconds: 300, value: 280 }, { seconds: 1200, value: 250 }], paceBests: [{ distance: 5000, seconds: 1250 }] },
    { activityId: 'a3', date: '2026-03-15', powerBests: [{ seconds: 300, value: 320 }], paceBests: [{ distance: 10000, seconds: 2700 }] }
  ];
  const march = bestEffortTables(analyses, '2026-03-01', '2026-03-31');
  assert.deepEqual(march.powerBests.map((b) => b.seconds), [300, 1200]);
  const early = bestEffortTables(analyses, '2026-03-01', '2026-03-08');
  assert.deepEqual(early.powerBests.map((b) => b.value), [300, 250], 'solo fino all’8 marzo: il 300 resta il migliore');
  assert.equal(early.powerBests.find((b) => b.seconds === 300).activityId, 'a1');
  assert.deepEqual(early.paceBests.map((b) => b.seconds), [1250]);
  assert.deepEqual(early.paceBests[0].activityId, 'a2');
  const late = bestEffortTables(analyses, '2026-03-09', null);
  assert.deepEqual(late.powerBests.map((b) => b.value), [320]);
  assert.deepEqual(late.paceBests.map((b) => b.distance), [10000]);
  const none = bestEffortTables(analyses, '2027-01-01', '2027-01-31');
  assert.deepEqual(none.powerBests, []);
  assert.deepEqual(none.paceBests, []);
});

test('la mediana stagionale della potenza di lavoro segnala le sedute oltre l’8% sotto', () => {
  const analyses = [
    { activityId: 'a1', date: '2026-03-01', stepComparison: { workSummary: { avgPower: 200 } } },
    { activityId: 'a2', date: '2026-03-03', stepComparison: { workSummary: { avgPower: 250 } } },
    { activityId: 'a3', date: '2026-03-05', stepComparison: { workSummary: { avgPower: 300 } } },
    { activityId: 'a4', date: '2026-03-06', stepComparison: {} }
  ];
  const median = seasonMedianWorkPower(analyses);
  assert.equal(median, 250);
  assert.equal(fatigueNote(200, median).lowPower, true, '−20% segnala');
  assert.equal(fatigueNote(230, median), null, '−8% esatto non segnala');
  assert.equal(fatigueNote(null, median), null, 'senza misura nessun badge');
  assert.equal(seasonMedianWorkPower([]), null);
});

test('il conteggio delle sedute sotto la mediana stagionale considera solo gli stream e il periodo', () => {
  const analyses = [
    { activityId: 'a1', date: '2026-03-01', stepComparison: { workSummary: { avgPower: 200 } } },
    { activityId: 'a2', date: '2026-03-03', stepComparison: { workSummary: { avgPower: 250 } } },
    { activityId: 'a3', date: '2026-03-05', stepComparison: { workSummary: { avgPower: 300 } } },
    { activityId: 'a4', date: '2026-03-06', stepComparison: {} }
  ];
  const median = seasonMedianWorkPower(analyses);
  const all = lowPowerSessionCount(analyses, median);
  assert.equal(all.flagged, 1);
  assert.equal(all.total, 3, 'solo le sedute con potenza di lavoro misurata');
  assert.deepEqual(lowPowerSessionCount(analyses, null), { flagged: 0, total: 3 }, 'senza mediana nessun segnale');
  assert.deepEqual(lowPowerSessionCount([], median), { flagged: 0, total: 0 });
  const ranged = lowPowerSessionCount(analyses, median, '2026-03-01', '2026-03-04');
  assert.equal(ranged.flagged, 1);
  assert.equal(ranged.total, 2, 'fuori intervallo escluse');
  const later = lowPowerSessionCount(analyses, median, '2026-03-04', null);
  assert.equal(later.flagged, 0, 'nel periodo successivo nessun segnale');
  assert.equal(later.total, 1);
  assert.deepEqual(lowPowerSessionCount(analyses, median, '2026-03-10', null), { flagged: 0, total: 0 });
});

test('la sintesi riporta i best effort per durata e distanza con attività e data', () => {
  const summary = analysisSummary([
    { activityId: 'a1', name: 'Soglia', date: '2026-03-01', powerBests: [{ seconds: 300, value: 300 }, { seconds: 1200, value: 250 }], paceBests: [{ distance: 5000, seconds: 1300 }] },
    { activityId: 'a2', name: 'Gara', date: '2026-03-08', powerBests: [{ seconds: 300, value: 280 }], paceBests: [{ distance: 5000, seconds: 1250 }, { distance: 10000, seconds: 2700 }] }
  ]);

  assert.deepEqual(summary.powerBests, [
    { seconds: 300, value: 300, activityId: 'a1', name: 'Soglia', date: '2026-03-01' },
    { seconds: 1200, value: 250, activityId: 'a1', name: 'Soglia', date: '2026-03-01' }
  ]);
  assert.deepEqual(summary.paceBests, [
    { distance: 5000, seconds: 1250, activityId: 'a2', name: 'Gara', date: '2026-03-08' },
    { distance: 10000, seconds: 2700, activityId: 'a2', name: 'Gara', date: '2026-03-08' }
  ]);
  assert.deepEqual(summary.powerCurve, [{ seconds: 300, value: 300 }, { seconds: 1200, value: 250 }]);

  const empty = analysisSummary([{ activityId: 'a3', date: '2026-03-09' }]);
  assert.deepEqual(empty.powerBests, []);
  assert.deepEqual(empty.paceBests, []);
});


test('tempo per zona: potenza in % FTP dai soli campioni reali dello stream', () => {
  const time = Array.from({ length: 600 }, (_, i) => i);
  const watts = [
    ...Array.from({ length: 240 }, () => 100),
    ...Array.from({ length: 180 }, () => 150),
    ...Array.from({ length: 120 }, () => 190),
    ...Array.from({ length: 60 }, () => 400)
  ];
  const result = zoneDistribution({ time, watts }, { ftp: 200 });
  assert.equal(result.source, 'stream Intervals.icu');
  assert.equal(result.hr, null, 'canale FC assente omesso');
  assert.equal(result.power.available, true);
  assert.equal(result.power.reference, 'FTP');
  assert.equal(result.power.referenceValue, 200);
  assert.equal(result.power.unit, 'W');
  assert.equal(result.power.activeMin, 10);
  assert.equal(result.power.zones.length, 7);
  assert.deepEqual(result.power.zones.map((z) => [z.index, z.label, z.minutes, z.pct]), [
    [1, 'Recupero attivo', 4, 40],
    [2, 'Resistenza', 3, 30],
    [3, 'Tempo', 0, 0],
    [4, 'Soglia', 2, 20],
    [5, 'VO2max', 0, 0],
    [6, 'Anaerobico', 0, 0],
    [7, 'Neuromuscolare', 1, 10]
  ]);
  assert.equal(result.power.zones.reduce((sum, z) => sum + z.pct, 0), 100);
});

test('tempo per zona: FC da LTHR, poi FC massima, altrimenti dati non disponibili', () => {
  const time = Array.from({ length: 600 }, (_, i) => i);
  const hr = [
    ...Array.from({ length: 120 }, () => 120),
    ...Array.from({ length: 120 }, () => 140),
    ...Array.from({ length: 120 }, () => 150),
    ...Array.from({ length: 120 }, () => 156),
    ...Array.from({ length: 120 }, () => 164)
  ];
  const withLthr = zoneDistribution({ time, hr }, { lthr: 160, hrMax: 190 });
  assert.equal(withLthr.power, null);
  assert.equal(withLthr.hr.available, true);
  assert.equal(withLthr.hr.reference, 'LTHR');
  assert.equal(withLthr.hr.referenceValue, 160);
  assert.equal(withLthr.hr.unit, 'bpm');
  assert.equal(withLthr.hr.activeMin, 10);
  assert.deepEqual(withLthr.hr.zones.map((z) => [z.label, z.minutes, z.pct]), [
    ['Recupero', 2, 20],
    ['Aerobico', 2, 20],
    ['Tempo', 2, 20],
    ['Soglia', 2, 20],
    ['VO2max', 2, 20]
  ]);

  const maxOnly = zoneDistribution({ time, hr }, { hrMax: 190 });
  assert.equal(maxOnly.hr.reference, 'FC massima');
  assert.equal(maxOnly.hr.referenceValue, 190);
  const missing = zoneDistribution({ time, hr }, {});
  assert.deepEqual(missing.hr, { available: false, reason: 'soglia' });
  assert.equal(zoneDistribution({ time }, { ftp: 200, lthr: 160 }), null, 'nessun canale = nessun grafico');
  const noFtp = zoneDistribution({ time, watts: Array.from({ length: 600 }, () => 150) }, { lthr: 160 });
  assert.deepEqual(noFtp.power, { available: false, reason: 'soglia' });
  assert.equal(noFtp.hr, null);
});

test('tempo per zona: ignora campioni non validi e usa la durata reale dello stream tempo', () => {
  const time = Array.from({ length: 10 }, (_, i) => i * 2);
  const watts = [100, null, 100, -50, 100, 100, 100, 100, 100, 100];
  const result = zoneDistribution({ time, watts }, { ftp: 200 });
  assert.equal(result.power.activeSec, 16, '8 campioni validi da 2 s');
  assert.equal(result.power.activeMin, 0.3);
  const empty = zoneDistribution({ time: [0, 1], watts: [null, null] }, { ftp: 200 });
  assert.deepEqual(empty.power, { available: false, reason: 'nessun-campione' });
});

test('activityAnalysis salva il tempo per zona con FTP e LTHR del profilo', () => {
  const time = Array.from({ length: 120 }, (_, i) => i);
  const a = activityAnalysis(
    { id: 'int-z', date: '2026-01-03', type: 'Ride', sportGroup: 'Bici' },
    { time, watts: time.map(() => 160), hr: time.map(() => 140) },
    { weightKg: 75, ftp: 200, lthr: 160 }
  );
  assert.equal(a.zones.source, 'stream Intervals.icu');
  assert.equal(a.zones.power.available, true);
  assert.equal(a.zones.power.reference, 'FTP');
  assert.equal(a.zones.power.activeMin, 2);
  assert.equal(a.zones.hr.available, true);
  assert.equal(a.zones.hr.reference, 'LTHR');
  assert.equal(a.zones.hr.activeMin, 2);
});
