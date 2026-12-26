import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MEAL_ORDER, groupDayMeals, mealLabel, DIARY_MEAL_FILTER_ALL, diaryMealFilters, filterDayGroups } from '../web/src/diary-groups.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('pasti del diario: raggruppa per pasto con subtotali e totale giornata', () => {
  const meals = [
    { id: 'p1', meal: 'pranzo', name: 'Pasta', kcal: 280, protein: 10, carbs: 56, fat: 2 },
    { id: 'c1', meal: 'colazione', name: 'Yogurt', kcal: 100, protein: 17, carbs: 6, fat: 0 },
    { id: 's1', meal: 'spuntino', name: 'Mela', kcal: 78, protein: 0, carbs: 20, fat: 0 },
    { id: 'p2', meal: 'pranzo', name: 'Pollo', kcal: 250, protein: 46, carbs: 0, fat: 6 },
    { id: 'm1', meal: 'merenda', name: 'Barretta', kcal: 180, protein: 6, carbs: 24, fat: 7 }
  ];
  const snapshot = JSON.stringify(meals);
  const result = groupDayMeals(meals);
  assert.equal(JSON.stringify(meals), snapshot);
  assert.deepEqual(MEAL_ORDER, ['colazione', 'spuntino', 'pranzo', 'merenda', 'cena']);
  assert.deepEqual(result.groups.map((group) => group.meal), ['colazione', 'spuntino', 'pranzo', 'merenda']);
  assert.deepEqual(result.groups.map((group) => group.label), ['Colazione', 'Spuntino', 'Pranzo', 'Merenda']);
  assert.equal(result.groups.some((group) => group.meal === 'cena'), false);
  const lunch = result.groups.find((group) => group.meal === 'pranzo');
  assert.equal(lunch.items.length, 2);
  assert.deepEqual(lunch.totals, { kcal: 530, protein: 56, carbs: 56, fat: 8 });
  assert.equal(lunch.count, 2);
  assert.deepEqual(result.totals, { kcal: 888, protein: 79, carbs: 106, fat: 15 });
});

test('pasti del diario: normalizza il pasto, gruppi sconosciuti visibili e valori mancanti a zero', () => {
  const result = groupDayMeals([
    { id: 'a', meal: ' Colazione ', name: 'Pane', kcal: '100', protein: 5, carbs: null, fat: undefined },
    { id: 'b', meal: 'brunch', name: 'Toast', kcal: 220, protein: 12, carbs: 25, fat: 8 },
    { id: 'c', meal: '', name: 'Caffè', kcal: 5 }
  ]);
  assert.deepEqual(result.groups.map((group) => group.meal), ['colazione', 'brunch', '']);
  assert.deepEqual(result.groups.map((group) => group.label), ['Colazione', 'Brunch', 'Altro']);
  assert.deepEqual(result.groups[0].totals, { kcal: 100, protein: 5, carbs: 0, fat: 0 });
  assert.deepEqual(result.groups[2].totals, { kcal: 5, protein: 0, carbs: 0, fat: 0 });
  assert.deepEqual(result.totals, { kcal: 325, protein: 17, carbs: 25, fat: 8 });
  assert.equal(mealLabel('cena'), 'Cena');
  assert.equal(mealLabel(null), 'Altro');
});

test('pasti del diario: elenco vuoto o malformato non produce gruppi', () => {
  assert.deepEqual(groupDayMeals([]), { groups: [], totals: { kcal: 0, protein: 0, carbs: 0, fat: 0 } });
  assert.deepEqual(groupDayMeals(null), { groups: [], totals: { kcal: 0, protein: 0, carbs: 0, fat: 0 } });
  assert.deepEqual(groupDayMeals([null, 'x', [], { id: 'd1', meal: 'cena', name: 'Cena', kcal: 500, protein: 30, carbs: 40, fat: 20 }]).groups.map((group) => group.meal), ['cena']);
});

