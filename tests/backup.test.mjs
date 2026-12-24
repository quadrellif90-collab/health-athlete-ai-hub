import test from 'node:test';
import assert from 'node:assert/strict';
import { validateClientState } from '../server/state-schema.mjs';
import { parseBackupJson, validateBackupState, backupSummary } from '../web/src/backup.mjs';

const current = {
  intervals: { fetchedAt: '2026-12-23T00:00:00.000Z', wellness: [], activities: [{ id: 'live-a' }], events: [] },
  trainingAlerts: { weeklyRecap: null, deliveries: [], pushSubscriptions: [], pushLast: null },
  syncMeta: { intervals: { lastSuccessAt: '2026-12-23T00:00:00.000Z' } },
  preferences: { units: 'metric', mcpTokenVersion: 4, trainingAlerts: { weeklyRecap: true, hardWorkoutReminder: true, lowReadiness: false, push: true } }
};

test('un export completo viene letto e lo stato è quello del backup', () => {
  const backup = {
    exportedAt: '2026-12-23T18:00:00.000Z',
    user: { id: 'u1' },
    profile: { id: 'u1', displayName: 'Atleta' },
    state: { profile: { name: 'Atleta' }, workouts: [{ id: 'w1' }] },
    analysisNotes: { a1: 'nota' },
    weekNotes: { '2026-12-14': 'settimana' }
  };
  const parsed = parseBackupJson(JSON.stringify(backup));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.state, backup.state);
  assert.equal(parsed.backup.exportedAt, backup.exportedAt);
  const raw = parseBackupJson(JSON.stringify({ profile: { name: 'Solo stato' } }));
  assert.equal(raw.ok, true);
  assert.equal(raw.backup, null);
});

test('file non validi: JSON rotto, forma sbagliata, wrapper senza stato', () => {
  assert.match(parseBackupJson('{rotto').error, /JSON leggibile/);
  assert.match(parseBackupJson('[]').error, /oggetto JSON/);
  assert.match(parseBackupJson('{"ciao":"mondo"}').error, /non sembra un backup/);
  assert.match(parseBackupJson(JSON.stringify({ exportedAt: 'x', profile: {} })).error, /non contiene lo stato/);
  assert.match(parseBackupJson(JSON.stringify({ state: [] })).error, /campo state/);
});

test('validazione client allineata allo schema del server', () => {
  const cases = [
    [],
    'x',
    { profile: 'abc' },
    { nutrition: [] },
    { workouts: {} },
    { workouts: [1] },
    { nutrition: { ieri: { meals: [] } } },
    { nutrition: { '2026-01-01': { meals: 'x' } } },
    { workouts: Array.from({ length: 201 }, (_, i) => ({ id: String(i) })) },
    { body: { measurements: Array.from({ length: 2001 }, () => ({})) } },
    { body: { measurements: [{}, 'x'] } },
    { rules: 'x'.repeat(20001) },
    { rules: 12 },
    { weather: 'sole' },
    { coach: { proposals: 'x' } },
    { coach: { proposals: Array.from({ length: 101 }, () => ({})) } },
    { coach: { customRules: 'x' } },
    { preferences: { weeklySessionGoal: 0 } },
    { preferences: { weeklySessionGoal: 22 } },
    { preferences: { weeklySessionGoal: 1.5 } },
    { preferences: { weeklySessionGoal: 7 } },
    { nutrition: { '2026-01-01': { meals: Array.from({ length: 51 }, () => ({})) } } },
    { monthNotes: { '2026-12': { text: 'Mese ok', savedAt: '2026-12-24T10:00:00.000Z' } } },
    { monthNotes: [] },
    { monthNotes: { '2026-13': { text: 'Mese', savedAt: '2026-12-24T10:00:00.000Z' } } },
    { monthNotes: { '2026-12': 'nota' } },
    { monthNotes: { '2026-12': { text: '   ', savedAt: '2026-12-24T10:00:00.000Z' } } },
    { monthNotes: { '2026-12': { text: 'x'.repeat(2001), savedAt: '2026-12-24T10:00:00.000Z' } } },
    { monthNotes: { '2026-12': { text: 'Mese', savedAt: 'non-data' } } },
    { profile: { name: 'Ok' }, extra: 'legacy' }
  ];
  for (const input of cases) {
    const server = validateClientState(input, current);
    const client = validateBackupState(input, current);
    assert.equal(client.ok, server.ok, JSON.stringify(input).slice(0, 80));
    if (!client.ok) assert.equal(client.error, server.error);
    else assert.deepEqual(client.state, server.state);
  }
});

test('campi server-owned: il backup non sovrascrive intervalli, avvisi e versione token', () => {
  const backupState = {
    profile: { name: 'Atleta' },
    intervals: { activities: [{ id: 'vecchia' }], events: [{ id: 'vecchio' }] },
    trainingAlerts: { weeklyRecap: { status: 'sent' }, deliveries: [] },
    syncMeta: { intervals: { failures: 9 } },
    preferences: { units: 'metric', mcpTokenVersion: 1, trainingAlerts: { weeklyRecap: true, hardWorkoutReminder: true, lowReadiness: false } }
  };
  const check = validateBackupState(backupState, current);
  assert.equal(check.ok, true);
  assert.equal(check.state.intervals, current.intervals);
  assert.equal(check.state.trainingAlerts, current.trainingAlerts);
  assert.equal(check.state.syncMeta, current.syncMeta);
  assert.equal(check.state.preferences.mcpTokenVersion, 4);
  assert.equal(check.state.preferences.trainingAlerts.push, true, 'consenso push conservato se il backup non lo dichiara');
  assert.equal(check.state.profile.name, 'Atleta');
  const explicit = validateBackupState({ preferences: { trainingAlerts: { push: false } } }, current);
  assert.equal(explicit.state.preferences.trainingAlerts.push, false);
});

test('riepilogo backup: profilo, attività, piano e note', () => {
  const state = {
    profile: { name: 'Siviglino' },
    intervals: { activities: [{ id: 'a' }, { id: 'b' }], events: [{ id: 'e' }] },
    workouts: [{ id: 'w1' }, { id: 'w2' }],
    analyses: [{ activityId: 'a' }]
  };
  const summary = backupSummary(state, { analysisNotes: { a: 'x' }, weekNotes: { '2026-12-14': 'y', '2026-12-07': 'z' } });
  assert.deepEqual(summary, { profile: 'Siviglino', activities: 2, analyses: 1, plan: 2, events: 1, notes: 3 });
  assert.deepEqual(backupSummary({}), { profile: 'Senza nome', activities: 0, analyses: 0, plan: 0, events: 0, notes: 0 });
});
