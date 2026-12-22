// Ricette e pasti riutilizzabili: ingredienti con quantità, porzioni, macro per porzione.
// Tutto puro e deterministico: nessuna rete, nessun accesso allo store.

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const r0 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
const r1 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const LIMITS = {
  nameMax: 80,
  servings: { min: 1, max: 50 },
  ingredients: { min: 1, max: 40 },
  grams: { min: 1, max: 2000 },
  items: { min: 1, max: 40 },
  recipes: 200,
  savedMeals: 200
};

const MACRO_KEYS = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'saturatedFat', 'caffeine'];

const cleanText = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Un nutriente è valido solo se assente o numero non negativo; altrimenti null. */
function nutrient(v) {
  const n = num(v);
  if (n === null || n < 0) return null;
  return Math.round(n * 1000) / 1000;
}

/** Normalizza un ingrediente (valori per 100 g, come la ricerca alimenti). */
export function normalizeIngredient(input) {
  if (!input || typeof input !== 'object') return null;
  const name = cleanText(input.name, 100);
  if (!name) return null;
  const grams = clamp(Math.round(num(input.grams) ?? 100), 1, 2000);
  const item = { name, grams };
  for (const key of MACRO_KEYS) item[key] = nutrient(input[key]);
  const source = cleanText(input.source, 40) || 'manuale';
  item.source = source;
  if (input.brand) item.brand = cleanText(input.brand, 80);
  if (input.barcode) item.barcode = cleanText(input.barcode, 60);
  item.per = cleanText(input.per, 20) || '100g';
  return item;
}

/** Normalizza un ingrediente già scalato su una porzione (per i pasti salvati). */
export function normalizePortionItem(input) {
  if (!input || typeof input !== 'object') return null;
  const name = cleanText(input.name, 100);
  if (!name) return null;
  const item = { name };
  for (const key of MACRO_KEYS) item[key] = nutrient(input[key]);
  const grams = num(input.grams);
  item.grams = grams === null ? null : clamp(grams, 0, 5000);
  item.source = cleanText(input.source, 40) || 'manuale';
  if (input.brand) item.brand = cleanText(input.brand, 80);
  if (input.barcode) item.barcode = cleanText(input.barcode, 60);
  return item;
}

/** Somma i macro degli ingredienti, pesati sui grammi indicati. */
export function recipeTotals(ingredients = []) {
  const totals = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, saturatedFat: 0, caffeine: 0, grams: 0 };
  for (const raw of Array.isArray(ingredients) ? ingredients : []) {
    const item = normalizeIngredient(raw);
    if (!item) continue;
    const factor = item.grams / 100;
    totals.grams += item.grams;
    for (const key of MACRO_KEYS) {
      if (item[key] !== null) totals[key] += item[key] * factor;
    }
  }
  const out = { grams: r0(totals.grams) };
  out.kcal = r0(totals.kcal);
  for (const key of MACRO_KEYS.slice(1)) out[key] = r1(totals[key]);
  return out;
}

/** Divide i totali per il numero di porzioni. */
export function perServing(totals, servings) {
  const n = Math.max(1, num(servings) || 1);
  const out = { servings: r1(n) || 1, grams: r0((totals?.grams || 0) / n) };
  out.kcal = r0((totals?.kcal || 0) / n);
  for (const key of MACRO_KEYS.slice(1)) {
    const v = totals?.[key];
    out[key] = v === null || v === undefined ? null : r1(Number(v) / n);
  }
  return out;
}

/** Ricetta completa di totali e valori per porzione. */
export function computeRecipe(input) {
  const ingredients = (Array.isArray(input?.ingredients) ? input.ingredients : []).map(normalizeIngredient).filter(Boolean);
  const servings = clamp(Math.round(num(input?.servings) ?? 1), LIMITS.servings.min, LIMITS.servings.max);
  const totals = recipeTotals(ingredients);
  return { ingredients, servings, totals, perServing: perServing(totals, servings) };
}

/** Valida una ricetta in arrivo dal client e restituisce la versione normalizzata. */
export function validateRecipe(input) {
  const errors = [];
  const name = cleanText(input?.name, LIMITS.nameMax);
  if (!name) errors.push('Serve un nome per la ricetta.');
  const rawIngredients = Array.isArray(input?.ingredients) ? input.ingredients : [];
  const ingredients = rawIngredients.map(normalizeIngredient).filter(Boolean);
  if (!ingredients.length) errors.push('Aggiungi almeno un ingrediente con i grammi.');
  if (ingredients.length > LIMITS.ingredients.max) errors.push(`Massimo ${LIMITS.ingredients.max} ingredienti.`);
  const servings = Math.round(num(input?.servings) ?? 1);
  if (!Number.isFinite(servings) || servings < LIMITS.servings.min || servings > LIMITS.servings.max) {
    errors.push(`Le porzioni vanno da ${LIMITS.servings.min} a ${LIMITS.servings.max}.`);
  }
  const forged = ingredients.filter((i) => i.kcal === null && i.protein === null && i.carbs === null && i.fat === null);
  if (forged.length === ingredients.length && ingredients.length) errors.push('Gli ingredienti non hanno valori nutrizionali: riprova la ricerca alimento.');
  if (errors.length) return { ok: false, errors, value: null };
  const computed = computeRecipe({ ingredients, servings });
  return { ok: true, errors: [], value: { name, servings: computed.servings, ingredients: computed.ingredients } };
}

