import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  TODAY_CARDS,
  TODAY_CARDS_PREF_KEY,
  TODAY_CARDS_STORAGE_KEY,
  accountTodayCards,
  defaultTodayCards,
  moveTodayCard,
  normalizeTodayCards,
  parseTodayCards,
  readTodayCards,
  serializeTodayCards,
  toggleTodayCard,
  visibleTodayCards,
  withAccountTodayCards,
  writeTodayCards
} from '../web/src/today-cards.mjs';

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

const IDS = ['readiness', 'weather', 'events', 'load', 'nutrition', 'activities'];

test('sei card della giornata con etichette italiane e ordine predefinito', () => {
  assert.deepEqual(TODAY_CARDS.map((card) => card.id), IDS);
  assert.deepEqual(TODAY_CARDS.map((card) => card.label), [
    'Readiness e forma',
    'Meteo',
    'Eventi di oggi',
    'Carico 7 giorni',
    'Bilancio nutrizionale',
    'Attività recenti'
  ]);
  for (const card of TODAY_CARDS) {
    assert.ok(card.description.length > 0);
  }
  const first = defaultTodayCards();
  const second = defaultTodayCards();
  assert.deepEqual(first, { order: IDS, hidden: [] });
  first.order.reverse();
  first.hidden.push('weather');
  assert.deepEqual(second, { order: IDS, hidden: [] }, 'le copie predefinite sono indipendenti');
});

test('normalizzazione: id sconosciuti scartati, duplicati rimossi, mancanti completati senza mutare l’input', () => {
  assert.deepEqual(normalizeTodayCards(null), defaultTodayCards());
  assert.deepEqual(normalizeTodayCards('x'), defaultTodayCards());
  const input = {
    order: ['activities', 'sconosciuta', 'weather', 'activities'],
    hidden: ['events', 'events', 'ignota', 3]
  };
  const snapshot = JSON.stringify(input);
  const clean = normalizeTodayCards(input);
  assert.equal(JSON.stringify(input), snapshot);
  assert.deepEqual(clean.order, ['activities', 'weather', 'readiness', 'events', 'load', 'nutrition']);
  assert.deepEqual(clean.hidden, ['events']);
  assert.deepEqual(normalizeTodayCards({ order: [], hidden: [] }).order, IDS);
});

test('salvataggio sul dispositivo: JSON valido, corrotto, assente o storage non disponibile', () => {
  const storage = memoryStorage();
  assert.deepEqual(readTodayCards(storage), defaultTodayCards());
  const custom = { order: ['activities', 'readiness', 'weather', 'events', 'load', 'nutrition'], hidden: ['weather'] };
  assert.equal(writeTodayCards(storage, custom), true);
  assert.equal(storage.getItem(TODAY_CARDS_STORAGE_KEY), serializeTodayCards(custom));
  assert.deepEqual(readTodayCards(storage), custom);
  storage.setItem(TODAY_CARDS_STORAGE_KEY, '{rotto');
  assert.deepEqual(readTodayCards(storage), defaultTodayCards());
  storage.setItem(TODAY_CARDS_STORAGE_KEY, JSON.stringify({ order: ['weather'], hidden: ['readiness'] }));
  const partial = readTodayCards(storage);
  assert.equal(partial.order[0], 'weather');
  assert.equal(partial.order.length, 6);
  assert.deepEqual(partial.hidden, ['readiness']);
  assert.deepEqual(parseTodayCards(''), defaultTodayCards());
  assert.deepEqual(readTodayCards(null), defaultTodayCards());
  assert.equal(writeTodayCards(null, custom), false);
  const broken = {
    getItem() { throw new Error('negato'); },
    setItem() { throw new Error('negato'); }
  };
  assert.deepEqual(readTodayCards(broken), defaultTodayCards());
  assert.equal(writeTodayCards(broken, custom), false);
});

