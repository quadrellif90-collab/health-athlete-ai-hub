import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRecipe, perServing, recipeToDiaryEntry, recipeTotals, savedMealFromDiary,
  savedMealToDiaryEntries, savedMealTotals, validateRecipe, validateSavedMeal
} from '../server/recipes.mjs';

const oats = { name: 'Fiocchi d\u2019avena', grams: 60, kcal: 370, protein: 13, carbs: 60, fat: 7, fiber: 10, source: 'libreria' };
const yogurt = { name: 'Yogurt greco', grams: 150, kcal: 59, protein: 10, carbs: 4, fat: 0.4, source: 'openfoodfacts', barcode: '800123' };

test('i totali sommano i macro sui grammi di ogni ingrediente', () => {
  const t = recipeTotals([oats, yogurt]);
  // avena 60 g: 222 kcal; yogurt 150 g: 88,5 kcal
  assert.equal(t.kcal, 311);
  assert.equal(t.grams, 210);
  assert.equal(t.protein, Math.round((7.8 + 15) * 10) / 10);
});

test('per porzione divide i totali senza perdere i grammi', () => {
  const totals = recipeTotals([oats, yogurt]);
  const per = perServing(totals, 2);
  assert.equal(per.servings, 2);
  assert.equal(per.kcal, Math.round(totals.kcal / 2));
  assert.equal(per.grams, Math.round(totals.grams / 2));
});

test('le porzioni non possono essere zero o negative', () => {
  const totals = recipeTotals([oats]);
  assert.equal(perServing(totals, 0).servings, 1);
  assert.equal(perServing(totals, -3).servings, 1);
});

test('una ricetta valida viene normalizzata e calcolata', () => {
  const check = validateRecipe({ name: '  Porridge   proteico ', servings: 2, ingredients: [oats, yogurt] });
  assert.equal(check.ok, true);
  assert.equal(check.value.name, 'Porridge proteico', 'gli spazi vengono normalizzati');
  assert.equal(check.value.servings, 2);
  const computed = computeRecipe(check.value);
  assert.equal(computed.perServing.kcal, Math.round(computed.totals.kcal / 2));
});

test('una ricetta senza nome, senza ingredienti o con porzioni assurde viene rifiutata', () => {
  assert.equal(validateRecipe({ name: '', ingredients: [oats] }).ok, false);
  assert.equal(validateRecipe({ name: 'Solo nome', ingredients: [] }).ok, false);
  assert.equal(validateRecipe({ name: 'Troppe', servings: 999, ingredients: [oats] }).ok, false);
  const noValues = validateRecipe({ name: 'Vuota', servings: 1, ingredients: [{ name: 'Acqua', grams: 200 }] });
  assert.equal(noValues.ok, false, 'ingredienti senza valori nutrizionali non sono accettati');
});

test('i grammi vengono limitati a un intervallo sensato', () => {
  const check = validateRecipe({ name: 'Test', servings: 1, ingredients: [{ ...oats, grams: 999999 }] });
  assert.equal(check.ok, true);
  assert.equal(check.value.ingredients[0].grams, 2000);
});

test('aggiungere una porzione conserva la ricetta e le fonti degli ingredienti', () => {
  const recipe = { id: 'r1', name: 'Porridge', servings: 2, ingredients: [oats, yogurt] };
  const entry = recipeToDiaryEntry(recipe, { servings: 1, meal: 'colazione', date: '2026-02-01' });
  assert.equal(entry.meal, 'colazione');
  assert.equal(entry.recipeId, 'r1');
  assert.equal(entry.source, 'ricetta');
  assert.equal(entry.date, '2026-02-01');
  assert.equal(entry.servings, 1);
  const computed = computeRecipe(recipe);
  assert.equal(entry.kcal, computed.perServing.kcal, 'una porzione equivale al valore per porzione');
  assert.equal(entry.ingredients.length, 2);
  assert.equal(entry.ingredients[1].source, 'openfoodfacts', 'la fonte del cibo resta registrata');
});

