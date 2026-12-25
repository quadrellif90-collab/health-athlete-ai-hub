import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api';
import { foodTargetId, recipeTargetId, searchKey } from './global-search.mjs';
import { SkeletonRows } from './skeletons';
import { scrollShellToTop } from './shell-scroll.mjs';

type Any = Record<string, any>;
const pad = (n: number) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmt = (v: any, digits = 0) => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? '—' : new Intl.NumberFormat('it-IT', { maximumFractionDigits: digits }).format(Number(v));
const MEALS = [['colazione', 'Colazione'], ['spuntino', 'Spuntino'], ['pranzo', 'Pranzo'], ['merenda', 'Merenda'], ['cena', 'Cena']];

/** Ricette con ingredienti e porzioni, pasti salvati e aggiunta al diario. */
export function RecipesPanel({ state, toast, refresh, searchFocusKey }: { state: Any; toast: (s: string) => void; refresh: () => Promise<void>; searchFocusKey?: string }) {
  const [recipes, setRecipes] = useState<Any[]>([]);
  const [savedMeals, setSavedMeals] = useState<Any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Any[]>([]);
  const [searching, setSearching] = useState(false);
  const [mealType, setMealType] = useState('colazione');
  const [draft, setDraft] = useState<Any>({ name: '', servings: '2', ingredients: [] });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [addTo, setAddTo] = useState<Any>({ date: todayStr(), meal: 'colazione', servings: '1' });
  const [dayMeal, setDayMeal] = useState('pranzo');
  const [dayMealName, setDayMealName] = useState('');
  const day = todayStr();

  async function load() {
    try {
      const [r, m] = await Promise.all([api('/api/recipes'), api('/api/saved-meals')]);
      setRecipes(Array.isArray(r.recipes) ? r.recipes : []);
      setSavedMeals(Array.isArray(m.meals) ? m.meals : []);
    } catch (e: any) { toast(e.message || 'Ricette non caricate'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function search() {
    if (!q.trim()) { toast('Scrivi un alimento da cercare'); return; }
    setSearching(true);
    try {
      const data = await api(`/api/foods/search?q=${encodeURIComponent(q)}`);
      setResults(Array.isArray(data.foods) ? data.foods.slice(0, 8) : []);
      if (!data.foods?.length) toast('Nessun alimento trovato');
    } catch (e: any) { toast(e.message || 'Ricerca non riuscita'); }
    finally { setSearching(false); }
  }

  function addIngredient(food: Any) {
    setDraft((d: Any) => ({
      ...d,
      ingredients: [...d.ingredients, {
        name: food.name,
        grams: 100,
        kcal: food.kcal, protein: food.protein, carbs: food.carbs, fat: food.fat,
        fiber: food.fiber, sugar: food.sugar, sodium: food.sodium, saturatedFat: food.saturatedFat, caffeine: food.caffeine,
        source: food.source || 'manuale', brand: food.brand || undefined, barcode: food.barcode || undefined
      }]
    }));
    setResults([]);
    setQ('');
  }

  function setGrams(index: number, grams: string) {
    setDraft((d: Any) => {
      const ingredients = d.ingredients.map((it: Any, i: number) => (i === index ? { ...it, grams } : it));
      return { ...d, ingredients };
    });
  }

  function removeIngredient(index: number) {
    setDraft((d: Any) => ({ ...d, ingredients: d.ingredients.filter((_: Any, i: number) => i !== index) }));
  }

  const draftTotals = (() => {
    const t = { kcal: 0, protein: 0, carbs: 0, fat: 0, grams: 0 };
    for (const it of draft.ingredients || []) {
      const g = Math.max(0, Number(it.grams) || 0);
      const f = g / 100;
      t.grams += g;
      for (const k of ['kcal', 'protein', 'carbs', 'fat']) {
        if (it[k] !== null && it[k] !== undefined) t[k] += (Number(it[k]) || 0) * f;
      }
    }
    const servings = Math.max(1, Number(draft.servings) || 1);
    return { grams: Math.round(t.grams), kcal: Math.round(t.kcal), protein: Math.round(t.protein * 10) / 10, carbs: Math.round(t.carbs * 10) / 10, fat: Math.round(t.fat * 10) / 10, servings, caloriesPer: Math.round(t.kcal / servings) };
  })();

  async function saveRecipe(e: FormEvent) {
    e.preventDefault();
    if (!draft.name.trim()) { toast('Dai un nome alla ricetta'); return; }
    if (!draft.ingredients.length) { toast('Aggiungi almeno un ingrediente'); return; }
    setBusy('recipe');
    try {
      const body = { name: draft.name, servings: Number(draft.servings) || 1, ingredients: draft.ingredients };
      const data = editingId
        ? await api(`/api/recipes/${encodeURIComponent(editingId)}`, { method: 'PATCH', body: JSON.stringify(body) })
        : await api('/api/recipes', { method: 'POST', body: JSON.stringify(body) });
      setDraft({ name: '', servings: '2', ingredients: [] });
      setEditingId(null);
      toast(editingId ? 'Ricetta aggiornata' : `Ricetta salvata: ${fmt(data.recipe?.perServing?.kcal)} kcal a porzione`);
      await load();
    } catch (err: any) { toast(err.message || 'Ricetta non salvata: riprova.'); }
    finally { setBusy(''); }
  }

  function editRecipe(r: Any) {
    setEditingId(r.id);
    setDraft({ name: r.name, servings: String(r.servings || 1), ingredients: (r.ingredients || []).map((i: Any) => ({ ...i })) });
    setResults([]);
    scrollShellToTop(document, window);
  }

  async function deleteRecipe(id: string) {
    if (!window.confirm('Eliminare questa ricetta?')) return;
    setBusy(`delRecipe:${id}`);
    try { await api(`/api/recipes/${encodeURIComponent(id)}`, { method: 'DELETE' }); toast('Ricetta eliminata'); if (editingId === id) { setEditingId(null); setDraft({ name: '', servings: '2', ingredients: [] }); } await load(); }
    catch (e: any) { toast(e.message || 'Ricetta non eliminata: riprova.'); }
    finally { setBusy(''); }
  }

  async function addRecipeToDiary(r: Any) {
    setBusy(`diary:${r.id}`);
    try {
      const servings = Math.max(0.25, Number(addTo.servings) || 1);
      const d = await api(`/api/recipes/${encodeURIComponent(r.id)}/add`, { method: 'POST', body: JSON.stringify({ date: addTo.date, meal: addTo.meal, servings }) });
      const entry = d.entry;
      await refresh();
      toast(`${r.name} aggiunta al diario (${fmt(entry.kcal)} kcal)`);
    } catch (e: any) { toast(e.message || 'Aggiunta non riuscita: riprova.'); }
    finally { setBusy(''); }
  }

  async function saveDayMeal() {
    setBusy('dayMeal');
    try {
      const data = await api('/api/saved-meals', { method: 'POST', body: JSON.stringify({ fromDiary: true, date: day, meal: dayMeal, name: dayMealName || `${dayMeal} di oggi` }) });
      setDayMealName('');
      toast(`Pasto salvato: ${data.meal?.name}`);
      await load();
    } catch (e: any) { toast(e.message || 'Pasto non salvato: riprova.'); }
    finally { setBusy(''); }
  }

  async function addSavedMeal(m: Any) {
    setBusy(`savedMeal:${m.id}`);
    try {
      const servings = Math.max(0.25, Number(addTo.servings) || 1);
      const d = await api(`/api/saved-meals/${encodeURIComponent(m.id)}/add`, { method: 'POST', body: JSON.stringify({ date: addTo.date, meal: addTo.meal, servings }) });
      const entries = Array.isArray(d.entries) ? d.entries : [];
      await refresh();
      toast(`${m.name}: ${entries.length} alimenti nel diario`);
    } catch (e: any) { toast(e.message || 'Aggiunta non riuscita: riprova.'); }
    finally { setBusy(''); }
  }

  async function deleteSavedMeal(id: string) {
    if (!window.confirm('Eliminare questo pasto salvato?')) return;
    setBusy(`delMeal:${id}`);
    try { await api(`/api/saved-meals/${encodeURIComponent(id)}`, { method: 'DELETE' }); toast('Pasto eliminato'); await load(); }
    catch (e: any) { toast(e.message || 'Pasto non eliminato: riprova.'); }
    finally { setBusy(''); }
  }

  const dayMeals = Array.isArray(state?.nutrition?.[day]?.meals) ? state.nutrition[day].meals : [];
  const dayOptions: string[] = [];
  for (const m of dayMeals) {
    const key = String((m as Any)?.meal || '');
    if (key && !dayOptions.includes(key)) dayOptions.push(key);
  }
  const foodLibrary: Any[] = Array.isArray(state?.foods) ? state.foods : [];
  const focusedFoodIndex = searchFocusKey?.startsWith('food:')
    ? foodLibrary.findIndex((food) => searchKey('food', foodTargetId(food)) === searchFocusKey)
    : -1;
  const visibleFoods = focusedFoodIndex >= 6
    ? [...foodLibrary.slice(0, 6), foodLibrary[focusedFoodIndex]]
    : foodLibrary.slice(0, 6);

  return (
    <div>
      <article className="card">
        <div className="card-head"><span className="kicker">{editingId ? 'Modifica ricetta' : 'Nuova ricetta'}</span><span className="mini">ingredienti e porzioni</span></div>
        <form onSubmit={saveRecipe} className="form">
          <div className="form-row">
            <label>Nome<input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Porridge proteico" maxLength={80} /></label>
            <label>Porzioni<input type="number" min={1} max={50} step={1} value={draft.servings} onChange={(e) => setDraft({ ...draft, servings: e.target.value })} /></label>
          </div>
          <div className="form-row">
            <input aria-label="Cerca un alimento" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca un alimento dalla ricerca" />
            <button type="button" className="btn" onClick={search} disabled={searching}>{searching ? 'Cerco…' : 'Cerca'}</button>
          </div>
          {results.length > 0 && <div className="search-results">{results.map((f, i) => (
            <button type="button" className="food-result" key={`${f.barcode || f.name}-${i}`} onClick={() => addIngredient(f)}>
              <strong>{f.name}</strong>
              <span>{f.brand || 'Open Food Facts'} · {fmt(f.kcal)} kcal · P {fmt(f.protein)} C {fmt(f.carbs)} G {fmt(f.fat)} per 100 g</span>
            </button>
          ))}</div>}
          <div className="row"><span className="mini">Oppure dalla libreria interna:</span>
            {visibleFoods.length ? visibleFoods.map((f: Any, i: number) => (
              <button type="button" className="chip" key={`${f.name}-${i}`} data-search-key={searchKey('food', foodTargetId(f))} onClick={() => addIngredient({ ...f, source: f.source || 'libreria' })}>{f.name}</button>
            )) : <span className="mini">nessun cibo personale</span>}
          </div>
          {draft.ingredients.length > 0 && (
            <div>
              {draft.ingredients.map((it: Any, index: number) => (
                <div className="meal" key={`${it.name}-${index}`}>
                  <div>
                    <strong>{it.name}</strong>
                    <span>{it.source === 'libreria' ? 'libreria' : it.source === 'openfoodfacts' ? 'Open Food Facts' : it.source} · {fmt(Number(it.kcal) * (Math.max(0, Number(it.grams) || 0) / 100))} kcal</span>
                  </div>
                  <div className="row">
                    <input type="number" min={1} max={2000} value={it.grams} onChange={(e) => setGrams(index, e.target.value)} style={{ maxWidth: 90 }} aria-label={`Grammi di ${it.name}`} />
                    <span className="mini">g</span>
                    <button type="button" className="x" onClick={() => removeIngredient(index)} aria-label={`Rimuovi ${it.name}`}>×</button>
                  </div>
                </div>
              ))}
              <p className="hint">Totale {fmt(draftTotals.grams)} g · {fmt(draftTotals.kcal)} kcal · P {fmt(draftTotals.protein)} · C {fmt(draftTotals.carbs)} · G {fmt(draftTotals.fat)} · porzione {fmt(draftTotals.caloriesPer)} kcal.</p>
            </div>
          )}
          <div className="row">
            <button className="btn primary" type="submit" disabled={!!busy}>{busy === 'recipe' ? 'Salvo…' : editingId ? 'Aggiorna ricetta' : 'Salva ricetta'}</button>
            {editingId && <button type="button" className="btn" onClick={() => { setEditingId(null); setDraft({ name: '', servings: '2', ingredients: [] }); }} disabled={!!busy}>Annulla</button>}
          </div>
        </form>
        <p className="hint">Valori da Open Food Facts o libreria interna; fonte per ingrediente.</p>
      </article>

      <article className="card">
        <div className="card-head"><span className="kicker">Le tue ricette</span><span className="mini">{recipes.length}</span></div>
        {loading ? <SkeletonRows label="Caricamento delle ricette" rows={3} variant="row" action /> : recipes.length ? recipes.map((r: Any) => (
          <div className="link-row" key={r.id} data-search-key={searchKey('recipe', recipeTargetId(r))}>
            <div>
              <strong>{r.name}</strong>
              <span>{r.ingredients?.length || 0} ingredienti · {r.servings} {r.servings === 1 ? 'porzione' : 'porzioni'} · {fmt(r.perServing?.kcal)} kcal a porzione</span>
              <span>P {fmt(r.perServing?.protein)} · C {fmt(r.perServing?.carbs)} · G {fmt(r.perServing?.fat)} · totale {fmt(r.totals?.kcal)} kcal</span>
            </div>
            <div className="row">
              <button className="btn small primary" onClick={() => addRecipeToDiary(r)} disabled={!!busy}>{busy === `diary:${r.id}` ? 'Aggiungo…' : 'Al diario'}</button>
              <button className="btn small" onClick={() => editRecipe(r)} disabled={!!busy}>Modifica</button>
              <button className="btn small" onClick={() => deleteRecipe(r.id)} disabled={!!busy} aria-label={`Elimina ${r.name}`}>{busy === `delRecipe:${r.id}` ? 'Elimino…' : 'Elimina'}</button>
            </div>
          </div>
        )) : <p className="empty-mini">Nessuna ricetta salvata. Componi la prima qui sopra.</p>}
        <label style={{ marginTop: 12 }}>Giorno<input type="date" value={addTo.date} onChange={(e) => setAddTo({ ...addTo, date: e.target.value })} /></label>
        <div className="form-row">
          <label>Pasto<select value={addTo.meal} onChange={(e) => setAddTo({ ...addTo, meal: e.target.value })}>{MEALS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
          <label>Porzioni<input type="number" min={0.25} max={50} step={0.25} value={addTo.servings} onChange={(e) => setAddTo({ ...addTo, servings: e.target.value })} /></label>
        </div>
        <p className="hint">Queste scelte valgono per «Al diario» delle ricette e per i pasti salvati qui sotto.</p>
      </article>

      <article className="card">
        <div className="card-head"><span className="kicker">Pasti salvati</span><span className="mini">{savedMeals.length}</span></div>
        <div className="form-row">
          <label>Dal diario di oggi<select value={dayMeal} onChange={(e) => setDayMeal(e.target.value)}>{(dayOptions.length ? dayOptions : ['colazione', 'pranzo']).map((m) => <option key={m} value={m}>{m}</option>)}</select></label>
          <label>Nome del pasto<input value={dayMealName} onChange={(e) => setDayMealName(e.target.value)} placeholder="Pranzo tipo" maxLength={80} /></label>
        </div>
        <button className="btn" onClick={saveDayMeal} disabled={!!busy}>{busy === 'dayMeal' ? 'Salvo…' : 'Salva il pasto di oggi'}</button>
        {loading ? <SkeletonRows label="Caricamento dei pasti salvati" rows={2} variant="row" action /> : savedMeals.length ? savedMeals.map((m: Any) => (
          <div className="link-row" key={m.id}>
            <div>
              <strong>{m.name}</strong>
              <span>{m.totals?.count || m.items?.length || 0} alimenti · {fmt(m.totals?.kcal)} kcal · P {fmt(m.totals?.protein)} · C {fmt(m.totals?.carbs)} · G {fmt(m.totals?.fat)}</span>
              <span>{(m.items || []).map((i: Any) => i.name).slice(0, 4).join(', ')}{(m.items || []).length > 4 ? '…' : ''}</span>
            </div>
            <div className="row">
              <button className="btn small primary" onClick={() => addSavedMeal(m)} disabled={!!busy}>{busy === `savedMeal:${m.id}` ? 'Aggiungo…' : 'Al diario'}</button>
              <button className="btn small" onClick={() => deleteSavedMeal(m.id)} disabled={!!busy} aria-label={`Elimina ${m.name}`}>{busy === `delMeal:${m.id}` ? 'Elimino…' : 'Elimina'}</button>
            </div>
          </div>
        )) : <p className="empty-mini">Nessun pasto salvato. Salva un pasto dal diario di oggi per riusarlo.</p>}
      </article>
    </div>
  );
}