test('mostrare/nascondere e riordinare: visibili in ordine, bordi e nessuna mutazione', () => {
  const base = defaultTodayCards();
  const hidden = toggleTodayCard(base, 'weather');
  assert.deepEqual(base.hidden, [], 'la configurazione di partenza non cambia');
  assert.deepEqual(hidden.hidden, ['weather']);
  assert.deepEqual(visibleTodayCards(hidden), ['readiness', 'events', 'load', 'nutrition', 'activities']);
  assert.deepEqual(toggleTodayCard(hidden, 'weather').hidden, []);
  assert.deepEqual(toggleTodayCard(hidden, 'ignota').hidden, ['weather']);
  assert.deepEqual(visibleTodayCards(toggleTodayCard(base, 'readiness')).includes('readiness'), false);
  const allHidden = { order: base.order, hidden: [...IDS] };
  assert.deepEqual(visibleTodayCards(allHidden), []);

  const moved = moveTodayCard(base, 'readiness', 1);
  assert.deepEqual(base.order, IDS, 'l’ordine di partenza non cambia');
  assert.deepEqual(moved.order, ['weather', 'readiness', 'events', 'load', 'nutrition', 'activities']);
  assert.deepEqual(moveTodayCard(base, 'readiness', -1).order, IDS);
  assert.deepEqual(moveTodayCard(base, 'activities', 1).order, IDS);
  assert.deepEqual(moveTodayCard(base, 'activities', -1).order, ['readiness', 'weather', 'events', 'load', 'activities', 'nutrition']);
  assert.deepEqual(moveTodayCard(base, 'ignota', 1).order, IDS);
  assert.deepEqual(moveTodayCard(base, 'readiness', 0).order, IDS);
  assert.deepEqual(moveTodayCard(base, 'weather', 'down').order, ['readiness', 'events', 'weather', 'load', 'nutrition', 'activities']);
  const hiddenMove = moveTodayCard(hidden, 'weather', 1);
  assert.deepEqual(hiddenMove.order, ['readiness', 'events', 'weather', 'load', 'nutrition', 'activities']);
  assert.deepEqual(hiddenMove.hidden, ['weather']);
});

test('stato account: legge solo una disposizione presente e valida', () => {
  assert.equal(accountTodayCards({}), null);
  assert.equal(accountTodayCards(null), null);
  assert.equal(accountTodayCards({ preferences: {} }), null);
  assert.equal(accountTodayCards({ preferences: { todayCards: null } }), null);
  assert.equal(accountTodayCards({ preferences: { todayCards: 'x' } }), null);
  assert.equal(accountTodayCards({ preferences: { todayCards: [] } }), null);
  assert.equal(accountTodayCards({ preferences: { todayCards: {} } }), null);
  const partial = accountTodayCards({ preferences: { todayCards: { order: ['activities'], hidden: ['weather', 'ignota'] } } });
  assert.equal(partial.order[0], 'activities');
  assert.equal(partial.order.length, 6);
  assert.deepEqual(partial.hidden, ['weather']);
  assert.deepEqual(accountTodayCards({ preferences: { [TODAY_CARDS_PREF_KEY]: { order: IDS, hidden: [] } } }), { order: IDS, hidden: [] });
});

test('copia dello stato per il salvataggio sull’account: tocca solo preferences.todayCards', () => {
  const state = {
    profile: { name: 'Atleta' },
    diet: { goal: 'performance' },
    nutrition: { '2026-12-25': { meals: [] } },
    intervals: { activities: [] },
    preferences: { units: 'metric', weeklySessionGoal: 5, mcpTokenVersion: 3, trainingAlerts: { weeklyRecap: true }, altro: 'resta' }
  };
  const snapshot = JSON.stringify(state);
  const cards = { order: ['activities', 'weather', 'events', 'load', 'nutrition', 'readiness'], hidden: ['weather'] };
  const next = withAccountTodayCards(state, cards);
  assert.equal(JSON.stringify(state), snapshot);
  assert.notEqual(next, state);
  assert.notEqual(next.preferences, state.preferences);
  assert.deepEqual(next.profile, state.profile);
  assert.deepEqual(next.diet, state.diet);
  assert.deepEqual(next.nutrition, state.nutrition);
  assert.deepEqual(next.intervals, state.intervals);
  assert.deepEqual(next.preferences.trainingAlerts, state.preferences.trainingAlerts);
  assert.equal(next.preferences.units, 'metric');
  assert.equal(next.preferences.weeklySessionGoal, 5);
  assert.equal(next.preferences.mcpTokenVersion, 3);
  assert.equal(next.preferences.altro, 'resta');
  assert.deepEqual(next.preferences.todayCards, normalizeTodayCards(cards));
  assert.deepEqual(next.preferences.todayCards.hidden, ['weather']);
  const created = withAccountTodayCards({ profile: { name: 'B' } }, cards);
  assert.deepEqual(created.profile, { name: 'B' });
  assert.deepEqual(created.preferences.todayCards, normalizeTodayCards(cards));
  const bad = withAccountTodayCards({ preferences: { units: 'metric' } }, { order: ['weather', 'x'], hidden: ['bogus'] });
  assert.deepEqual(bad.preferences.todayCards, normalizeTodayCards({ order: ['weather', 'x'], hidden: ['bogus'] }));
  assert.equal(bad.preferences.units, 'metric');
  assert.deepEqual(withAccountTodayCards(null, cards).preferences.todayCards, normalizeTodayCards(cards));
});

