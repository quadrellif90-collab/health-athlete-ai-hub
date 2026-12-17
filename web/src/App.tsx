import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, loadConfig, demoLogin, exchangeNhostCallback, getToken, setToken, googleLoginUrl, type Config } from './api';
import { WeekPlanPanel, WorkoutBuilder, AnalysisPanel, StrengthPanel, NutritionPlanPanel, CoachBoard, WeatherCard } from './views-extra';

type Any = Record<string, any>;
const pad = (n: number) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const addDays = (s: string, n: number) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmt = (v: any, digits = 0) => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? '—' : new Intl.NumberFormat('it-IT', { maximumFractionDigits: digits }).format(Number(v));
const dateIt = (s: string) => { try { return new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(s + 'T12:00:00')); } catch { return s; } };
const sportOf = (a: Any) => a.sportGroup || a.group || 'Altro';

function wellness(state: Any): Any[] {
  return Array.isArray(state?.intervals?.wellness) ? [...state.intervals.wellness].sort((a, b) => String(a.date).localeCompare(String(b.date))) : [];
}
function latest(state: Any): Any {
  const w = wellness(state);
  return w[w.length - 1] || {};
}
function activities(state: Any): Any[] {
  return Array.isArray(state?.intervals?.activities) ? state.intervals.activities : [];
}
function events(state: Any): Any[] {
  return Array.isArray(state?.intervals?.events) ? state.intervals.events : [];
}
function checks(state: Any) {
  const w = latest(state);
  let score = 72;
  const sleep = Number(w.sleepHours);
  if (Number.isFinite(sleep) && sleep > 0) score += sleep >= 7.5 ? 10 : sleep >= 6.5 ? 4 : sleep < 6 ? -18 : -6;
  const hrv = Number(w.hrv);
  if (Number.isFinite(hrv) && hrv > 0) score += hrv >= 65 ? 6 : hrv < 55 ? -10 : 0;
  const rhr = Number(w.restingHr);
  if (Number.isFinite(rhr) && rhr > 55) score -= 8;
  const ctl = Number(w.ctl) || 44;
  const atl = Number(w.atl) || 44;
  const form = ctl - atl;
  if (form < -15) score -= 8;
  else if (form > 8) score += 6;
  const readiness = w.readiness != null && w.readiness >= 20 && w.readiness <= 100 ? Math.round(Number(w.readiness)) : Math.max(15, Math.min(98, Math.round(score)));
  return { score: readiness, sleep, hrv, rhr, ctl, atl, form, source: w.readiness != null && w.readiness >= 20 && w.readiness <= 100 ? 'Intervals' : 'stima' };
}
function weightOf(state: Any) {
  const rows: Any[] = [];
  wellness(state).forEach((w) => { if (w.weightKg != null) rows.push({ date: w.date, kg: Number(w.weightKg) }); });
  (state?.body?.measurements || []).forEach((m: Any) => { if (m.weightKg != null) rows.push({ date: m.date, kg: Number(m.weightKg) }); });
  rows.sort((a, b) => a.date.localeCompare(b.date));
  return rows[rows.length - 1] || null;
}
function todayEvents(state: Any) {
  return events(state).filter((e) => e.date === todayStr());
}
function todayMeals(state: Any) {
  const day = state?.nutrition?.[todayStr()] || {};
  const meals = Array.isArray(day.meals) ? day.meals : [];
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  meals.forEach((m: Any) => { t.kcal += Number(m.kcal) || 0; t.protein += Number(m.protein) || 0; t.carbs += Number(m.carbs) || 0; t.fat += Number(m.fat) || 0; });
  return { meals, kcal: Math.round(t.kcal), protein: Math.round(t.protein), carbs: Math.round(t.carbs), fat: Math.round(t.fat), waterMl: Number(day.waterMl) || 0 };
}
function targets(state: Any) {
  const wt = weightOf(state);
  const weight = wt?.kg ?? (Number(state?.profile?.weightKg) || 75);
  const height = Number(state?.profile?.heightCm) || 175;
  const age = new Date().getFullYear() - (Number(state?.profile?.birthYear) || 1990);
  const bmr = Math.max(900, Math.round(10 * weight + 6.25 * height - 5 * age + 5));
  const evs = todayEvents(state);
  const load = evs.reduce((s, e) => s + (Number(e.load) || 0), 0);
  const goal = state?.diet?.goal || 'performance';
  const adj = goal === 'cut' ? -400 : goal === 'gain' ? 250 : goal === 'performance' ? 100 : 0;
  const ck = Array.isArray(state?.diet?.checkins) ? state.diet.checkins.slice(-1)[0] : null;
  const ckAdj = Math.max(-300, Math.min(300, Number(ck?.deltaKcal) || 0));
  const ad = adaptiveTdee(state);
  const base = ad ? ad.tdee : Math.round(bmr * 1.2 + load * 8);
  const kcal = Math.max(1200, Math.round(base + adj + ckAdj));
  const protein = Math.round(weight * (Number(state?.diet?.proteinPerKg) || 1.8));
  const fat = Math.round(weight * (Number(state?.diet?.fatPerKg) || 0.9));
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { weight, bmr, load, kcal, protein, fat, carbs, goal, tdee: ad?.tdee || null, checkin: ckAdj };
}

function weightSeries(state: Any) {
  const m = new Map<string, number>();
  wellness(state).forEach((w) => { const v = Number(w.weightKg); if (w.weightKg != null && Number.isFinite(v)) m.set(String(w.date), v); });
  (state?.body?.measurements || []).forEach((x: Any) => { const v = Number(x.weightKg); if (x.weightKg != null && Number.isFinite(v)) m.set(String(x.date), v); });
  return [...m.entries()].map(([date, kg]) => ({ date, kg })).sort((a, b) => a.date.localeCompare(b.date));
}
function weightTrend(state: Any) {
  let ema: number | null = null;
  return weightSeries(state).map((x) => { ema = ema === null ? x.kg : ema + (x.kg - ema) * 0.25; return { ...x, ema }; });
}
function intakeByDay(state: Any) {
  const nut = state?.nutrition || {};
  return Object.keys(nut).map((date) => {
    const meals = Array.isArray(nut[date]?.meals) ? nut[date].meals : [];
    if (!meals.length) return null;
    const kcal = meals.reduce((s: number, m: Any) => s + (Number(m.kcal) || 0), 0);
    return { date, kcal: Math.round(kcal) };
  }).filter(Boolean).sort((a: Any, b: Any) => a.date.localeCompare(b.date)) as { date: string; kcal: number }[];
}
function adaptiveTdee(state: Any) {
  const ws = weightSeries(state);
  const ik = intakeByDay(state);
  if (ws.length < 3 || ik.length < 4) return null;
  const cutoff = addDays(todayStr(), -13);
  const w = ws.filter((x) => x.date >= cutoff);
  const k = ik.filter((x) => x.date >= cutoff);
  if (w.length < 3 || k.length < 4) return null;
  const first = w[0]; const last = w[w.length - 1];
  const spanDays = Math.max(1, Math.round((new Date(last.date + 'T12:00:00').getTime() - new Date(first.date + 'T12:00:00').getTime()) / 86400000));
  const deltaKg = last.kg - first.kg;
  const avgIntake = k.reduce((s, x) => s + x.kcal, 0) / k.length;
  const tdee = Math.round(avgIntake - (deltaKg * 7700) / spanDays);
  const lastCheck = (state?.diet?.checkins || []).slice(-1)[0] || null;
  return { tdee, avgIntake: Math.round(avgIntake), deltaKg: Math.round(deltaKg * 100) / 100, spanDays, from: first.date, to: last.date, samples: w.length, intakeDays: k.length, lastCheck };
}
function baseline(vals: number[], days = 28) {
  const v = vals.filter((x) => Number.isFinite(x)).slice(-days);
  if (v.length < 4) return null;
  const mean = v.reduce((s, x) => s + x, 0) / v.length;
  const sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, v.length - 1)) || 0;
  return { mean: Math.round(mean * 10) / 10, sd: Math.round(sd * 100) / 100, n: v.length };
}
function hrvStatus(state: Any) {
  const cutoff = addDays(todayStr(), -27);
  const rows = wellness(state).filter((w) => String(w.date) >= cutoff && w.hrv != null).map((w) => Number(w.hrv)).filter((v) => Number.isFinite(v));
  const b = baseline(rows, 28);
  if (!b || !rows.length) return null;
  const last = rows[rows.length - 1];
  const z = b.sd > 0 ? Math.round(((last - b.mean) / b.sd) * 10) / 10 : 0;
  return { ...b, last, z };
}
function sleepStatus(state: Any) {
  const cutoff = addDays(todayStr(), -6);
  const rows = wellness(state).filter((w) => String(w.date) >= cutoff && w.sleepHours != null).map((w) => Number(w.sleepHours)).filter((v) => Number.isFinite(v));
  if (!rows.length) return null;
  return { avg7: Math.round((rows.reduce((s, x) => s + x, 0) / rows.length) * 10) / 10, n: rows.length };
}