test('due porzioni raddoppiano i macro della voce di diario', () => {
  const recipe = { id: 'r1', name: 'Porridge', servings: 2, ingredients: [oats, yogurt] };
  const one = recipeToDiaryEntry(recipe, { servings: 1, meal: 'colazione' });
  const two = recipeToDiaryEntry(recipe, { servings: 2, meal: 'colazione' });
  assert.equal(two.kcal, one.kcal * 2);
  assert.equal(two.name.includes('2 porzioni'), true);
});

test('un pasto salvato dalle voci del diario conserva le fonti e i grammi', () => {
  const day = [
    { meal: 'pranzo', name: 'Pasta 80 g', grams: 80, kcal: 280, protein: 10, carbs: 56, fat: 2, source: 'openfoodfacts', barcode: '801' },
    { meal: 'pranzo', name: 'Pollo 150 g', grams: 150, kcal: 165, protein: 34, carbs: 0, fat: 2, source: 'libreria' },
    { meal: 'colazione', name: 'Yogurt', grams: 150, kcal: 88, protein: 15, carbs: 6, fat: 1, source: 'openfoodfacts' }
  ];
  const built = savedMealFromDiary(day, { name: 'Pranzo tipo', meal: 'pranzo' });
  assert.equal(built.ok, true);
  assert.equal(built.value.items.length, 2, 'solo le voci del pasto scelto');
  assert.equal(built.value.items[0].source, 'openfoodfacts');
  assert.equal(built.value.items[1].source, 'libreria');
  assert.equal(built.value.items[0].barcode, '801');
});

test('un pasto salvato senza voci viene rifiutato', () => {
  assert.equal(savedMealFromDiary([], { name: 'Vuoto', meal: 'pranzo' }).ok, false);
  assert.equal(savedMealFromDiary([{ meal: 'colazione', name: 'X' }], { name: 'Vuoto', meal: 'cena' }).ok, false);
});

test('riusare un pasto salvato crea una voce per alimento con la fonte', () => {
  const saved = { id: 's1', name: 'Pranzo tipo', meal: 'pranzo', items: [
    { name: 'Pasta', grams: 80, kcal: 280, protein: 10, carbs: 56, fat: 2, source: 'openfoodfacts', barcode: '801' },
    { name: 'Pollo', grams: 150, kcal: 165, protein: 34, carbs: 0, fat: 2, source: 'libreria' }
  ] };
  const entries = savedMealToDiaryEntries(saved, { servings: 1, meal: 'cena' });
  assert.equal(entries.length, 2);
  assert.equal(entries[0].meal, 'cena');
  assert.equal(entries[0].source, 'openfoodfacts');
  assert.equal(entries[0].savedMealId, 's1');
  const doubled = savedMealToDiaryEntries(saved, { servings: 2, meal: 'cena' });
  assert.equal(doubled[0].kcal, entries[0].kcal * 2);
  assert.equal(doubled[0].grams, entries[0].grams * 2);
});

test('i totali di un pasto salvato sommano le voci', () => {
  const saved = { items: [
    { name: 'Pasta', kcal: 280, protein: 10, carbs: 56, fat: 2 },
    { name: 'Pollo', kcal: 165, protein: 34, carbs: 0, fat: 2 }
  ] };
  const t = savedMealTotals(saved);
  assert.equal(t.kcal, 445);
  assert.equal(t.protein, 44);
  assert.equal(t.count, 2);
});

test('un pasto salvato manuale richiede nome e almeno un alimento', () => {
  assert.equal(validateSavedMeal({ name: '', items: [{ name: 'X', kcal: 1 }] }).ok, false);
  assert.equal(validateSavedMeal({ name: 'Pasto', items: [] }).ok, false);
  const ok = validateSavedMeal({ name: '  Pranzo veloce ', items: [{ name: 'Pasta', kcal: 280, protein: 10 }] });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.name, 'Pranzo veloce');
});

test('i nutrienti negativi o non numerici diventano null invece di inquinare i totali', () => {
  const t = recipeTotals([{ name: 'Strano', grams: 100, kcal: -5, protein: 'abc', carbs: 10, fat: 1 }]);
  assert.equal(t.kcal, 0);
  assert.equal(t.protein, 0);
  assert.equal(t.carbs, 10);
});
