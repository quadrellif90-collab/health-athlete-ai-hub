import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkout, workoutLibrary, estimateLoad, toIntervalsEvent, planVsActual, weekPlanVsActual, gearStatus, checkWeek, proposeWeek, formatPace, normalizeStep, plannedWorkoutForActivity, COACH_RULES } from '../server/planning.mjs';

const profile = { ftp: 280, hrMax: 190, lthr: 170, thresholdPaceSecPerKm: 270 };

test('normalizeStep limita e normalizza i campi', () => {
  const s = normalizeStep({ kind: 'work', durationMin: 999, repeat: 99, target: { kind: 'power', from: 200 } });
  assert.equal(s.durationMin, 300);
  assert.equal(s.repeat, 20);
  assert.equal(s.target.to, 200);
  assert.equal(s.target.kind, 'power');
});

test('estimateLoad cresce con intensità e durata', () => {
  const easy = estimateLoad([{ kind: 'work', durationMin: 60, repeat: 1, target: { kind: 'power', from: 55, to: 65 } }], profile);
  const hard = estimateLoad([{ kind: 'work', durationMin: 60, repeat: 1, target: { kind: 'power', from: 100, to: 105 } }], profile);
  assert.ok(hard.load > easy.load, `${hard.load} vs ${easy.load}`);
  assert.equal(easy.minutes, 60);
  assert.ok(easy.if < hard.if);
  assert.ok(easy.load > 20 && easy.load < 45, `carico facile ${easy.load}`);
  assert.ok(hard.load > 95 && hard.load < 115, `carico duro ${hard.load}`);
});

test('buildWorkout rifiuta sedute vuote o troppo lunghe', () => {
  assert.throws(() => buildWorkout({ name: 'x', steps: [] }), /passi/);
  assert.throws(() => buildWorkout({ name: 'x', steps: [{ kind: 'work', durationMin: 300, repeat: 3 }] }), /troppo lunga/);
  const w = buildWorkout({ name: 'Soglia', type: 'Ride', steps: [{ kind: 'warmup', durationMin: 15, target: { kind: 'power', from: 55, to: 75 } }, { kind: 'work', durationMin: 10, repeat: 3, target: { kind: 'power', from: 95, to: 100 } }] }, profile);
  assert.equal(w.steps.length, 2);
  assert.ok(w.load > 0);
  assert.match(w.description, /Riscaldamento/);
  assert.match(w.description, /3x 10m 95-100%/);
});

test('formatPace scrive minuti e secondi', () => {
  assert.equal(formatPace(270), '4:30');
  assert.equal(formatPace(null), '—');
});

test('la libreria contiene sedute valide', () => {
  const lib = workoutLibrary(profile);
  assert.ok(lib.length >= 5);
  for (const w of lib) {
    assert.ok(w.minutes > 0, w.name);
    assert.ok(w.load > 0, w.name);
    assert.ok(w.description.length > 0, w.name);
  }
});

test('toIntervalsEvent produce il formato atteso', () => {
  const w = workoutLibrary(profile)[0];
  const ev = toIntervalsEvent(w, '2026-03-02', { startTime: '18:00' });
  assert.equal(ev.category, 'WORKOUT');
  assert.equal(ev.start_date_local, '2026-03-02T18:00:00');
  assert.equal(ev.type, 'Ride');
  assert.ok(ev.moving_time > 0);
  assert.ok(ev.icu_training_load > 0);
  assert.ok(ev.external_id.startsWith('hah-'));
});

test('planVsActual classifica fatto, parziale e mancato', () => {
  const planned = { date: '2026-03-02', name: 'Soglia', movingMin: 80, load: 80 };
  const done = planVsActual(planned, { date: '2026-03-02', name: 'Soglia', movingMin: 82, load: 84, avgHr: 150, avgPower: 220 });
  assert.equal(done.status, 'done');
  const partial = planVsActual(planned, { date: '2026-03-02', movingMin: 30, load: 20 });
  assert.equal(partial.status, 'partial');
  assert.ok(partial.flags.some((f) => f.includes('accorciata')));
  const missed = planVsActual(planned, null);
  assert.equal(missed.status, 'missed');
  assert.equal(planVsActual(null, null), null);
});