function Login({ config, onDemo, onGoogle, error, busy }: { config: Config; onDemo: (r: 'athlete' | 'coach' | 'owner') => void; onGoogle: () => void; error: string; busy: boolean }) {
  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="mark">HAH</div>
        <p className="kicker">HEALTH ATHLETE AI HUB</p>
        <h1>Il centro di controllo del tuo sport.</h1>
        <p className="lead">Atleta, coach, squadra. Collega i tuoi servizi, scegli il coach AI o umano, cambia idea quando vuoi. Tutto free.</p>
        {config.authUrl && config.backendReady && config.authReady ? (
          <button className="btn primary full" onClick={onGoogle} disabled={busy}>{busy ? 'Apro Google…' : 'Entra con Google'}</button>
        ) : config.authUrl && config.backendReady && !config.authReady ? (
          <p className="hint" role="status">Accesso sospeso: configura TOKEN_ENCRYPTION_KEY e NHOST_GRAPHQL_ADMIN_SECRET nelle chiavi server, poi ripubblica. La chiave AES deve contenere 32 byte (64 caratteri esadecimali o Base64).</p>
        ) : config.demo ? (
          <div className="demo-roles">
            <button className="role-card" onClick={() => onDemo('athlete')} disabled={busy}><strong>Atleta</strong><span>La tua plancia, il diario, il coach AI o umano.</span></button>
            <button className="role-card" onClick={() => onDemo('coach')} disabled={busy}><strong>Coach</strong><span>Roster, consensi, viste atleta e piani.</span></button>
            <button className="role-card" onClick={() => onDemo('owner')} disabled={busy}><strong>Squadra</strong><span>Team, inviti, libreria e calendario condiviso.</span></button>
          </div>
        ) : (
          <p className="hint" role="status">Accesso non disponibile: configura Nhost Auth e l'endpoint GraphQL; la demo è disattivata fuori dallo sviluppo locale.</p>
        )}
        {config.demo && <p className="hint">Modalità demo locale attiva: tutti i dati sono fittizi e non persistono.</p>}
        {error && <p className="error">{error}</p>}
        <div className="login-foot"><span>Free</span><span>Nhost Auth</span><span>Google OAuth</span><span>Byok AI</span></div>
      </div>
    </div>
  );
}

function WeekBars({ state }: { state: Any }) {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(todayStr(), i - 6));
  const vals = dates.map((d) => activities(state).filter((a) => a.date === d).reduce((s, a) => s + (Number(a.load) || 0), 0));
  const max = Math.max(60, ...vals);
  return (
    <div className="bars" aria-label="Carico ultimi 7 giorni">
      {dates.map((d, i) => (
        <div className={`bar-day${d === todayStr() ? ' today' : ''}`} key={d} title={`${dateIt(d)} · carico ${vals[i]}`}>
          <span className="bar-val">{vals[i] ? fmt(vals[i]) : ''}</span>
          <div className="bar-track"><span style={{ height: `${vals[i] ? Math.max(6, vals[i] / max * 100) : 0}%` }} /></div>
          <span className="bar-label">{d.slice(8)}</span>
        </div>
      ))}
    </div>
  );
}

function TodayView({ state, save, toast, onGoConnect }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void; onGoConnect: () => void }) {
  const w = latest(state);
  const r = checks(state);
  const acts = activities(state);
  const evs = todayEvents(state);
  const nut = todayMeals(state);
  const tg = targets(state);
  const wt = weightOf(state);
  const remaining = tg.kcal - nut.kcal;
  const noData = !acts.length && !wellness(state).length;
  if (noData) {
    return (
      <section>
        <div className="view-head"><p className="kicker">OGGI · {dateIt(todayStr())}</p><h1>La tua plancia è vuota.</h1><p>Collega Intervals.icu per portare allenamenti, sonno, wellness e calendario; oppure usa il diario e il coach locale.</p></div>
        <article className="card empty"><strong>Collega i tuoi servizi</strong><p>Intervals.icu, Open Food Facts e Open-Meteo sono free. Wellness Project e AI + Vitals sono opzionali.</p><button className="btn primary" onClick={onGoConnect}>Vai a Integrazioni</button></article>
      </section>
    );
  }
  return (
    <section>
      <div className="view-head"><p className="kicker">OGGI · {dateIt(todayStr())}</p><h1>Come stai oggi.</h1><p>{r.score >= 80 ? 'Pronto a spingere' : r.score >= 65 ? 'Giorno buono per lavorare' : r.score >= 50 ? 'Tieni la seduta controllata' : 'Meglio scaricare o Z2'}.</p></div>
      <div className="grid two">
        <article className="card ink">
          <div className="card-head"><span className="kicker">Pronto</span><span className="pill light">{r.source}</span></div>
          <div className="display">{r.score}<span className="unit">/100</span></div>
          <div className="metrics">
            <div><strong>{w.sleepHours != null ? `${fmt(w.sleepHours, 1)} h` : '—'}</strong><span>Sonno</span></div>
            <div><strong>{w.hrv != null ? `${fmt(w.hrv)} ms` : '—'}</strong><span>HRV</span></div>
            <div><strong>{w.restingHr != null ? `${fmt(w.restingHr)} bpm` : '—'}</strong><span>FC riposo</span></div>
          </div>
        </article>
        <WeatherCard state={state} save={save} toast={toast} />
      </div>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Oggi in programma</span><span className="pill">{evs.length ? `${evs.length} eventi` : 'Riposo'}</span></div>
          {evs.length ? evs.map((e: Any) => <div className="row" key={e.id}><span className="dot" /><div><strong>{e.name}</strong><p>{e.category || 'WORKOUT'}{e.load ? ` · carico ${fmt(e.load)}` : ''}</p></div></div>) : <p className="empty-mini">Nessuna sessione pianificata. Puoi aggiungerla dal calendario Intervals.icu.</p>}
          <div className="card-head" style={{ marginTop: 16 }}><span className="kicker">Carico settimana</span><span className="mini">{acts.length} attività recenti</span></div>
          <WeekBars state={state} />
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Bilancio energetico</span><span className="pill">{fmt(nut.kcal)} / {fmt(tg.kcal)} kcal</span></div>
          <div className="display sm">{remaining >= 0 ? fmt(remaining) : `+${fmt(Math.abs(remaining))}`}<span className="unit">kcal {remaining >= 0 ? 'rimaste' : 'oltre'}</span></div>
          <div className="macro"><div><span>Proteine</span><span>{fmt(nut.protein)} / {fmt(tg.protein)} g</span></div><div className="progress"><span style={{ width: `${Math.min(100, tg.protein ? nut.protein / tg.protein * 100 : 0)}%`, background: '#e76f51' }} /></div></div>
          <div className="macro"><div><span>Carboidrati</span><span>{fmt(nut.carbs)} / {fmt(tg.carbs)} g</span></div><div className="progress"><span style={{ width: `${Math.min(100, tg.carbs ? nut.carbs / tg.carbs * 100 : 0)}%`, background: '#2e6f4e' }} /></div></div>
          <div className="macro"><div><span>Grassi</span><span>{fmt(nut.fat)} / {fmt(tg.fat)} g</span></div><div className="progress"><span style={{ width: `${Math.min(100, tg.fat ? nut.fat / tg.fat * 100 : 0)}%`, background: '#d9a441' }} /></div></div>
          <p className="hint">Acqua {fmt(nut.waterMl)} / {fmt(state?.diet?.waterTargetMl || 2500)} ml. Carico di oggi {fmt(tg.load)}.</p>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Forma e peso</span><span className="pill">{wt ? `${fmt(wt.kg, 1)} kg` : '—'}</span></div>
          <div className="metrics"><div><strong>{fmt(r.ctl, 1)}</strong><span>Fitness</span></div><div><strong>{fmt(r.atl, 1)}</strong><span>Fatica</span></div><div><strong style={{ color: r.form >= 0 ? '#2e6f4e' : '#e76f51' }}>{r.form > 0 ? '+' : ''}{fmt(r.form, 1)}</strong><span>Forma</span></div></div>
          <p className="hint">Trend 14 giorni: sonno, HRV e FC a riposo. I numeri Intervals restano Intervals; le stime sono mie.</p>
        </article>
      </div>
      <article className="card">
        <div className="card-head"><span className="kicker">Ultime attività</span><span className="mini">{acts.length}</span></div>
        {acts.slice(0, 6).map((a: Any) => <div className="activity" key={a.id || `${a.date}-${a.name}`}><span className="sport">{sportOf(a).slice(0, 2).toUpperCase()}</span><div><strong>{a.name}</strong><p>{dateIt(a.date)} · {fmt(a.movingMin)} min · {fmt(a.distanceKm, 1)} km · carico {fmt(a.load)}</p></div></div>)}
      </article>
    </section>
  );
}