test('Oggi: pulsante Modifica, pannello con interruttori e frecce, ripristino e salvataggio locale', () => {
  const app = read('web/src/App.tsx');
  const css = read('web/src/styles.css');
  assert.match(app, /import \{ TODAY_CARDS, accountTodayCards, defaultTodayCards, moveTodayCard, normalizeTodayCards, readTodayCards, serializeTodayCards, toggleTodayCard, visibleTodayCards, withAccountTodayCards, writeTodayCards \} from '\.\/today-cards\.mjs'/);
  assert.match(app, /const \[cardPrefs, setCardPrefs\] = useState<Any>\(\(\) => \{/);
  assert.match(app, /const fromAccount = accountTodayCards\(state\);/);
  assert.match(app, /return fromAccount \|\| readTodayCards\(localStorageOrNull\(\)\);/);
  assert.match(app, /const accountLayoutLoaded = useRef\(false\);/);
  assert.match(app, /if \(accountLayoutLoaded\.current\) return;/);
  assert.match(app, /serializeTodayCards\(current\) === serializeTodayCards\(fromAccount\) \? current : fromAccount/);
  assert.match(app, /const \[customizing, setCustomizing\] = useState\(false\)/);
  assert.match(app, /const visibleIds = visibleTodayCards\(prefs\)/);
  assert.match(app, /writeTodayCards\(localStorageOrNull\(\), clean\)/);
  assert.match(app, /writeTodayCards\(localStorageOrNull\(\), fromAccount\)/);
  assert.match(app, /const savedOnAccount = !!accountCards && serializeTodayCards\(accountCards\) === serializeTodayCards\(prefs\);/);
  assert.match(app, /toggleTodayCard\(cardPrefs, id\)/);
  assert.match(app, /moveTodayCard\(cardPrefs, id, direction\)/);
  assert.match(app, /defaultTodayCards\(\)/);
  assert.match(app, /async function saveCardsOnAccount\(\)/);
  assert.match(app, /await save\(withAccountTodayCards\(state, cardPrefs\)\)/);
  assert.match(app, /Disposizione salvata sull’account/);
  assert.match(app, /today-account-sync/);
  assert.match(app, /Salva sull’account/);
  assert.match(app, /Salvata sull’account/);
  assert.match(app, /Sincronizzata con il tuo account su tutti i dispositivi\./);
  assert.match(app, /Per ora è salvata solo su questo dispositivo\./);
  assert.match(app, /disabled=\{savingCards \|\| savedOnAccount\}/);

  assert.match(app, /today-customize-trigger/);
  assert.match(app, /aria-expanded=\{customizing\}/);
  assert.match(app, /aria-controls="today-customize-panel"/);
  assert.match(app, /\{customizing \? 'Fine' : 'Modifica'\}/);
  assert.match(app, /id="today-customize-panel"/);
  assert.match(app, /Ripristina predefinite/);
  assert.match(app, /role="switch" aria-checked=\{visible\}/);
  assert.match(app, /Mostra o nascondi \$\{meta\.label\}/);
  assert.match(app, /aria-label=\{`Sposta \$\{meta\.label\} su`\}/);
  assert.match(app, /aria-label=\{`Sposta \$\{meta\.label\} giù`\}/);
  assert.match(app, /disabled=\{index === 0\}/);
  assert.match(app, /disabled=\{index === prefs\.order\.length - 1\}/);
  assert.match(app, /today-switch-state/);
  assert.match(app, /today-card-slot today-card-slot-\$\{id\}/);
  assert.match(app, /Nessuna card visibile\. Usa Modifica per mostrarne una\./);

  for (const text of ['Pronto', 'Forma e peso', 'Oggi in programma', 'Carico settimana', 'Bilancio energetico', 'Ultime attività']) {
    assert.ok(app.includes(text), `contenuto della card presente: ${text}`);
  }
  assert.match(app, /weather: <WeatherCard state=\{state\} save=\{save\} toast=\{toast\} \/>/);
  assert.match(app, /events: \(/);
  assert.match(app, /load: \(/);
  assert.match(app, /nutrition: \(/);
  assert.match(app, /activities: \(/);

  assert.match(css, /\.today-head-top \{/);
  assert.match(css, /\.today-customize \{/);
  assert.match(css, /\.today-customize-row \{/);
  assert.match(css, /\.today-switch \{/);
  assert.match(css, /\.today-switch\.active \.today-switch-track \{/);
  assert.match(css, /\.today-order \.btn \{/);
  assert.match(css, /\.today-card-slot \{/);
  assert.match(css, /\.today-card-stack \{/);
  assert.match(css, /\.today-account-sync \{/);
  assert.match(css, /@media \(max-width: 430px\) \{\s*\.today-account-sync \.btn \{ width: 100%; \}/);
  assert.match(css, /@media \(max-width: 430px\) \{\s*\.today-customize-row \{/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.today-switch-track > span \{ transition: none !important; \}/);
});
