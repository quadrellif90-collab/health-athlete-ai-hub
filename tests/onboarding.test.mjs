import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ONBOARDING_HIDDEN_KEY,
  ONBOARDING_STEPS,
  buildOnboarding,
  hasConnectedSource,
  hasFirstLog,
  hasWeeklySessionGoal,
  isAthleteProfileComplete,
  readOnboardingHidden,
  writeOnboardingHidden
} from '../web/src/onboarding.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function memoryStorage() {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); }
  };
}

const completeProfile = {
  profile: { sex: 'F', birthYear: 1990, heightCm: 170, weightKg: 62 },
  preferences: {},
  intervals: { activities: [], wellness: [] },
  body: { measurements: [] },
  strength: []
};

test('preferenza Primi passi nascosti: lettura, scrittura, ripristino e storage non disponibile', () => {
  const storage = memoryStorage();
  assert.equal(readOnboardingHidden(storage), false);
  assert.equal(writeOnboardingHidden(storage, true), true);
  assert.equal(storage.getItem(ONBOARDING_HIDDEN_KEY), '1');
  assert.equal(readOnboardingHidden(storage), true);
  assert.equal(writeOnboardingHidden(storage, false), true);
  assert.equal(storage.getItem(ONBOARDING_HIDDEN_KEY), null);
  assert.equal(readOnboardingHidden(storage), false);
  storage.setItem(ONBOARDING_HIDDEN_KEY, 'true');
  assert.equal(readOnboardingHidden(storage), true);
  storage.setItem(ONBOARDING_HIDDEN_KEY, 'no');
  assert.equal(readOnboardingHidden(storage), false);
  assert.equal(readOnboardingHidden(null), false);
  assert.equal(writeOnboardingHidden(null, true), false);
  const broken = {
    getItem() { throw new Error('negato'); },
    setItem() { throw new Error('negato'); },
    removeItem() { throw new Error('negato'); }
  };
  assert.equal(readOnboardingHidden(broken), false);
  assert.equal(writeOnboardingHidden(broken, true), false);
});

test('quattro passi di avvio in ordine, ognuno con azione e destinazione', () => {
  assert.deepEqual(ONBOARDING_STEPS.map((step) => step.id), ['source', 'profile', 'sessionGoal', 'firstLog']);
  assert.deepEqual(ONBOARDING_STEPS.map((step) => step.target), ['integrations', 'profile', 'sessionGoal', 'firstLog']);
  for (const step of ONBOARDING_STEPS) {
    assert.ok(step.title.length > 0);
    assert.ok(step.description.length > 0);
    assert.ok(step.actionLabel.length > 0);
  }
  assert.ok(ONBOARDING_STEPS.some((step) => /Intervals\.icu/.test(step.title)));
  assert.ok(ONBOARDING_STEPS.some((step) => /profilo atleta/i.test(step.title)));
  assert.ok(ONBOARDING_STEPS.some((step) => /obiettivo settimanale/i.test(step.title)));
  assert.ok(ONBOARDING_STEPS.some((step) => /allenamento o peso/i.test(step.title)));
});

test('sorgente collegata: connessione attiva vera, disconnessa o assente falsa', () => {
  assert.equal(hasConnectedSource(null), false);
  assert.equal(hasConnectedSource({}), false);
  assert.equal(hasConnectedSource({ connections: [] }), false);
  assert.equal(hasConnectedSource({ connections: [{ provider: 'intervals', status: 'connected' }] }), true);
  assert.equal(hasConnectedSource({ connections: [{ provider: 'mcp:garmin', status: 'error' }] }), true);
  assert.equal(hasConnectedSource({ connections: [{ provider: 'intervals', status: 'disconnected' }] }), false);
  assert.equal(hasConnectedSource({ connections: [{ status: 'ok' }] }), true);
  assert.equal(hasConnectedSource({ connections: [null, 'x'] }), false);
});

test('profilo atleta completo: sesso, anno, altezza e peso da wellness, misure o profilo', () => {
  assert.equal(isAthleteProfileComplete({}), false);
  assert.equal(isAthleteProfileComplete({ profile: { sex: 'M', birthYear: 1990, heightCm: 180 }, intervals: { wellness: [{ date: '2026-12-01', weightKg: 75 }] } }), true);
  assert.equal(isAthleteProfileComplete({ profile: { sex: 'F', birthYear: 1990, heightCm: 170 }, body: { measurements: [{ date: '2026-12-01', weightKg: 62 }] } }), true);
  assert.equal(isAthleteProfileComplete(completeProfile), true);
  assert.equal(isAthleteProfileComplete({ ...completeProfile, profile: { ...completeProfile.profile, sex: 'X' } }), false);
  assert.equal(isAthleteProfileComplete({ ...completeProfile, profile: { ...completeProfile.profile, sex: null } }), false);
  assert.equal(isAthleteProfileComplete({ ...completeProfile, profile: { ...completeProfile.profile, birthYear: 0 } }), false);
  assert.equal(isAthleteProfileComplete({ ...completeProfile, profile: { ...completeProfile.profile, heightCm: 0 } }), false);
  assert.equal(isAthleteProfileComplete({ profile: { sex: 'M', birthYear: 1990, heightCm: 180 }, intervals: { wellness: [{ date: '2026-12-01', weightKg: 0 }] } }), false);
  assert.equal(isAthleteProfileComplete({ profile: { sex: 'M', birthYear: 1990, heightCm: 180, weightKg: -5 } }), false);
  const latestWins = {
    profile: { sex: 'M', birthYear: 1990, heightCm: 180 },
    intervals: { wellness: [{ date: '2026-12-05', weightKg: null }] },
    body: { measurements: [{ date: '2026-12-01', weightKg: 75 }, { date: '2026-12-03' }] }
  };
  assert.equal(isAthleteProfileComplete(latestWins), true);
});