function TrainingView({ state, save, toast, refresh }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void; refresh: () => Promise<void> }) {
  const [sub, setSub] = useState('settimana');
  const acts = activities(state).slice(0, 12);
  const evs = events(state).filter((e) => e.date >= todayStr()).sort((a, b) => (a.date + (a.startTime || '')).localeCompare(b.date + (b.startTime || ''))).slice(0, 8);
  const sport = new Map<string, number>();
  acts.forEach((a) => sport.set(sportOf(a), (sport.get(sportOf(a)) || 0) + (Number(a.load) || 0)));
  return (
    <section>
      <div className="view-head"><p className="kicker">CARICO, CALENDARIO, ANALISI</p><h1>Allenamento.</h1><p>Tutte le discipline, non solo bici.</p></div>
      <div className="subtabs" role="tablist" aria-label="Sezioni allenamento">
        {[['settimana', 'Settimana'], ['builder', 'Builder'], ['analisi', 'Analisi'], ['forza', 'Forza'], ['board', 'Gare e gear']].map(([id, label]) => <button key={id} role="tab" aria-selected={sub === id} className={sub === id ? 'active' : ''} onClick={() => setSub(id)}>{label}</button>)}
      </div>
      {sub === 'settimana' && <div>
        <div className="grid two">
          <article className="card">
            <div className="card-head"><span className="kicker">Carico per sport</span><span className="mini">ultime attività</span></div>
            {[...sport.entries()].map(([g, l]) => <div className="macro" key={g}><div><span>{g}</span><span>{fmt(l)}</span></div><div className="progress"><span style={{ width: `${Math.min(100, l / Math.max(...sport.values(), 1) * 100)}%`, background: g === 'Corsa' ? '#e76f51' : g === 'Forza' ? '#6b4fa8' : '#2e6f4e' }} /></div></div>)}
            {!sport.size && <p className="empty-mini">Nessuna attività: collega Intervals.icu.</p>}
          </article>
          <article className="card">
            <div className="card-head"><span className="kicker">Prossimi allenamenti</span><span className="mini">{evs.length}</span></div>
            {evs.length ? evs.map((e) => <div className="event" key={e.id || `${e.date}-${e.name}`}><strong>{e.name}</strong><span>{dateIt(e.date)} {e.startTime || ''} · {e.category || 'WORKOUT'}{e.load ? ` · carico ${fmt(e.load)}` : ''}</span></div>) : <p className="empty-mini">Niente in calendario nei prossimi giorni.</p>}
          </article>
        </div>
        <WeekPlanPanel state={state} toast={toast} refresh={refresh} />
        <article className="card">
          <div className="card-head"><span className="kicker">Attività recenti</span><span className="mini">{acts.length}</span></div>
          {acts.length ? acts.map((a) => <div className="activity" key={a.id || `${a.date}-${a.name}`}><span className="sport">{sportOf(a).slice(0, 2).toUpperCase()}</span><div><strong>{a.name}</strong><p>{dateIt(a.date)} · {fmt(a.movingMin)} min · {fmt(a.distanceKm, 1)} km · {fmt(a.avgHr)} bpm · carico {fmt(a.load)}</p></div></div>) : <p className="empty-mini">Nessuna attività recente.</p>}
        </article>
      </div>}
      {sub === 'builder' && <WorkoutBuilder state={state} toast={toast} refresh={refresh} />}
      {sub === 'analisi' && <AnalysisPanel state={state} toast={toast} refresh={refresh} />}
      {sub === 'forza' && <StrengthPanel state={state} toast={toast} refresh={refresh} />}
      {sub === 'board' && <CoachBoard state={state} save={save} toast={toast} refresh={refresh} />}
    </section>
  );
}

