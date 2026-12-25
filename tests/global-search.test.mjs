import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_RESULTS_PER_GROUP,
  SEARCH_GROUP_LABELS,
  activityTargetId,
  buildSearchSources,
  foodTargetId,
  normalizeSearchText,
  recipeTargetId,
  searchGlobal,
  searchKey,
  workoutTargetId
} from '../web/src/global-search.mjs';

const sampleState = {
  workouts: [
    { id: 'w1', name: 'Soglia 4 × 8', type: 'Ride', minutes: 70, load: 85, steps: [{ label: 'Soglia', note: 'cadenza 90' }] },
    { id: 'w2', name: 'Lungo Z2', type: 'Ride', minutes: 150, load: 90 }
  ],
  recipes: [
    { id: 'r1', name: 'Porridge proteico', servings: 2, ingredients: [{ name: 'Fiocchi d’avena' }, { name: 'Yogurt greco' }] }
  ],
  foods: [
    { id: 'f1', name: 'Pane integrale', kcal: 240 },
    { name: 'Mela', kcal: 52 }
  ],
  intervals: {
    activities: [
      { id: 'a1', date: '2026-12-20', name: 'Giro collinare', sportGroup: 'Bici', movingMin: 120, distanceKm: 60 },
      { id: 'a2', date: '2026-12-24', name: 'Corsa lenta', sportGroup: 'Corsa', movingMin: 40, distanceKm: 7 }
    ]
  }
};

test('normalizzazione del testo senza accenti né maiuscole', () => {
  assert.equal(normalizeSearchText('  Attività   RECENTE  '), 'attivita recente');
  assert.equal(normalizeSearchText('Soglia 4 × 8'), 'soglia 4 × 8');
  assert.equal(normalizeSearchText(null), '');
});

test('identificativi stabili per risultati e chiavi DOM', () => {
  assert.equal(workoutTargetId({ id: 'abc' }), 'abc');
  assert.equal(workoutTargetId({ id: '', name: 'Bozza' }), 'Bozza');
  assert.equal(recipeTargetId({ name: 'Senza id' }), 'Senza id');
  assert.equal(foodTargetId({ name: 'Mela' }), 'Mela');
  assert.equal(activityTargetId({ id: 'x1' }), 'x1');
  assert.equal(activityTargetId({ date: '2026-12-24', name: 'Corsa' }), '2026-12-24-Corsa');
  assert.equal(searchKey('recipe', 'r1'), 'recipe:r1');
});

test('a vuoto mostra solo sezioni principali e azioni rapide', () => {
  const groups = searchGlobal('   ', buildSearchSources(sampleState));
  assert.deepEqual(groups.map((group) => group.id), ['sections', 'actions']);
  assert.deepEqual(groups[0].label, SEARCH_GROUP_LABELS.sections);
  assert.deepEqual(groups[1].label, SEARCH_GROUP_LABELS.actions);
  assert.ok(groups[0].items.some((item) => item.label === 'Oggi'));
  assert.ok(groups[0].items.some((item) => item.label === 'Aspetto'));
  assert.deepEqual(groups[1].items.map((item) => item.label), ['Nuova seduta', 'Aggiungi peso', 'Sincronizza', 'Invia email di prova']);
  assert.ok(!groups[0].items.some((item) => item.label === 'Builder'));
});

