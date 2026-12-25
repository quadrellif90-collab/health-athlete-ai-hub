/**
 * Ricerca globale della plancia: sezioni, azioni rapide e dati già caricati
 * nello stato utente (libreria sedute, ricette, attività recenti, alimenti).
 * Modulo puro: nessuna chiamata al server e nessun accesso al DOM.
 */

import { NAV_ITEMS, PROFILE_SECTIONS } from './nav.mjs';
import { dateIt, fmt, sportTypeLabel } from './views-format.mjs';

export const SEARCH_GROUP_ORDER = ['sections', 'actions', 'workouts', 'recipes', 'activities', 'foods'];
export const SEARCH_GROUP_LABELS = {
  sections: 'Sezioni',
  actions: 'Azioni rapide',
  workouts: 'Allenamenti della libreria',
  recipes: 'Ricette',
  activities: 'Attività recenti',
  foods: 'Alimenti della libreria'
};
export const MAX_RESULTS_PER_GROUP = 6;

const firstId = (...values) => {
  for (const value of values) {
    if (value !== null && value !== undefined && String(value).trim()) return String(value).trim();
  }
  return '';
};

/** Identificativi stabili per collegare un risultato all'elemento nella vista. */
export function workoutTargetId(workout) { return firstId(workout?.id, workout?.name); }
export function recipeTargetId(recipe) { return firstId(recipe?.id, recipe?.name); }
export function activityTargetId(activity) {
  return firstId(activity?.id, activity?.activityId, `${activity?.date || ''}-${activity?.name || ''}`);
}
export function foodTargetId(food) { return firstId(food?.id, food?.name); }
export function searchKey(kind, id) { return `${kind}:${String(id ?? '')}`; }

/** Testo normalizzato per confronti senza accenti né maiuscole. */
export function normalizeSearchText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const TAB_META = {
  today: 'Plancia di oggi',
  training: 'Allenamento · carichi, sedute e analisi',
  nutrition: 'Nutrizione · piano, diario e ricette',
  body: 'Corpo · peso, misure e recupero',
  profile: 'Profilo · coach, integrazioni, squadra, aspetto'
};
const TAB_KEYWORDS = {
  today: 'oggi home plancia readiness sonno meteo',
  training: 'allenamento workout sedute calendario analisi',
  nutrition: 'nutrizione cibo dieta diario alimenti pasti',
  body: 'corpo peso misure recupero profilo atleta',
  profile: 'profilo account coach integrazioni squadra aspetto'
};
const PROFILE_KEYWORDS = {
  coach: 'coach ai chat provider inviti consensi',
  connect: 'integrazioni intervals mcp connessioni sync avvisi email push dati backup export',
  team: 'squadra team inviti roster ruoli codice',
  appearance: 'aspetto tema chiaro scuro automatico densita compatta'
};
const TRAINING_SUBTABS = [
  ['settimana', 'Settimana', 'Allenamento · piano contro fatto', 'settimana piano fatto eventi calendario'],
  ['revisione', 'Revisione', 'Allenamento · revisione settimanale', 'revisione settimana note'],
  ['archivio', 'Archivio', 'Allenamento · archivio delle settimane', 'archivio settimane storico'],
  ['builder', 'Builder', 'Allenamento · builder delle sedute', 'builder seduta nuova workout crea'],
  ['analisi', 'Analisi', 'Allenamento · analisi degli stream', 'analisi stream potenza frequenza passo'],
  ['forza', 'Forza', 'Allenamento · forza e palestra', 'forza palestra serie ripetizioni'],
  ['board', 'Gare e gear', 'Allenamento · gare e attrezzatura', 'gare gear bici scarpe manutenzione']
];
const NUTRITION_SUBTABS = [
  ['piano', 'Piano e gara', 'Nutrizione · piano pasti e gara', 'piano gara fueling carboidrati'],
  ['diario', 'Diario', 'Nutrizione · diario alimentare', 'diario pasti acqua kcal macro'],
  ['ricette', 'Ricette e pasti', 'Nutrizione · ricette e pasti salvati', 'ricette pasti salvati ingredienti']
];

const routeFields = {
  profileSection: 'hub',
  trainingSection: '',
  trainingSubtab: '',
  nutritionSubtab: '',
  month: ''
};