function NutritionView({ state, save, toast }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void }) {
  const [sub, setSub] = useState('piano');
  const [q, setQ] = useState('');
  const [barcode, setBarcode] = useState('');
  const [mealType, setMealType] = useState('colazione');
  const [results, setResults] = useState<Any[]>([]);
  const [busy, setBusy] = useState(false);
  const [grams, setGrams] = useState('100');
  const diet = state?.diet || {};
  const [goal, setGoal] = useState(diet.goal || 'performance');
  const [ppk, setPpk] = useState(String(diet.proteinPerKg ?? 1.8));
  const [fpk, setFpk] = useState(String(diet.fatPerKg ?? 0.9));
  const [waterMl, setWaterMl] = useState(String(diet.waterTargetMl ?? 2500));
  const [ck, setCk] = useState('');
  const day = todayStr();
  const nut = todayMeals(state);
  const tg = targets(state);
  const ad = adaptiveTdee(state);
  async function search() {
    if (!q.trim() && !barcode.trim()) { toast('Scrivi un alimento o un barcode'); return; }
    setBusy(true);
    try { const data = await api(`/api/foods/search?q=${encodeURIComponent(q)}&barcode=${encodeURIComponent(barcode)}`); setResults(data.foods || []); if (!data.foods?.length) toast('Nessun alimento trovato'); }
    catch (e: any) { toast(e.message || 'Ricerca non riuscita'); }
    finally { setBusy(false); }
  }
  async function addFood(food: Any) {
    const g = Math.max(10, Math.min(2000, Number(grams) || 100));
    const f = g / 100;
    const scale = (v: Any) => v === null || v === undefined ? null : Math.round((Number(v) || 0) * f * 10) / 10;
    const old = state?.nutrition?.[day] || { meals: [], waterMl: 0 };
    const meals = [...(old.meals || []), { id: Math.random().toString(36).slice(2), meal: mealType, name: `${food.name} (${g} g)`, grams: g, kcal: Math.round((Number(food.kcal) || 0) * f), protein: scale(food.protein), carbs: scale(food.carbs), fat: scale(food.fat), fiber: scale(food.fiber), sugar: scale(food.sugar), sodium: scale(food.sodium), saturatedFat: scale(food.saturatedFat), caffeine: scale(food.caffeine) }];
    const next = { ...state, nutrition: { ...(state.nutrition || {}), [day]: { ...old, meals } } };
    await save(next);
    toast(`${food.name} (${g} g) aggiunto`);
  }
  async function saveDiet(e: FormEvent) {
    e.preventDefault();
    const n = (v: string, d: number) => { const x = Number(v); return Number.isFinite(x) ? x : d; };
    const next = { ...state, diet: { ...(state.diet || {}), goal, proteinPerKg: Math.min(4, Math.max(1, n(ppk, 1.8))), fatPerKg: Math.min(2, Math.max(0.4, n(fpk, 0.9))), waterTargetMl: Math.min(6000, Math.max(1000, n(waterMl, 2500))) } };
    await save(next);
    toast('Obiettivo aggiornato');
  }
  async function saveCheckin(e: FormEvent) {
    e.preventDefault();
    const delta = Math.max(-300, Math.min(300, Math.round(Number(ck) || 0)));
    const checkins = [...(state?.diet?.checkins || []), { date: day, deltaKcal: delta }].slice(-24);
    const next = { ...state, diet: { ...(state.diet || {}), checkins } };
    await save(next);
    setCk('');
    toast(`Check-in: ${delta >= 0 ? '+' : ''}${delta} kcal`);
  }
  async function addWater() {
    const old = state?.nutrition?.[day] || { meals: [], waterMl: 0 };
    const next = { ...state, nutrition: { ...(state.nutrition || {}), [day]: { ...old, waterMl: (Number(old.waterMl) || 0) + 250 } } };
    await save(next);
  }
  async function removeMeal(id: string) {
    const old = state?.nutrition?.[day] || { meals: [], waterMl: 0 };
    const next = { ...state, nutrition: { ...(state.nutrition || {}), [day]: { ...old, meals: (old.meals || []).filter((m: Any) => m.id !== id) } } };
    await save(next);
  }
  return (
    <section>
      <div className="view-head"><p className="kicker">CARBURANTE E DIETE</p><h1>Nutrizione.</h1><p>Il cibo segue l’allenamento: più carico, più carboidrati. Obiettivo {fmt(tg.kcal)} kcal{tg.tdee ? ` (stima TDEE ${fmt(tg.tdee)}${tg.checkin ? `, check-in ${tg.checkin > 0 ? '+' : ''}${tg.checkin}` : ''})` : ''}, P {fmt(tg.protein)} g, C {fmt(tg.carbs)} g, G {fmt(tg.fat)} g.{tg.load >= 60 ? ' Giorno duro: più carboidrati.' : ''}</p></div>
      <div className="subtabs" role="tablist" aria-label="Sezioni nutrizione">
        {[['piano', 'Piano e gara'], ['diario', 'Diario']].map(([id, label]) => <button key={id} role="tab" aria-selected={sub === id} className={sub === id ? 'active' : ''} onClick={() => setSub(id)}>{label}</button>)}
      </div>
      {sub === 'piano' && <NutritionPlanPanel state={state} save={save} toast={toast} />}
      {sub === 'diario' && <div>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Oggi</span><span className="pill">{fmt(nut.kcal)} kcal</span></div>
          <div className="display sm">{nut.kcal - tg.kcal <= 0 ? fmt(tg.kcal - nut.kcal) : `+${fmt(nut.kcal - tg.kcal)}`}<span className="unit">kcal {nut.kcal <= tg.kcal ? 'rimaste' : 'oltre'}</span></div>
          <div className="macro"><div><span>Proteine</span><span>{fmt(nut.protein)} / {fmt(tg.protein)} g</span></div><div className="progress"><span style={{ width: `${Math.min(100, tg.protein ? nut.protein / tg.protein * 100 : 0)}%`, background: '#e76f51' }} /></div></div>
          <div className="macro"><div><span>Carboidrati</span><span>{fmt(nut.carbs)} / {fmt(tg.carbs)} g</span></div><div className="progress"><span style={{ width: `${Math.min(100, tg.carbs ? nut.carbs / tg.carbs * 100 : 0)}%`, background: '#2e6f4e' }} /></div></div>
          <div className="macro"><div><span>Grassi</span><span>{fmt(nut.fat)} / {fmt(tg.fat)} g</span></div><div className="progress"><span style={{ width: `${Math.min(100, tg.fat ? nut.fat / tg.fat * 100 : 0)}%`, background: '#d9a441' }} /></div></div>
          <div className="row" style={{ marginTop: 14 }}><button className="btn small" onClick={addWater}>+250 ml acqua</button><span className="mini">{fmt(nut.waterMl)} ml</span></div>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Aggiungi cibo</span><span className="mini">Open Food Facts free</span></div>
          <div className="form-row"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca alimento (es. yogurt greco)" /><input value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="Barcode" inputMode="numeric" /></div>
          <div className="row"><select value={mealType} onChange={(e) => setMealType(e.target.value)}><option value="colazione">Colazione</option><option value="pranzo">Pranzo</option><option value="cena">Cena</option><option value="spuntino">Spuntino</option></select><input value={grams} onChange={(e) => setGrams(e.target.value)} placeholder="Porzione g" inputMode="numeric" style={{ maxWidth: 110 }} /><button className="btn primary" onClick={search} disabled={busy}>{busy ? 'Cerco…' : 'Cerca'}</button></div>
          {results.length > 0 && <div className="search-results">{results.slice(0, 8).map((f, i) => <button className="food-result" key={`${f.barcode || f.name}-${i}`} onClick={() => addFood(f)}><strong>{f.name}</strong><span>{f.brand || 'Open Food Facts'} · {fmt(f.kcal)} kcal · P {fmt(f.protein)} C {fmt(f.carbs)} G {fmt(f.fat)}{f.fiber != null ? ` · fibre ${fmt(f.fiber, 1)}` : ''}{f.sodium != null ? ` · sodio ${fmt(f.sodium, 2)}` : ''}</span></button>)}</div>}
          <p className="hint">Per 100 g. Open Food Facts è crowd-sourced: controlla l’etichetta. I cibi personalizzati si salvano nel tuo profilo.</p>
        </article>
      </div>
      <article className="card">
        <div className="card-head"><span className="kicker">Pasti di oggi</span><span className="mini">{nut.meals.length}</span></div>
        {nut.meals.length ? nut.meals.map((m: Any) => <div className="meal" key={m.id}><div><strong>{m.name}</strong><span>{m.meal} · {fmt(m.kcal)} kcal · P {fmt(m.protein)} · C {fmt(m.carbs)} · G {fmt(m.fat)}</span></div><button className="x" onClick={() => removeMeal(m.id)} aria-label={`Elimina ${m.name}`}>×</button></div>) : <p className="empty-mini">Nessun pasto registrato oggi.</p>}
      </article>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Spesa energetica</span><span className="pill">stima</span></div>
          {ad ? <div>
            <div className="display sm">{fmt(ad.tdee)}<span className="unit">kcal / giorno</span></div>
            <p className="hint">Media assunzioni {fmt(ad.avgIntake)} kcal su {ad.intakeDays} giorni; peso {ad.deltaKg > 0 ? '+' : ''}{fmt(ad.deltaKg, 2)} kg dal {dateIt(ad.from)} al {dateIt(ad.to)} ({ad.samples} pesate). È una stima dai tuoi dati, non un valore clinico.</p>
            <form onSubmit={saveCheckin} className="form-row"><input value={ck} onChange={(e) => setCk(e.target.value)} placeholder="Correzione kcal (-300…300)" inputMode="numeric" /><button className="btn" type="submit">Salva check-in</button></form>
            {ad.lastCheck && <p className="hint">Ultimo check-in {dateIt(ad.lastCheck.date)}: {Number(ad.lastCheck.deltaKcal) >= 0 ? '+' : ''}{fmt(ad.lastCheck.deltaKcal)} kcal applicati all’obiettivo.</p>}
          </div> : <p className="empty-mini">Servono almeno 4 giorni di diario e 3 pesate negli ultimi 14 giorni: la stima TDEE compare qui.</p>}
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Obiettivo e macro</span></div>
          <form onSubmit={saveDiet} className="form">
            <div className="form-row"><select value={goal} onChange={(e) => setGoal(e.target.value)}><option value="performance">Performance</option><option value="maintain">Mantenimento</option><option value="cut">Cut</option><option value="gain">Massa</option></select><label>Proteine g/kg<input type="number" step="0.1" value={ppk} onChange={(e) => setPpk(e.target.value)} /></label></div>
            <div className="form-row"><label>Grassi g/kg<input type="number" step="0.1" value={fpk} onChange={(e) => setFpk(e.target.value)} /></label><label>Acqua ml<input type="number" step="100" value={waterMl} onChange={(e) => setWaterMl(e.target.value)} /></label></div>
            <button className="btn primary" type="submit">Salva obiettivo</button>
          </form>
        </article>
      </div>
      </div>}
    </section>
  );
}