test('Diario: card Pasti di oggi raggruppata con subtotali, totale e eliminazione invariata', () => {
  const app = read('web/src/App.tsx');
  const css = read('web/src/styles.css');
  assert.match(app, /import \{ groupDayMeals, diaryMealFilters, filterDayGroups, DIARY_MEAL_FILTER_ALL \} from '\.\/diary-groups\.mjs'/);
  assert.ok(app.includes('const mealGroups = groupDayMeals(nut.meals);'));
  assert.ok(app.includes('{visibleMealGroups.length ? visibleMealGroups.map((group: Any) => ('));
  assert.ok(app.includes('<div className="diary-group-head"><strong>{group.label}</strong><span className="mini">{fmt(group.totals.kcal)} kcal · P {fmt(group.totals.protein)} g · C {fmt(group.totals.carbs)} g · G {fmt(group.totals.fat)} g</span></div>'));
  assert.ok(app.includes('<div className="diary-total"'));
  assert.ok(app.includes('<strong>Totale giornata</strong>'));
  assert.ok(app.includes('aria-label={`Elimina ${m.name}`}'));
  assert.ok(app.includes("onClick={() => removeMeal(m.id)}"));
  assert.ok(app.includes('Nessun pasto registrato oggi'));
  assert.ok(app.includes('aria-label={`${group.label}: ${fmt(group.totals.kcal)} kcal, P ${fmt(group.totals.protein)} g, C ${fmt(group.totals.carbs)} g, G ${fmt(group.totals.fat)} g`}'));
  assert.match(css, /\.diary-group \{ margin-top: 12px; padding-top: 10px; border-top: 1px solid var\(--line\); \}/);
  assert.match(css, /\.diary-group-head \{ display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 4px 10px; margin-bottom: 4px; \}/);
  assert.match(css, /\.diary-total \{ display: flex; align-items: baseline; justify-content: space-between; flex-wrap: wrap; gap: 4px 10px; margin-top: 12px; padding-top: 10px; border-top: 1px solid var\(--line\); \}/);
});

test('pasti del diario: filtri con «Tutti» davanti, gruppi vuoti nascosti e sottototali coerenti', () => {
  const meals = [
    { id: 'c1', meal: 'colazione', name: 'Yogurt', kcal: 100, protein: 17, carbs: 6, fat: 0 },
    { id: 'p1', meal: 'pranzo', name: 'Pasta', kcal: 280, protein: 10, carbs: 56, fat: 2 },
    { id: 'p2', meal: 'pranzo', name: 'Pollo', kcal: 250, protein: 46, carbs: 0, fat: 6 },
    { id: 'd1', meal: 'cena', name: 'Insalata', kcal: 150, protein: 5, carbs: 10, fat: 8 }
  ];
  const day = groupDayMeals(meals);
  assert.equal(DIARY_MEAL_FILTER_ALL, 'all');
  const options = diaryMealFilters(day.groups);
  assert.deepEqual(options.map((option) => option.key), ['all', 'colazione', 'pranzo', 'cena']);
  assert.deepEqual(options.map((option) => option.label), ['Tutti', 'Colazione', 'Pranzo', 'Cena']);
  const emptyMerenda = { meal: 'merenda', label: 'Merenda', items: [], totals: { kcal: 0, protein: 0, carbs: 0, fat: 0 }, count: 0 };
  assert.deepEqual(diaryMealFilters([...day.groups, emptyMerenda]).map((option) => option.key), ['all', 'colazione', 'pranzo', 'cena']);
  const snapshot = JSON.stringify(day.groups);
  const totalsSnapshot = JSON.stringify(day.totals);
  assert.deepEqual(filterDayGroups(day.groups).map((group) => group.meal), ['colazione', 'pranzo', 'cena']);
  assert.deepEqual(filterDayGroups(day.groups, DIARY_MEAL_FILTER_ALL).map((group) => group.meal), ['colazione', 'pranzo', 'cena']);
  assert.deepEqual(filterDayGroups(day.groups, null).map((group) => group.meal), ['colazione', 'pranzo', 'cena']);
  const lunch = filterDayGroups(day.groups, 'pranzo');
  assert.deepEqual(lunch.map((group) => group.meal), ['pranzo']);
  assert.equal(lunch[0].items.length, 2);
  assert.deepEqual(lunch[0].totals, { kcal: 530, protein: 56, carbs: 56, fat: 8 });
  assert.deepEqual(day.totals, { kcal: 780, protein: 78, carbs: 72, fat: 16 });
  assert.deepEqual(filterDayGroups(day.groups, 'merenda'), []);
  assert.deepEqual(filterDayGroups([...day.groups, emptyMerenda], DIARY_MEAL_FILTER_ALL).map((group) => group.meal), ['colazione', 'pranzo', 'cena']);
  assert.equal(JSON.stringify(day.groups), snapshot);
  assert.equal(JSON.stringify(day.totals), totalsSnapshot);
});