test('planVsActual segnala la deriva aerobica', () => {
  const r = planVsActual({ movingMin: 90, load: 90 }, { movingMin: 90, load: 95 }, { decoupling: { pct: 8 } });
  assert.ok(r.flags.some((f) => f.includes('Deriva')));
});

test('weekPlanVsActual confronta pianificato e svolto', () => {
  const events = [
    { date: '2026-03-02', name: 'Soglia', movingMin: 80, load: 80, sportGroup: 'Bici', type: 'Ride' },
    { date: '2026-03-04', name: 'Lungo', movingMin: 180, load: 120, sportGroup: 'Bici', type: 'Ride' }
  ];
  const acts = [{ date: '2026-03-02', name: 'Soglia', movingMin: 80, load: 85, sportGroup: 'Bici', type: 'Ride', id: 'a1' }];
  const w = weekPlanVsActual(events, acts, [], '2026-03-02', '2026-03-08');
  assert.equal(w.rows.length, 2);
  assert.equal(w.plannedLoad, 200);
  assert.equal(w.actualLoad, 85);
  assert.equal(w.rows[0].planned.sportGroup, 'Bici');
  assert.equal(w.rows[0].actual.type, 'Ride');
  assert.equal(w.rows[1].status, 'missed');
});

test('weekPlanVsActual espone l’attività e se ha un’analisi da aprire', () => {
  const events = [{ date: '2026-03-02', name: 'Soglia', movingMin: 80, load: 80, sportGroup: 'Bici', type: 'Ride' }];
  const acts = [
    { date: '2026-03-02', name: 'Soglia', movingMin: 80, load: 85, sportGroup: 'Bici', type: 'Ride', id: 'a1' },
    { date: '2026-03-05', name: 'Giro libero', movingMin: 60, load: 40, sportGroup: 'Bici', type: 'Ride', id: 'a2' }
  ];
  const w = weekPlanVsActual(events, acts, [{ activityId: 'a1' }], '2026-03-02', '2026-03-08');

  assert.equal(w.rows[0].actual.id, 'a1');
  assert.equal(w.rows[0].analyzed, true);
  assert.deepEqual(w.unplanned.map((a) => [a.id, a.analyzed]), [['a2', false]]);
});

test('gearStatus somma i km e segnala il tagliando', () => {
  const gear = [{ id: 'g1', name: 'Bici', match: 'canyon', serviceEveryKm: 500, offsetKm: 100 }];
  const acts = [{ distanceKm: 250, name: 'Canyon giro', gear: null }, { distanceKm: 100, name: 'Rullo' }];
  const g = gearStatus(gear, acts);
  assert.equal(g.items[0].km, 350);
  assert.equal(g.items[0].dueInKm, 150);
  assert.equal(g.items[0].due, false);
  assert.equal(g.items[0].wearPct, 70);
  const g2 = gearStatus([{ ...gear[0], offsetKm: 400, sinceServiceKm: 0 }], acts);
  assert.equal(g2.items[0].km, 650);
  assert.equal(g2.items[0].due, true);
  assert.equal(g2.due.length, 1);
});

test('checkWeek trova i giorni duri consecutivi e la rampa', () => {
  const events = [
    { date: '2026-03-02', name: 'A', load: 90, movingMin: 90 },
    { date: '2026-03-03', name: 'B', load: 85, movingMin: 80 },
    { date: '2026-03-06', name: 'C', load: 120, movingMin: 200 }
  ];
  const r = checkWeek({ events, activities: [], wellness: [], weightKg: 75, proteinPerKg: 1.4 });
  assert.ok(r.findings.some((f) => f.rule === 'no-two-hard'));
  assert.ok(r.findings.some((f) => f.rule === 'protein'));
  assert.equal(r.compiled, true);
});

test('proposeWeek rende facile il secondo giorno duro', () => {
  const events = [
    { date: '2026-03-02', name: 'A', load: 90, movingMin: 90 },
    { date: '2026-03-03', name: 'B', load: 85, movingMin: 80 }
  ];
  const check = checkWeek({ events, activities: [], wellness: [], weightKg: 75, proteinPerKg: 2 });
  const p = proposeWeek({ events, findings: check.findings });
  assert.equal(p.changes.length, 1);
  assert.equal(p.changes[0].to, 'Recupero Z1');
  assert.equal(p.changes[0].from, 'B');
  assert.equal(p.preview[1].name, 'Recupero Z1');
  assert.ok(p.preview[1].load < 40);
  assert.ok(p.preview[1].movingMin < 80);
});