const SECTION_RESULTS = [
  ...NAV_ITEMS.map((item) => ({
    ...routeFields,
    uid: `section:${item.id}`,
    group: 'sections',
    kind: 'section',
    label: item.label,
    meta: TAB_META[item.id] || 'Sezione',
    words: `${item.label} ${TAB_KEYWORDS[item.id] || ''}`,
    tab: item.id,
    primary: true
  })),
  ...PROFILE_SECTIONS.map((section) => ({
    ...routeFields,
    uid: `section:profile-${section.id}`,
    group: 'sections',
    kind: 'section',
    label: section.label,
    meta: `Profilo · ${section.hint}`,
    words: `${section.label} ${section.hint} ${PROFILE_KEYWORDS[section.id] || ''} profilo`,
    tab: 'profile',
    profileSection: section.id,
    primary: true
  })),
  ...TRAINING_SUBTABS.map(([id, label, meta, words]) => ({
    ...routeFields,
    uid: `section:training-${id}`,
    group: 'sections',
    kind: 'section',
    label,
    meta,
    words: `${label} ${meta} ${words} allenamento`,
    tab: 'training',
    trainingSection: id === 'revisione' ? 'revisione' : '',
    trainingSubtab: id === 'revisione' ? '' : id,
    primary: false
  })),
  ...NUTRITION_SUBTABS.map(([id, label, meta, words]) => ({
    ...routeFields,
    uid: `section:nutrition-${id}`,
    group: 'sections',
    kind: 'section',
    label,
    meta,
    words: `${label} ${meta} ${words} nutrizione`,
    tab: 'nutrition',
    nutritionSubtab: id,
    primary: false
  }))
];

const ACTION_RESULTS = [
  {
    ...routeFields,
    uid: 'action:new-workout',
    group: 'actions',
    kind: 'action',
    action: 'new-workout',
    label: 'Nuova seduta',
    meta: 'Allenamento → Builder · crea una seduta',
    words: 'nuova seduta crea allenamento workout builder',
    tab: 'training',
    trainingSubtab: 'builder',
    highlightKey: searchKey('action', 'new-workout'),
    primary: true
  },
  {
    ...routeFields,
    uid: 'action:add-weight',
    group: 'actions',
    kind: 'action',
    action: 'add-weight',
    label: 'Aggiungi peso',
    meta: 'Corpo → Aggiungi misura',
    words: 'aggiungi peso misura kg corpo',
    tab: 'body',
    highlightKey: searchKey('action', 'add-weight'),
    primary: true
  },
  {
    ...routeFields,
    uid: 'action:sync',
    group: 'actions',
    kind: 'action',
    action: 'sync',
    label: 'Sincronizza',
    meta: 'Profilo → Integrazioni · Intervals.icu e server MCP',
    words: 'sincronizza sync intervals icus aggiorna connessioni',
    tab: 'profile',
    profileSection: 'connect',
    highlightKey: searchKey('action', 'sync'),
    primary: true
  },
  {
    ...routeFields,
    uid: 'action:test-email',
    group: 'actions',
    kind: 'action',
    action: 'test-email',
    label: 'Invia email di prova',
    meta: 'Profilo → Integrazioni · avvisi email',
    words: 'invia email prova avvisi resend test',
    tab: 'profile',
    profileSection: 'connect',
    highlightKey: searchKey('action', 'test-email'),
    primary: true
  }
];