/** Valida un pasto salvato: voci già porzionate, con la fonte del cibo. */
export function validateSavedMeal(input) {
  const errors = [];
  const name = cleanText(input?.name, LIMITS.nameMax);
  if (!name) errors.push('Serve un nome per il pasto.');
  const raw = Array.isArray(input?.items) ? input.items : [];
  const items = raw.map(normalizePortionItem).filter(Boolean);
  if (!items.length) errors.push('Il pasto deve contenere almeno un alimento.');
  if (items.length > LIMITS.items.max) errors.push(`Massimo ${LIMITS.items.max} alimenti.`);
  const meal = cleanText(input?.meal, 20);
  if (errors.length) return { ok: false, errors, value: null };
  return { ok: true, errors: [], value: { name, meal: meal || null, items } };
}

/**
 * Voce di diario da una ricetta: porzioni scelte, macro scalati,
 * ricetta e fonti degli ingredienti conservate.
 */
export function recipeToDiaryEntry(recipe, { servings = 1, meal = 'pranzo', date, id } = {}) {
  const computed = computeRecipe(recipe);
  const n = clamp(num(servings) ?? 1, 0.25, 50);
  const factor = n;
  const per = computed.perServing;
  const entry = {
    id: id || `rec-${Math.random().toString(36).slice(2, 10)}`,
    meal: cleanText(meal, 20) || 'pranzo',
    name: `${computed.ingredients.length ? String(recipe?.name || 'Ricetta').slice(0, 70) : 'Ricetta'} · ${n} ${n === 1 ? 'porzione' : 'porzioni'}`,
    servings: Math.round(n * 100) / 100,
    recipeId: recipe?.id || null,
    source: 'ricetta',
    grams: r0((per.grams || 0) * factor),
    kcal: r0((per.kcal || 0) * factor)
  };
  for (const key of MACRO_KEYS.slice(1)) {
    const v = per[key];
    entry[key] = v === null || v === undefined ? null : r1(Number(v) * factor);
  }
  entry.ingredients = computed.ingredients.map((i) => ({
    name: i.name, grams: i.grams, source: i.source, ...(i.brand ? { brand: i.brand } : {})
  }));
  if (date) entry.date = date;
  return entry;
}

/** Voci di diario da un pasto salvato, con l'eventuale moltiplicatore di porzione. */
export function savedMealToDiaryEntries(savedMeal, { servings = 1, meal, idPrefix } = {}) {
  const factor = clamp(num(servings) ?? 1, 0.25, 50);
  const items = (Array.isArray(savedMeal?.items) ? savedMeal.items : []).map(normalizePortionItem).filter(Boolean);
  const prefix = idPrefix || `sm-${Math.random().toString(36).slice(2, 8)}`;
  return items.map((item, index) => {
    const entry = {
      id: `${prefix}-${index}`,
      meal: cleanText(meal, 20) || cleanText(savedMeal?.meal, 20) || 'spuntino',
      name: factor === 1 ? item.name : `${item.name} ×${factor}`,
      grams: item.grams === null ? null : r0(item.grams * factor),
      source: item.source,
      savedMealId: savedMeal?.id || null
    };
    for (const key of MACRO_KEYS) {
      const v = item[key];
      entry[key] = v === null || v === undefined ? null : (key === 'kcal' ? r0(Number(v) * factor) : r1(Number(v) * factor));
    }
    if (item.brand) entry.brand = item.brand;
    if (item.barcode) entry.barcode = item.barcode;
    return entry;
  });
}

/** Crea un pasto salvato dalle voci di diario di un pasto già registrato. */
export function savedMealFromDiary(dayMeals, { name, meal } = {}) {
  const chosen = (Array.isArray(dayMeals) ? dayMeals : []).filter((m) => m && typeof m === 'object');
  const filtered = meal ? chosen.filter((m) => String(m.meal || '') === String(meal)) : chosen;
  if (!filtered.length) return { ok: false, errors: ['Nessun alimento da salvare in questo pasto.'], value: null };
  const items = filtered.map((m) => normalizePortionItem({
    name: m.name, grams: m.grams, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat,
    fiber: m.fiber, sugar: m.sugar, sodium: m.sodium, saturatedFat: m.saturatedFat, caffeine: m.caffeine,
    source: m.source || (m.recipeId ? 'ricetta' : 'diario'), brand: m.brand, barcode: m.barcode
  })).filter(Boolean);
  if (!items.length) return { ok: false, errors: ['Nessun alimento valido da salvare.'], value: null };
  return {
    ok: true,
    errors: [],
    value: { name: cleanText(name, LIMITS.nameMax) || 'Pasto salvato', meal: cleanText(meal, 20) || null, items }
  };
}

/** Totale di un pasto salvato (una porzione standard). */
export function savedMealTotals(savedMeal) {
  const items = (Array.isArray(savedMeal?.items) ? savedMeal.items : []).map(normalizePortionItem).filter(Boolean);
  const out = { kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, saturatedFat: 0, caffeine: 0 };
  for (const item of items) {
    for (const key of MACRO_KEYS) {
      if (item[key] !== null && item[key] !== undefined) out[key] += Number(item[key]);
    }
  }
  out.kcal = r0(out.kcal);
  for (const key of MACRO_KEYS.slice(1)) out[key] = r1(out[key]);
  out.count = items.length;
  return out;
}