test('le regole del coach hanno etichette leggibili', () => {
  assert.ok(COACH_RULES.length >= 5);
  for (const r of COACH_RULES) {
    assert.ok(r.label.length > 3);
    assert.ok(r.detail.length > 10);
  }
});


test('plannedWorkoutForActivity abbina solo il workout dello stesso giorno e sport', () => {
  const steps = [{ kind: 'work', durationMin: 10, repeat: 1 }];
  const events = [
    { id: 'bike', date: '2026-04-02', category: 'WORKOUT', type: 'Ride', sportGroup: 'Bici', name: 'Soglia', plannedSteps: steps },
    { id: 'run', date: '2026-04-02', category: 'WORKOUT', type: 'Run', sportGroup: 'Corsa', name: 'Tempo' }
  ];
  const match = plannedWorkoutForActivity(events, [], { date: '2026-04-02', type: 'Ride', sportGroup: 'Bici', name: 'Soglia' });
  assert.equal(match.event.id, 'bike');
  assert.deepEqual(match.steps, steps);
  assert.equal(plannedWorkoutForActivity(events, [], { date: '2026-04-03', type: 'Ride', sportGroup: 'Bici' }), null);
  assert.equal(plannedWorkoutForActivity(events, [], { date: '2026-04-02', type: 'Ride', sportGroup: 'Bici' })?.event.id, 'bike');
});

test('plannedWorkoutForActivity recupera i passi dalle sedute salvate legacy', () => {
  const steps = [{ kind: 'warmup', durationMin: 10, target: { kind: 'hr', from: 60, to: 70 } }];
  const result = plannedWorkoutForActivity(
    [{ date: '2026-04-02', category: 'WORKOUT', type: 'Ride', name: 'Fondo', description: 'Riscaldamento' }],
    [{ id: 'saved-1', type: 'Ride', name: 'Fondo', steps }],
    { date: '2026-04-02', type: 'Ride', sportGroup: 'Bici' }
  );
  assert.equal(result.event.name, 'Fondo');
  assert.deepEqual(result.steps, steps);
});

test('plannedWorkoutForActivity sceglie il workout omonimo con orario più vicino', () => {
  const events = [
    { id: 'later', date: '2026-04-02', startTime: '12:00', category: 'WORKOUT', type: 'Ride', name: 'Fondo', plannedSteps: [{ label: 'più tardi' }] },
    { id: 'nearest', date: '2026-04-02', startTime: '08:30', category: 'WORKOUT', type: 'Ride', name: 'Fondo', plannedSteps: [{ label: 'più vicino' }] }
  ];
  const result = plannedWorkoutForActivity(events, [], { date: '2026-04-02', time: '08:40', type: 'Ride', name: 'Fondo' });
  assert.equal(result.event.id, 'nearest');
});

test('A14: target assente non inventa intensità, carico né descrizione', () => {
  const w = buildWorkout({ name: 'Libera', steps: [{ kind: 'work', durationMin: 60 }] }, profile);
  assert.equal(w.steps[0].target.kind, null);
  assert.equal(w.load, null);
  assert.equal(w.intensity, null);
  assert.doesNotMatch(w.description, /65-75%|70-80%|RPE 6|soglia/);
  const ev = toIntervalsEvent(w, '2026-06-14');
  assert.equal('icu_training_load' in ev, false);
  const est = estimateLoad([{ kind: 'work', durationMin: 60, repeat: 1, target: { kind: 'power', from: null, to: null } }], profile);
  assert.equal(est.load, null);
  assert.equal(est.unknownMinutes, 60);
});

test('A14: libreria dichiara requisiti e run-tempo senza passo assoluto inventato', () => {
  const noProfile = workoutLibrary({});
  const tempo = noProfile.find((w) => w.id === 'run-tempo');
  assert.equal(tempo.source, 'libreria');
  assert.ok(tempo.requires.includes('lthr'));
  assert.doesNotMatch(tempo.description, /4:25|4:15/);
  const withPace = workoutLibrary({ thresholdPaceSecPerKm: 270 }).find((w) => w.id === 'run-tempo');
  assert.match(withPace.description, /4:45-4:35\/km/);
});