/** Costruisce l'indice di ricerca dai soli dati già presenti nello stato. */
export function buildSearchSources(state) {
  const safe = state && typeof state === 'object' ? state : {};
  const workouts = (Array.isArray(safe.workouts) ? safe.workouts : [])
    .map((workout, index) => {
      const id = workoutTargetId(workout);
      if (!id) return null;
      const name = String(workout?.name || 'Seduta').trim() || 'Seduta';
      const type = sportTypeLabel(workout?.type || workout?.sportGroup || '') || 'Allenamento';
      const steps = Array.isArray(workout?.steps) ? workout.steps : [];
      const stepWords = steps.map((step) => `${step?.label || ''} ${step?.note || ''}`).join(' ');
      return {
        ...routeFields,
        uid: `workout:${id}:${index}`,
        group: 'workouts',
        kind: 'workout',
        label: name,
        meta: `Libreria sedute · ${type}${workout?.minutes != null ? ` · ${fmt(workout.minutes)}′` : ''}${workout?.load != null ? ` · carico ${fmt(workout.load)}` : ''}`,
        words: `${name} ${type} ${workout?.sportGroup || ''} ${stepWords} allenamento seduta libreria`,
        tab: 'training',
        trainingSubtab: 'builder',
        highlightKey: searchKey('workout', id)
      };
    })
    .filter(Boolean);
  const recipes = (Array.isArray(safe.recipes) ? safe.recipes : [])
    .map((recipe, index) => {
      const id = recipeTargetId(recipe);
      if (!id) return null;
      const name = String(recipe?.name || 'Ricetta').trim() || 'Ricetta';
      const ingredients = Array.isArray(recipe?.ingredients) ? recipe.ingredients : [];
      const ingredientWords = ingredients.map((item) => String(item?.name || '')).join(' ');
      return {
        ...routeFields,
        uid: `recipe:${id}:${index}`,
        group: 'recipes',
        kind: 'recipe',
        label: name,
        meta: `Ricetta · ${ingredients.length} ${ingredients.length === 1 ? 'ingrediente' : 'ingredienti'}${recipe?.servings ? ` · ${fmt(recipe.servings)} ${Number(recipe.servings) === 1 ? 'porzione' : 'porzioni'}` : ''}`,
        words: `${name} ${ingredientWords} ricetta ricette`,
        tab: 'nutrition',
        nutritionSubtab: 'ricette',
        highlightKey: searchKey('recipe', id)
      };
    })
    .filter(Boolean);
  const foods = (Array.isArray(safe.foods) ? safe.foods : [])
    .map((food, index) => {
      const id = foodTargetId(food);
      if (!id) return null;
      const name = String(food?.name || 'Alimento').trim() || 'Alimento';
      const brand = food?.brand ? String(food.brand) : '';
      const kcal = food?.kcal != null ? `${fmt(food.kcal)} kcal` : '';
      return {
        ...routeFields,
        uid: `food:${id}:${index}`,
        group: 'foods',
        kind: 'food',
        label: name,
        meta: `Libreria alimenti${brand ? ` · ${brand}` : ''}${kcal ? ` · ${kcal} per 100 g` : ''}`,
        words: `${name} ${brand} alimento cibo libreria`,
        tab: 'nutrition',
        nutritionSubtab: 'ricette',
        highlightKey: searchKey('food', id)
      };
    })
    .filter(Boolean);
  const activitiesSource = Array.isArray(safe.intervals?.activities) ? safe.intervals.activities : [];
  const activities = [...activitiesSource]
    .sort((a, b) => String(b?.date || '').localeCompare(String(a?.date || '')))
    .slice(0, 12)
    .map((activity, index) => {
      const id = activityTargetId(activity);
      if (!id) return null;
      const name = String(activity?.name || 'Attività').trim() || 'Attività';
      const sport = activity?.sportGroup || activity?.group || '';
      const date = activity?.date ? dateIt(activity.date) : '';
      const minutes = activity?.movingMin != null ? `${fmt(activity.movingMin)} min` : '';
      const distance = activity?.distanceKm != null ? `${fmt(activity.distanceKm, 1)} km` : '';
      return {
        ...routeFields,
        uid: `activity:${id}:${index}`,
        group: 'activities',
        kind: 'activity',
        label: name,
        meta: ['Attività recente', date, sport, minutes, distance].filter(Boolean).join(' · '),
        words: `${name} ${sport} attività recente ${activity?.date || ''}`,
        tab: 'training',
        trainingSubtab: 'settimana',
        highlightKey: searchKey('activity', id)
      };
    })
    .filter(Boolean);
  return { sections: SECTION_RESULTS, actions: ACTION_RESULTS, workouts, recipes, activities, foods };
}

function scoreItem(item, tokens, query) {
  const haystack = normalizeSearchText([item.label, item.meta, item.words].filter(Boolean).join(' '));
  if (!tokens.every((token) => haystack.includes(token))) return -1;
  const label = normalizeSearchText(item.label);
  if (label === query) return 101;
  if (label.startsWith(query)) return 61;
  if (tokens.every((token) => label.includes(token))) return 31;
  if (label.includes(query)) return 11;
  return 1;
}

/** Risultati raggruppati: a vuoto mostra sezioni principali e azioni rapide. */
export function searchGlobal(query, sources) {
  const normalized = normalizeSearchText(query);
  const tokens = normalized.split(' ').filter(Boolean);
  const safeSources = sources && typeof sources === 'object' ? sources : {};
  if (!tokens.length) {
    return [
      { id: 'sections', label: SEARCH_GROUP_LABELS.sections, items: (safeSources.sections || []).filter((item) => item.primary) },
      { id: 'actions', label: SEARCH_GROUP_LABELS.actions, items: safeSources.actions || [] }
    ].filter((group) => group.items.length);
  }
  const groups = [];
  for (const groupId of SEARCH_GROUP_ORDER) {
    const source = Array.isArray(safeSources[groupId]) ? safeSources[groupId] : [];
    const items = source
      .map((item) => ({ item, score: scoreItem(item, tokens, normalized) }))
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label, 'it'))
      .slice(0, MAX_RESULTS_PER_GROUP)
      .map((entry) => entry.item);
    if (items.length) groups.push({ id: groupId, label: SEARCH_GROUP_LABELS[groupId], items });
  }
  return groups;
}