test('obiettivo settimanale di sessioni valido solo intero tra 1 e 21', () => {
  assert.equal(hasWeeklySessionGoal({}), false);
  assert.equal(hasWeeklySessionGoal({ preferences: { weeklySessionGoal: null } }), false);
  assert.equal(hasWeeklySessionGoal({ preferences: { weeklySessionGoal: 0 } }), false);
  assert.equal(hasWeeklySessionGoal({ preferences: { weeklySessionGoal: 1 } }), true);
  assert.equal(hasWeeklySessionGoal({ preferences: { weeklySessionGoal: 21 } }), true);
  assert.equal(hasWeeklySessionGoal({ preferences: { weeklySessionGoal: 22 } }), false);
  assert.equal(hasWeeklySessionGoal({ preferences: { weeklySessionGoal: 4.5 } }), false);
  assert.equal(hasWeeklySessionGoal({ preferences: { weeklySessionGoal: '5' } }), false);
});

test('primo allenamento o peso: attività, forza, misura manuale o peso wellness', () => {
  assert.equal(hasFirstLog({}), false);
  assert.equal(hasFirstLog({ intervals: { activities: [], wellness: [{ date: '2026-12-01' }] }, body: { measurements: [] }, strength: [] }), false);
  assert.equal(hasFirstLog({ intervals: { activities: [{ id: 'a1' }] } }), true);
  assert.equal(hasFirstLog({ body: { measurements: [{ id: 'm1' }] } }), true);
  assert.equal(hasFirstLog({ strength: [{ id: 's1' }] }), true);
  assert.equal(hasFirstLog({ intervals: { wellness: [{ date: '2026-12-01', weightKg: 75 }] } }), true);
  assert.equal(hasFirstLog({ intervals: { wellness: [{ date: '2026-12-01', weightKg: 0 }] } }), false);
});

test('progresso reale: conteggio, percentuale, passi mancanti e nessuna mutazione', () => {
  const empty = buildOnboarding();
  assert.equal(empty.total, 4);
  assert.equal(empty.completed, 0);
  assert.equal(empty.percent, 0);
  assert.equal(empty.allDone, false);
  assert.deepEqual(empty.pending.map((step) => step.id), ['source', 'profile', 'sessionGoal', 'firstLog']);

  const partialInput = {
    state: { ...completeProfile, preferences: {} },
    me: { connections: [{ provider: 'intervals', status: 'connected' }] }
  };
  const snapshot = JSON.stringify(partialInput);
  const partial = buildOnboarding(partialInput);
  assert.equal(JSON.stringify(partialInput), snapshot);
  assert.equal(partial.completed, 2);
  assert.equal(partial.percent, 50);
  assert.equal(partial.allDone, false);
  assert.deepEqual(partial.pending.map((step) => step.id), ['sessionGoal', 'firstLog']);
  assert.deepEqual(partial.steps.map((step) => step.done), [true, true, false, false]);

  const done = buildOnboarding({
    state: {
      ...completeProfile,
      preferences: { weeklySessionGoal: 4 },
      intervals: { activities: [{ id: 'a1' }], wellness: [] }
    },
    me: { connections: [{ provider: 'intervals', status: 'connected' }] }
  });
  assert.equal(done.completed, 4);
  assert.equal(done.percent, 100);
  assert.equal(done.allDone, true);
  assert.deepEqual(done.pending, []);
});

test('interfaccia Primi passi e stati vuoti: collegamenti, accessibilità e stili', () => {
  const app = read('web/src/App.tsx');
  const ui = read('web/src/onboarding-ui.tsx');
  const css = read('web/src/styles.css');

  assert.match(app, /import \{ EmptyState, FirstStepsCard \} from '\.\/onboarding-ui'/);
  assert.match(app, /<FirstStepsCard state=\{state\} me=\{me\} onAction=\{onAction\}/);
  assert.match(app, /function openOnboardingAction\(target: string\)/);
  assert.match(app, /openProfileSection\('connect'\)/);
  assert.match(app, /trainingSection: 'revisione'/);
  assert.match(app, /searchKey\('action', 'add-weight'\)/);
  assert.ok((app.match(/<EmptyState/g) || []).length >= 4);
  assert.match(app, /onAction=\{onGoConnect\}/);
  assert.match(ui, /export function FirstStepsCard/);
  assert.match(ui, /export function EmptyState/);
  assert.match(ui, /role="progressbar"/);
  assert.match(ui, /aria-valuemin=\{0\}/);
  assert.match(ui, /aria-valuemax=\{summary\.total\}/);
  assert.match(ui, /aria-valuenow=\{summary\.completed\}/);
  assert.match(ui, /Nascondi Primi passi/);
  assert.match(ui, /Ripristina Primi passi/);
  assert.match(ui, /readOnboardingHidden\(deviceStorage\(\)\)/);
  assert.match(ui, /writeOnboardingHidden\(deviceStorage\(\), true\)/);
  assert.match(ui, /writeOnboardingHidden\(deviceStorage\(\), false\)/);
  assert.match(ui, /type="button"/);
  assert.match(css, /\.onboarding-card \{/);
  assert.match(css, /\.onboarding-step \{/);
  assert.match(css, /\.onboarding-restore \{/);
  assert.match(css, /\.empty-state \{/);
  assert.match(css, /@media \(max-width: 430px\) \{\s*\.onboarding-step \{/);
});