test('cerca sezioni, sotto-sezioni e azioni con apertura corretta', () => {
  const sources = buildSearchSources(sampleState);
  const builder = searchGlobal('builder', sources);
  assert.deepEqual(builder.find((group) => group.id === 'sections').items.map((item) => item.label), ['Builder']);
  const builderAction = builder.find((group) => group.id === 'actions').items;
  assert.deepEqual(builderAction.map((item) => item.label), ['Nuova seduta']);
  assert.equal(builder.find((group) => group.id === 'sections').items[0].tab, 'training');
  assert.equal(builder.find((group) => group.id === 'sections').items[0].trainingSubtab, 'builder');
  assert.equal(builderAction[0].highlightKey, 'action:new-workout');
  const revisione = searchGlobal('revisione', sources).flatMap((group) => group.items);
  assert.ok(revisione.some((item) => item.tab === 'training' && item.trainingSection === 'revisione'));
  const basso = searchGlobal('peso', sources).flatMap((group) => group.items);
  assert.ok(basso.some((item) => item.label === 'Aggiungi peso' && item.tab === 'body'));
  const aspetto = searchGlobal('aspetto', sources).flatMap((group) => group.items);
  assert.ok(aspetto.some((item) => item.label === 'Aspetto' && item.profileSection === 'appearance'));
  const email = searchGlobal('email prova', sources).flatMap((group) => group.items);
  assert.ok(email.some((item) => item.highlightKey === 'action:test-email' && item.profileSection === 'connect'));
});

test('cerca nei dati già caricati e collega ogni risultato alla vista esistente', () => {
  const sources = buildSearchSources(sampleState);
  const soglia = searchGlobal('soglia', sources).find((group) => group.id === 'workouts');
  assert.equal(soglia.label, 'Allenamenti della libreria');
  assert.equal(soglia.items[0].label, 'Soglia 4 × 8');
  assert.equal(soglia.items[0].highlightKey, 'workout:w1');
  assert.equal(soglia.items[0].tab, 'training');
  assert.equal(soglia.items[0].trainingSubtab, 'builder');

  const ricette = searchGlobal('avena', sources).find((group) => group.id === 'recipes');
  assert.equal(ricette.items[0].label, 'Porridge proteico');
  assert.equal(ricette.items[0].highlightKey, 'recipe:r1');
  assert.equal(ricette.items[0].tab, 'nutrition');
  assert.equal(ricette.items[0].nutritionSubtab, 'ricette');

  const alimenti = searchGlobal('mela', sources).find((group) => group.id === 'foods');
  assert.equal(alimenti.items[0].label, 'Mela');
  assert.equal(alimenti.items[0].highlightKey, 'food:Mela');
  assert.equal(alimenti.items[0].tab, 'nutrition');

  const attivita = searchGlobal('collinare', sources).find((group) => group.id === 'activities');
  assert.equal(attivita.items[0].label, 'Giro collinare');
  assert.equal(attivita.items[0].highlightKey, 'activity:a1');
  assert.equal(attivita.items[0].tab, 'training');
  assert.equal(attivita.items[0].trainingSubtab, 'settimana');
});

test('ordine dei gruppi, limite per gruppo e nessun risultato', () => {
  const manyFoods = Array.from({ length: 9 }, (_, index) => ({ id: `f${index}`, name: `Alimento ${index}`, kcal: 100 }));
  const sources = buildSearchSources({ foods: manyFoods });
  const groups = searchGlobal('alimento', sources);
  assert.ok(groups.findIndex((group) => group.id === 'sections') < groups.findIndex((group) => group.id === 'foods'));
  const foods = groups.find((group) => group.id === 'foods');
  assert.equal(foods.items.length, MAX_RESULTS_PER_GROUP);
  assert.deepEqual(searchGlobal('nessunrisultatoxyz', sources), []);
  assert.deepEqual(searchGlobal('attivita', buildSearchSources(sampleState)).map((group) => group.id).includes('activities'), true);
});

test('le attività recenti sono ordinate e limitate senza mutare lo stato', () => {
  const activities = Array.from({ length: 14 }, (_, index) => ({ id: `a${index}`, date: `2026-12-${String(index + 1).padStart(2, '0')}`, name: `Attività ${index}` }));
  const state = { intervals: { activities } };
  const sources = buildSearchSources(state);
  assert.equal(sources.activities.length, 12);
  assert.equal(sources.activities[0].highlightKey, 'activity:a13');
  assert.equal(activities[0].id, 'a0');
  assert.equal(state.intervals.activities.length, 14);
});