function BodyView({ state, save, toast }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void }) {
  const wt = weightOf(state);
  const rows = Array.isArray(state?.body?.measurements) ? [...state.body.measurements].sort((a, b) => String(b.date).localeCompare(String(a.date))) : [];
  const trend = weightTrend(state);
  const lastTrend = trend[trend.length - 1] || null;
  const hrv = hrvStatus(state);
  const sl = sleepStatus(state);
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const num = (v: any) => { const s = String(v || '').trim(); const n = Number(s); return s && Number.isFinite(n) ? n : null; };
    const item = { id: Math.random().toString(36).slice(2), date: String(fd.get('date') || todayStr()), weightKg: num(fd.get('weightKg')), waistCm: num(fd.get('waistCm')), chestCm: num(fd.get('chestCm')), notes: String(fd.get('notes') || '') };
    if (item.weightKg == null && item.waistCm == null && item.chestCm == null) { toast('Aggiungi almeno una misura'); return; }
    const next = { ...state, body: { ...(state.body || {}), measurements: [...rows, item] } };
    await save(next);
    e.currentTarget.reset();
    toast('Misura salvata');
  }
  async function del(id: string) {
    const next = { ...state, body: { ...(state.body || {}), measurements: rows.filter((r: Any) => r.id !== id) } };
    await save(next);
  }
  return (
    <section>
      <div className="view-head"><p className="kicker">PESO, MISURE, PROFILO</p><h1>Corpo.</h1><p>La tendenza conta più del singolo numero.</p></div>
      <div className="grid two">
        <article className="card"><div className="card-head"><span className="kicker">Peso</span><span className="pill">{wt ? `${fmt(wt.kg, 1)} kg` : '—'}</span></div><div className="display">{wt ? fmt(wt.kg, 1) : '—'}<span className="unit">kg</span></div><p className="hint">{wt ? `Ultima misura ${dateIt(wt.date)}.` : 'Aggiungi una misura o sincronizza Intervals.'}</p></article>
        <article className="card">
          <div className="card-head"><span className="kicker">Aggiungi misura</span></div>
          <form onSubmit={add} className="form">
            <div className="form-row"><label>Data<input type="date" name="date" defaultValue={todayStr()} /></label><label>Peso kg<input type="number" step="0.1" name="weightKg" placeholder="75.0" /></label></div>
            <div className="form-row"><label>Vita cm<input type="number" step="0.5" name="waistCm" placeholder="82" /></label><label>Torace cm<input type="number" step="0.5" name="chestCm" placeholder="98" /></label></div>
            <label>Note<input name="notes" placeholder="Mattino, a digiuno" /></label>
            <button className="btn primary" type="submit">Salva misura</button>
          </form>
        </article>
      </div>
      <article className="card">
        <div className="card-head"><span className="kicker">Recupero e tendenze</span><span className="mini">ultimi 28 giorni</span></div>
        {hrv ? <div className="metrics"><div><strong>{fmt(hrv.last, 0)} ms</strong><span>HRV oggi</span></div><div><strong style={{ color: hrv.z >= -0.5 ? '#2e6f4e' : '#e76f51' }}>{hrv.z > 0 ? '+' : ''}{fmt(hrv.z, 1)}</strong><span>Z-score</span></div><div><strong>{fmt(hrv.mean, 1)} ± {fmt(hrv.sd, 1)}</strong><span>Baseline {hrv.n} g</span></div></div> : <p className="empty-mini">Servono 7 giorni di HRV: la baseline a 28 giorni compare qui.</p>}
        <p className="hint">Sonno medio 7 g: {sl ? `${fmt(sl.avg7, 1)} h (${sl.n} notti)` : '—'}. Peso: {lastTrend ? `${fmt(lastTrend.kg, 1)} kg · trend EMA ${fmt(lastTrend.ema, 1)} kg` : '—'}. L’EMA pesa di più i giorni recenti; i numeri Intervals restano Intervals, le stime sono marcate.</p>
      </article>
      <article className="card">
        <div className="card-head"><span className="kicker">Misure recenti</span><span className="mini">{rows.length}</span></div>
        {rows.length ? rows.slice(0, 12).map((m: Any) => <div className="meal" key={m.id}><div><strong>{dateIt(m.date)}</strong><span>{[m.weightKg != null ? `${fmt(m.weightKg, 1)} kg` : '', m.waistCm != null ? `vita ${fmt(m.waistCm, 1)} cm` : '', m.chestCm != null ? `torace ${fmt(m.chestCm, 1)} cm` : '', m.notes].filter(Boolean).join(' · ')}</span></div><button className="x" onClick={() => del(m.id)} aria-label="Elimina misura">×</button></div>) : <p className="empty-mini">Nessuna misura manuale.</p>}
      </article>
    </section>
  );
}

function ChatPanel({ providers, threads, threadId, setThreadId, messages, setMessages, onRefresh, toast }: { providers: Any[]; threads: Any[]; threadId: string | null; setThreadId: (s: string | null) => void; messages: Any[]; setMessages: (a: Any[]) => void; onRefresh: () => Promise<void>; toast: (s: string) => void }) {
  const [text, setText] = useState('');
  const [providerId, setProviderId] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!threadId) { setMessages([]); return; }
    api(`/api/chat/threads/${threadId}`).then((d) => setMessages(d.messages || [])).catch(() => setMessages([]));
  }, [threadId]);
  async function openThread(id: string) { setThreadId(id); }
  async function newThread() {
    try { const d = await api('/api/chat/threads', { method: 'POST', body: JSON.stringify({ title: 'Coach', providerId: providerId || null }) }); setThreadId(d.thread.id); setMessages([]); await onRefresh(); }
    catch (e: any) { toast(e.message); }
  }
  async function send() {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      let tid = threadId;
      if (!tid) {
        const c = await api('/api/chat/threads', { method: 'POST', body: JSON.stringify({ title: 'Coach', providerId: providerId || null }) });
        tid = c.thread.id; setThreadId(tid); await onRefresh();
      }
      const msg = text.trim(); setText('');
      setMessages([...messages, { id: `local-${Date.now()}`, role: 'user', content: msg }]);
      const d = await api(`/api/chat/threads/${tid}/messages`, { method: 'POST', body: JSON.stringify({ content: msg, providerId: providerId || null }) });
      setMessages(d.messages || []);
      await onRefresh();
    } catch (e: any) { toast(e.message || 'Chat non riuscita'); }
    finally { setBusy(false); }
  }
  return (
    <article className="card">
      <div className="card-head"><span className="kicker">Coach AI</span><button className="btn small" onClick={newThread}>Nuova chat</button></div>
      <div className="chat-layout">
        <div className="threads">{threads.length ? threads.map((t) => <button key={t.id} className={`thread${threadId === t.id ? ' active' : ''}`} onClick={() => openThread(t.id)}>{t.title}</button>) : <p className="empty-mini">Nessun thread: scrivi la prima domanda.</p>}</div>
        <div className="chat">
          <div className="messages">{messages.length ? messages.map((m: Any) => <div className={`msg ${m.role}`} key={m.id}><strong>{m.role === 'user' ? 'Tu' : 'Coach'}</strong><p>{m.content}</p></div>) : <p className="empty-mini">Chiedi: “Come sto oggi?”, “Adatta la settimana”, “Cosa mangio prima della soglia?”. Il coach locale funziona senza chiave; con un provider usi la tua API key.</p>}</div>
          <div className="chat-input"><textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Scrivi al coach…" /><select value={providerId} onChange={(e) => setProviderId(e.target.value)}><option value="">Coach locale</option>{providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><button className="btn primary" onClick={send} disabled={busy}>{busy ? '…' : 'Invia'}</button></div>
        </div>
      </div>
    </article>
  );
}