test('pasti del diario: filtri con gruppi sconosciuti e dati malformati', () => {
  const groups = groupDayMeals([
    { id: 'b1', meal: 'brunch', name: 'Toast', kcal: 220, protein: 12, carbs: 25, fat: 8 },
    { id: 'x1', meal: '', name: 'Caffè', kcal: 5 }
  ]).groups;
  assert.deepEqual(diaryMealFilters(groups).map((option) => option.label), ['Tutti', 'Brunch', 'Altro']);
  assert.deepEqual(filterDayGroups(groups, 'brunch').map((group) => group.meal), ['brunch']);
  assert.deepEqual(filterDayGroups(groups, '').map((group) => group.meal), ['']);
  assert.deepEqual(filterDayGroups(groups, 'pranzo'), []);
  assert.deepEqual(diaryMealFilters(null), [{ key: 'all', label: 'Tutti' }]);
  assert.deepEqual(diaryMealFilters([null, 'x', [], { meal: 'pranzo', label: '', items: [{ id: 'p1' }] }]).map((option) => option.label), ['Tutti', 'Pranzo']);
  assert.deepEqual(filterDayGroups(null, 'pranzo'), []);
  assert.deepEqual(filterDayGroups([null, 'x', [], { meal: 'pranzo', items: [] }], DIARY_MEAL_FILTER_ALL), []);
});

test('Diario: chip di filtro accessibili sopra Pasti di oggi, senza modificare lo stato salvato', () => {
  const app = read('web/src/App.tsx');
  const css = read('web/src/styles.css');
  assert.ok(app.includes("const [mealFilter, setMealFilter] = useState(DIARY_MEAL_FILTER_ALL);"));
  assert.ok(app.includes('const mealFilterOptions = diaryMealFilters(mealGroups.groups);'));
  assert.ok(app.includes('const visibleMealGroups = filterDayGroups(mealGroups.groups, activeMealFilter);'));
  assert.ok(app.includes('{mealGroups.groups.length > 0 && ('));
  assert.ok(app.includes('<div className="diary-meal-filter" role="group" aria-label="Filtra i pasti di oggi per gruppo">'));
  assert.ok(app.includes("aria-pressed={activeMealFilter === option.key}"));
  assert.ok(app.includes("aria-label={option.key === DIARY_MEAL_FILTER_ALL ? 'Mostra tutti i gruppi' : `Mostra solo ${option.label}`}"));
  assert.ok(app.includes('onClick={() => setMealFilter(option.key)}'));
  assert.ok(app.includes('className={`chip${activeMealFilter === option.key ? \' active\' : \'\'}`}'));
  assert.ok(app.includes('Nessun pasto in questo gruppo oggi.'));
  assert.ok(app.includes('{visibleMealGroups.length ? visibleMealGroups.map((group: Any) => ('));
  const start = app.indexOf('{mealGroups.groups.length > 0 && (');
  const end = app.indexOf('<article className="card">', start);
  assert.ok(start > 0 && end > start);
  const filterBlock = app.slice(start, end);
  assert.ok(!filterBlock.includes('save('));
  assert.ok(!filterBlock.includes('api('));
  assert.ok(!filterBlock.includes('localStorage'));
  assert.match(css, /\.diary-meal-filter \{ display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 12px; \}/);
  assert.match(css, /:root\[data-density="compact"\] \.diary-meal-filter \{ gap: 4px; margin-bottom: 8px; \}/);
});