function CoachView({ me, state, onRefresh, toast, threads, setThreads, threadId, setThreadId, messages, setMessages, coachAthlete, setCoachAthlete }: { me: Any; state: Any; onRefresh: () => Promise<void>; toast: (s: string) => void; threads: Any[]; setThreads: (a: Any[]) => void; threadId: string | null; setThreadId: (s: string | null) => void; messages: Any[]; setMessages: (a: Any[]) => void; coachAthlete: Any; setCoachAthlete: (a: Any) => void }) {
  const [mode, setMode] = useState(me.profile?.mode || 'solo');
  const [code, setCode] = useState('');
  const [invite, setInvite] = useState<Any>(null);
  const [roster, setRoster] = useState<Any[]>([]);
  const [pName, setPName] = useState('');
  const [pKind, setPKind] = useState('openai');
  const [pBase, setPBase] = useState('');
  const [pModel, setPModel] = useState('');
  const [pKey, setPKey] = useState('');
  const [scopeDrafts, setScopeDrafts] = useState<Record<string, string[]>>({});
  useEffect(() => { coachRoster(); }, []);
  async function saveMode(v: string) { setMode(v); try { await api('/api/profile', { method: 'PATCH', body: JSON.stringify({ mode: v }) }); await onRefresh(); toast(`Modalità: ${v}`); } catch (e: any) { toast(e.message); } }
  async function inviteCoach() { try { const d = await api('/api/coach/invite', { method: 'POST' }); setInvite(d.link); if (!d.existing) toast('Codice invito creato'); else toast('Hai già un coach attivo'); } catch (e: any) { toast(e.message); } }
  async function acceptCode() { if (!code.trim()) return; try { await api('/api/coach/accept', { method: 'POST', body: JSON.stringify({ code }) }); setCode(''); toast('Coach collegato'); await onRefresh(); } catch (e: any) { toast(e.message); } }
  async function revoke(id: string) { try { await api(`/api/coach/revoke/${id}`, { method: 'POST' }); toast('Consenso revocato'); await onRefresh(); } catch (e: any) { toast(e.message); } }
  async function consent(linkId: string, scopes: string[]) {
    try {
      await api(`/api/coach/consent/${linkId}`, { method: 'POST', body: JSON.stringify({ scopes }) });
      await onRefresh();
      setScopeDrafts((drafts) => { const next = { ...drafts }; delete next[linkId]; return next; });
      toast('Consensi aggiornati');
    } catch (e: any) { toast(e.message); }
  }
  async function coachRoster() { try { const d = await api('/api/coach/roster'); setRoster(d.roster || []); } catch { setRoster([]); } }
  async function openAthlete(id: string) { try { const d = await api(`/api/coach/athlete/${id}`); setCoachAthlete(d); } catch (e: any) { toast(e.message); } }
  async function addProvider() {
    if (!pName.trim()) { toast('Dai un nome al provider'); return; }
    try {
      await api('/api/ai/providers', { method: 'POST', body: JSON.stringify({ name: pName, kind: pKind, baseUrl: pBase, model: pModel, apiKey: pKey }) });
      setPName(''); setPKey(''); setPBase(''); setPModel('');
      toast('Provider salvato'); await onRefresh();
    } catch (e: any) { toast(e.message); }
  }
  async function delProvider(id: string) { try { await api(`/api/ai/providers/${id}`, { method: 'DELETE' }); toast('Provider rimosso'); await onRefresh(); } catch (e: any) { toast(e.message); } }
  const links = me.links || [];
  const scopeLabels: Record<string, string> = { activities: 'Allenamenti', wellness: 'Benessere e corpo', nutrition: 'Nutrizione', notes: 'Regole e note', chat: 'Chat AI', plans: 'Piani' };
  const allScopes = Object.keys(scopeLabels);
  return (
    <section>
      <div className="view-head"><p className="kicker">IL TUO METODO</p><h1>Coach.</h1><p>Scegli come farti seguire: da solo, con il coach AI, con un coach umano o in squadra. Cambia quando vuoi.</p></div>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Modalità</span><span className="pill">{mode}</span></div>
          <div className="mode-grid">{[['solo', 'Solo'], ['ai', 'Coach AI'], ['coach', 'Coach umano'], ['team', 'Squadra']].map(([v, l]) => <button key={v} className={`mode${mode === v ? ' active' : ''}`} onClick={() => saveMode(v)}>{l}</button>)}</div>
          <p className="hint">Puoi cambiare idea: i dati restano nel tuo profilo e decidi tu quali condividere.</p>
          <div className="card-head" style={{ marginTop: 16 }}><span className="kicker">Coach umano</span></div>
          <div className="row"><button className="btn" onClick={inviteCoach}>Crea invito per un coach</button></div>
          {invite && <div className="code-box"><span>{invite.inviteCode || invite.code || '—'}</span><small>Il coach lo inserisce in “Accetta codice coach”.</small></div>}
          {links.length > 0 && <div style={{ marginTop: 12 }}>{links.map((l: Any) => {
            const selectedScopes: string[] = scopeDrafts[l.id] ?? l.scopes ?? [];
            return <div className="coach-link" key={l.id}>
              <div className="coach-link-main"><strong>{l.coach?.displayName || l.coach?.email || (l.status === 'pending' ? 'Invito in attesa' : 'Coach')}</strong><span>{l.status}{l.inviteCode ? ` · ${l.inviteCode}` : ''}</span>
                {l.status === 'active' && <fieldset className="consent-list"><legend>Ambiti condivisi</legend>{allScopes.map((scope) => <label key={scope}><input type="checkbox" checked={selectedScopes.includes(scope)} onChange={(e) => setScopeDrafts((drafts) => { const current = drafts[l.id] ?? l.scopes ?? []; return { ...drafts, [l.id]: e.target.checked ? [...current, scope] : current.filter((item: string) => item !== scope) }; })} />{scopeLabels[scope]}</label>)}</fieldset>}
              </div>
              {l.status === 'active' && <div className="row"><button className="btn small" onClick={() => consent(l.id, selectedScopes)} disabled={!scopeDrafts[l.id]} aria-label="Salva gli ambiti condivisi">Salva</button><button className="x" onClick={() => revoke(l.id)} aria-label="Revoca accesso al coach">×</button></div>}
            </div>;
          })}</div>}
          <div className="form-row" style={{ marginTop: 12 }}><input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Codice coach" /><button className="btn" onClick={acceptCode}>Accetta codice coach</button></div>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">I tuoi coach AI</span><span className="mini">BYOK · free</span></div>
          {me.aiProviders?.length ? me.aiProviders.map((p: Any) => <div className="link-row" key={p.id}><div><strong>{p.name}</strong><span>{p.kind}{p.model ? ` · ${p.model}` : ''}{p.hasKey ? ' · chiave salvata' : ''}</span></div>{p.kind !== 'local' && <button className="x" onClick={() => delProvider(p.id)}>Rimuovi</button>}</div>) : <p className="empty-mini">Nessun provider: il Coach locale è sempre disponibile, gratis.</p>}
          <div className="form" style={{ marginTop: 12 }}>
            <div className="form-row"><input value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Nome (es. Claude)" /><select value={pKind} onChange={(e) => setPKind(e.target.value)}><option value="openai">OpenAI</option><option value="anthropic">Anthropic Claude</option><option value="google">Google Gemini</option><option value="groq">Groq</option><option value="openrouter">OpenRouter</option><option value="mistral">Mistral</option></select></div>
            <div className="form-row"><input value={pBase} onChange={(e) => setPBase(e.target.value)} placeholder="Base URL ufficiale provider (opzionale)" /><input value={pModel} onChange={(e) => setPModel(e.target.value)} placeholder="Modello (es. claude-3-5-haiku-latest)" /></div>
            <input type="password" value={pKey} onChange={(e) => setPKey(e.target.value)} placeholder="API key (resta cifrata sul server)" autoComplete="off" />
            <button className="btn primary" onClick={addProvider}>Salva provider</button>
          </div>
          <p className="hint">Le chiavi restano cifrate e non tornano al browser. Il coach locale non usa chiavi né rete; per sicurezza il server accetta solo gli endpoint ufficiali HTTPS dei provider supportati.</p>
        </article>
      </div>
      <ChatPanel providers={me.aiProviders || []} threads={threads} threadId={threadId} setThreadId={setThreadId} messages={messages} setMessages={setMessages} onRefresh={onRefresh} toast={toast} />
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Roster coach</span><button className="btn small" onClick={coachRoster}>Aggiorna</button></div>
          {roster.length ? roster.map((r: Any) => <div className="link-row" key={r.id}><div><strong>{r.athlete?.displayName || 'Atleta'}</strong><span>{r.scopes?.join(', ') || 'nessuno scope'}</span></div><button className="btn small" onClick={() => openAthlete(r.athleteId)}>Apri</button></div>) : <p className="empty-mini">Nessun atleta collegato. Un atleta ti crea un codice invito e tu lo accetti qui sopra.</p>}
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Atleta condiviso</span><span className="pill">{coachAthlete ? 'consentito' : '—'}</span></div>
          {coachAthlete ? <div><strong>{coachAthlete.profile?.displayName || 'Atleta'}</strong><p className="hint">Scope: {coachAthlete.scopes?.join(', ')}</p><p className="hint">Attività: {coachAthlete.state?.intervals?.activities?.length || 0} · wellness: {coachAthlete.state?.intervals?.wellness?.length || 0} · pasti oggi: {coachAthlete.state?.nutrition?.[todayStr()]?.meals?.length || 0}</p></div> : <p className="empty-mini">Apri un atleta dal roster per vedere solo i dati consentiti.</p>}
        </article>
      </div>
    </section>
  );
}

function ConnectView({ me, state, setState, onRefresh, toast }: { me: Any; state: Any; setState: (s: Any) => void; onRefresh: () => Promise<void>; toast: (s: string) => void }) {
  const [athleteId, setAthleteId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const conns = me.connections || [];
  const intervals = conns.find((c: Any) => c.provider === 'intervals');
  async function connect(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    try {
      const d = await api('/api/connections/intervals', { method: 'POST', body: JSON.stringify({ athleteId, apiKey }) });
      setState(d.state || state); setAthleteId(''); setApiKey('');
      toast('Intervals.icu collegato e sincronizzato'); await onRefresh();
    } catch (err: any) { toast(err.message || 'Connessione non riuscita'); }
    finally { setBusy(false); }
  }
  async function sync() { setBusy(true); try { const d = await api('/api/connections/intervals/sync', { method: 'POST' }); setState(d.state || state); toast(d.demo ? 'Dati demo già aggiornati' : 'Sync completato'); await onRefresh(); } catch (err: any) { toast(err.message || 'Sync non riuscita'); } finally { setBusy(false); } }
  async function disconnect() { try { await api('/api/connections/intervals', { method: 'DELETE' }); toast('Intervals.icu scollegato'); await onRefresh(); } catch (err: any) { toast(err.message); } }
  async function copyText(t: string, label: string) { try { await navigator.clipboard.writeText(t); toast(label); } catch { toast('Copia non riuscita'); } }
  return (
    <section>
      <div className="view-head"><p className="kicker">COLLEGAMENTI E DATI</p><h1>Integrazioni.</h1><p>Ogni utente collega i propri servizi. Token cifrati sul server, mai nel browser. Free.</p></div>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Intervals.icu</span><span className={`pill${intervals ? ' good' : ''}`}>{intervals ? 'Collegato' : 'Da collegare'}</span></div>
          {intervals?.demo ? <p className="hint">Connessione demo: i dati qui sono di esempio. Con la tua API key reale, Intervals.icu porta wellness, attività e calendario.</p> : <form onSubmit={connect} className="form"><label>Athlete ID<input value={athleteId} onChange={(e) => setAthleteId(e.target.value)} placeholder="i123456" autoComplete="off" /></label><label>API key<input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="La tua API key personale" autoComplete="off" /></label><div className="row"><button className="btn primary" type="submit" disabled={busy}>{busy ? 'Sincronizzo…' : 'Collega e sincronizza'}</button>{intervals && <button type="button" className="btn" onClick={sync} disabled={busy}>Sync ora</button>}</div></form>}
          {intervals && <div className="row" style={{ marginTop: 12 }}><span className="mini">Ultimo sync: {intervals.lastSyncAt ? dateIt(String(intervals.lastSyncAt).slice(0, 10)) : '—'}</span><button className="btn small" onClick={disconnect}>Scollega</button></div>}
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Fonti gratuite</span><span className="pill good">Senza chiave</span></div>
          <div className="activity"><span className="sport">OF</span><div><strong>Open Food Facts</strong><p>Ricerca cibo e barcode, macros e micro, Nutri-Score. Chiamato dal server, nessuna chiave.</p></div></div>
          <div className="activity"><span className="sport">OM</span><div><strong>Open-Meteo</strong><p>Meteo, pioggia, vento e qualità dell’aria per uscite e gare. Chiamato dal server, nessuna chiave.</p></div></div>
          <div className="activity"><span className="sport">WP</span><div><strong>Wellness Project MCP</strong><p>MCP remoto free Basic (OAuth): 85 tool, 15 widget, fonti salute; 3 analisi al giorno. Endpoint: wellnessproject.ai/api/mcp.</p></div></div>
          <div className="activity"><span className="sport">AV</span><div><strong>AI + Vitals MCP</strong><p>MCP remoto gratis in beta: 1 tool, 7 giorni contro 4 settimane; Apple Health o Oura. Endpoint: aiplusvitals.com/mcp.</p></div></div>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">MCP per il coach</span><span className={`pill${me.mcp?.token ? ' good' : ''}`}>{me.mcp?.token ? 'Pronto' : '—'}</span></div>
          {me.mcp?.url ? <div>
            <div className="link-row"><div><strong>URL</strong><span>{me.mcp.url}</span></div><button className="btn small" onClick={() => copyText(me.mcp.url, 'URL MCP copiato')}>Copia</button></div>
            <div className="link-row"><div><strong>Token</strong><span>{me.mcp.token}</span></div><button className="btn small" onClick={() => copyText(me.mcp.token, 'Token MCP copiato')}>Copia</button></div>
            <p className="hint">In FreeMilk → Integrazioni → Aggiungi MCP Server: incolla l’URL e, come chiave, il token (header X-API-Key o Bearer). Accesso in sola lettura a oggi, settimana, attività, pasti e piano.</p>
          </div> : <p className="empty-mini">Accedi per ottenere URL e token MCP.</p>}
        </article>
      </div>
      <article className="card">
        <div className="card-head"><span className="kicker">Stato connessioni</span><span className="mini">{conns.length}</span></div>
        {conns.length ? conns.map((c: Any) => <div className="link-row" key={c.id || c.provider}><div><strong>{c.provider}</strong><span>{c.status} · {c.category}{c.lastSyncAt ? ` · ${dateIt(String(c.lastSyncAt).slice(0, 10))}` : ''}</span></div></div>) : <p className="empty-mini">Nessuna connessione. Collega Intervals.icu per iniziare.</p>}
        {me.encryption?.ephemeral && <p className="hint" style={{ color: '#c0392b' }}>TOKEN_ENCRYPTION_KEY non impostata: in sviluppo i nuovi token usano una chiave temporanea e si perdono al riavvio. In produzione login e nuove cifrature restano disattivati finché non la imposti.</p>}
      </article>
    </section>
  );
}

function TeamView({ me, onRefresh, toast }: { me: Any; onRefresh: () => Promise<void>; toast: (s: string) => void }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const teams = me.teams || [];
  async function create(e: FormEvent) { e.preventDefault(); if (!name.trim()) return; try { await api('/api/teams', { method: 'POST', body: JSON.stringify({ name }) }); setName(''); toast('Squadra creata'); await onRefresh(); } catch (err: any) { toast(err.message); } }
  async function join(e: FormEvent) { e.preventDefault(); if (!code.trim()) return; try { await api('/api/teams/join', { method: 'POST', body: JSON.stringify({ code }) }); setCode(''); toast('Entrato nella squadra'); await onRefresh(); } catch (err: any) { toast(err.message); } }
  return (
    <section>
      <div className="view-head"><p className="kicker">SQUADRE</p><h1>Team.</h1><p>Inviti, roster, ruoli. Free, senza pagamenti.</p></div>
      <div className="grid two">
        <article className="card"><div className="card-head"><span className="kicker">Crea squadra</span></div><form onSubmit={create} className="form"><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome squadra" /><button className="btn primary">Crea</button></form></article>
        <article className="card"><div className="card-head"><span className="kicker">Entra con codice</span></div><form onSubmit={join} className="form"><input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Codice invito" /><button className="btn">Entra</button></form></article>
      </div>
      {teams.length ? teams.map((t: Any) => <article className="card" key={t.id}><div className="card-head"><span className="kicker">{t.name}</span><span className="pill">codice {t.inviteCode}</span></div><p className="hint">{t.members?.length || 0} membri: {(t.members || []).map((m: Any) => `${m.profile?.displayName || 'Atleta'} (${m.role})`).join(', ')}</p></article>) : <article className="card"><p className="empty-mini">Nessuna squadra. Creane una o entra con un codice.</p></article>}
    </section>
  );
}

export default function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [me, setMe] = useState<Any>(null);
  const [state, setState] = useState<Any>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [authError, setAuthError] = useState('');
  const [tab, setTab] = useState('today');
  const [toast, setToast] = useState('');
  const [threads, setThreads] = useState<Any[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Any[]>([]);
  const [coachAthlete, setCoachAthlete] = useState<Any>(null);

  function notify(msg: string) { setToast(msg); window.setTimeout(() => setToast(''), 3200); }
  async function loadMe() {
    const m = await api('/api/me');
    setMe(m);
    setThreads(m.threads || []);
    const s = await api('/api/state');
    setState(s.state || {});
  }
  useEffect(() => {
    (async () => {
      try {
        const c = await loadConfig();
        setConfig(c);
        if (window.location.pathname === '/auth/callback') {
          try {
            const ok = await exchangeNhostCallback();
            if (!ok) setAuthError('Callback Nhost senza codice PKCE: riprova il login.');
            else await loadMe();
          } catch (e: any) { setAuthError(e.message || 'Scambio Nhost non riuscito'); }
        } else if (getToken() || c.nhostConfigured) {
          try { await loadMe(); }
          catch (e: any) { if (e.status !== 401) throw e; }
        }
      } catch (e: any) { setError(e.message || 'Errore di avvio'); }
      finally { setLoading(false); }
    })();
  }, []);
  async function loginDemo(role: 'athlete' | 'coach' | 'owner') {
    setBusy(true); setAuthError('');
    try { await demoLogin(role); await loadMe(); }
    catch (e: any) { setAuthError(e.message || 'Login demo non riuscito'); }
    finally { setBusy(false); }
  }
  async function loginGoogle() {
    if (!config?.authUrl) return;
    setBusy(true); setAuthError('');
    try { window.location.href = await googleLoginUrl(config.authUrl); }
    catch (e: any) { setAuthError(e.message || 'Login Google non riuscito'); setBusy(false); }
  }
  async function logout() {
    try { await api('/api/auth/logout', { method: 'POST' }); }
    catch (e: any) { notify(e.message || 'Logout non riuscito'); return; }
    setToken(null); setMe(null); setState({}); setThreads([]); setThreadId(null); setMessages([]); setCoachAthlete(null); setTab('today');
  }
  async function saveState(s: Any) {
    setState(s);
    try { await api('/api/state', { method: 'PUT', body: JSON.stringify({ state: s }) }); }
    catch (e: any) { notify(e.message || 'Salvataggio non riuscito'); throw e; }
  }
  async function refresh() { try { await loadMe(); } catch (e: any) { notify(e.message); } }

  if (loading) return <div className="boot">Carico Health Athlete AI Hub…</div>;
  if (error || !config) return <div className="boot error">{error || 'Configurazione non disponibile'}</div>;
  if (!me) return <Login config={config} onDemo={loginDemo} onGoogle={loginGoogle} error={authError} busy={busy} />;

  const tabs: [string, string][] = [['today', 'Oggi'], ['training', 'Allenamento'], ['nutrition', 'Nutrizione'], ['body', 'Corpo'], ['coach', 'Coach'], ['connect', 'Integrazioni'], ['team', 'Squadra']];
  const mode = me.profile?.mode || 'solo';
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="mark">HAH</span><div><strong>Health Athlete</strong><span>AI HUB</span></div></div>
        <div className="top-right"><span className="pill">{mode}</span><span className="pill">{me.demo ? 'Demo' : 'Nhost'}</span><button className="btn small" onClick={logout}>Esci</button></div>
      </header>
      <nav className="tabs" aria-label="Sezioni">{tabs.map(([id, label]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{label}</button>)}</nav>
      <main className="main">
        {tab === 'today' && <TodayView state={state} save={saveState} toast={notify} onGoConnect={() => setTab('connect')} />}
        {tab === 'training' && <TrainingView state={state} save={saveState} toast={notify} refresh={refresh} />}
        {tab === 'nutrition' && <NutritionView state={state} save={saveState} toast={notify} />}
        {tab === 'body' && <BodyView state={state} save={saveState} toast={notify} />}
        {tab === 'coach' && <CoachView me={me} state={state} onRefresh={refresh} toast={notify} threads={threads} setThreads={setThreads} threadId={threadId} setThreadId={setThreadId} messages={messages} setMessages={setMessages} coachAthlete={coachAthlete} setCoachAthlete={setCoachAthlete} />}
        {tab === 'connect' && <ConnectView me={me} state={state} setState={setState} onRefresh={refresh} toast={notify} />}
        {tab === 'team' && <TeamView me={me} onRefresh={refresh} toast={notify} />}
      </main>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
