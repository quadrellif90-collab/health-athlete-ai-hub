import { lazy, Suspense, useEffect, useId, useRef, useState, type ComponentType, type FormEvent, type KeyboardEvent } from 'react';
import { installBannerMode, isIosSafari, isStandalone } from './pwa-install.mjs';
import { pushEnvironment, pushLastText, subscribeOptions, subscriptionPayload } from './push.mjs';
import { barcodeEnvironment, barcodeSupportMessage, cameraErrorMessage, createBarcodeDetector, pickBarcodeCode, rearCameraConstraints, stopCameraStream } from './barcode.mjs';
import { parseBackupJson, validateBackupState, validateBackupNotes, backupSummary } from './backup.mjs';
import { scrollShellToTop, viewportAppHeight } from './shell-scroll.mjs';
import { tabKeyTarget } from './nav.mjs';
import { isValidMonth, normalizeRoute, parseHash, routeToHash } from './hash-route.mjs';
import { activityTargetId, searchKey } from './global-search.mjs';
import { SearchIcon, SearchPalette } from './search-palette';
import { SkeletonRows, ViewSkeleton } from './skeletons';
import { EmptyState, FirstStepsCard } from './onboarding-ui';
import { BottomNav, ProfileBack, ProfileHub } from './nav-bar';
import { DENSITY_CHOICES, THEME_CHOICES, normalizeAppearance, writeAppearance } from './appearance.mjs';
import { applyAppearanceToDocument, storedAppearance } from './appearance-dom';
import { api, loadConfig, demoLogin, exchangeNhostCallback, getToken, setToken, getStateVersion, setStateVersion, googleLoginUrl, subscribeNetwork, type Config } from './api';
import { isNetworkError, isOffline, isPullViewport, networkNotice, pullDistance, pullMessage, pullPhase, shouldPullRefresh } from './network.mjs';
import { TODAY_CARDS, accountTodayCards, defaultTodayCards, moveTodayCard, normalizeTodayCards, readTodayCards, serializeTodayCards, toggleTodayCard, visibleTodayCards, withAccountTodayCards, writeTodayCards } from './today-cards.mjs';
import { DAY_NOTE_MAX_CHARS, dayNoteForDate, dayNoteSavedLabel, dayNoteTextError, normalizeDayNoteText, withDayNote } from './day-note.mjs';
import { diaryCsv, diaryRows } from './diary-report.mjs';
import { groupDayMeals, diaryMealFilters, filterDayGroups, DIARY_MEAL_FILTER_ALL } from './diary-groups.mjs';
import { diaryMicroRows, diaryMicroTotals } from './diary-micros.mjs';
import { diaryMicroWeek } from './diary-micro-week.mjs';
import { diaryCalorieChart } from './diary-calories.mjs';
// Viste pesanti caricate a richiesta: login e shell restano leggeri,
// i chunk arrivano quando apri la sezione (cache immutabile sugli asset).
const loadExtra = () => import('./views-extra');
const loadRecipes = () => import('./recipes');
const loadRecovery = () => import('./recovery');
const lazyView = (load: () => Promise<any>, name: string): ComponentType<any> => lazy(() => load().then((m) => ({ default: m[name] })));
const preloadChunk = (load: () => Promise<any>) => {
  let pending: Promise<any> | null = null;
  return () => {
    if (!pending) pending = load().catch(() => { pending = null; return null; });
    return pending;
  };
};
const preloadExtra = preloadChunk(loadExtra);
const preloadRecipes = preloadChunk(loadRecipes);
const preloadRecovery = preloadChunk(loadRecovery);
/** Precarica i blocchi lazy della scheda quando il puntatore si avvicina o il tocco parte. */
function preloadTab(tabId: string) {
  if (tabId === 'today' || tabId === 'training') { void preloadExtra(); return; }
  if (tabId === 'nutrition') { void preloadExtra(); void preloadRecipes(); return; }
  if (tabId === 'body') { void preloadRecovery(); }
}
function preloadNutritionSubtab(subtab: string) {
  if (subtab === 'ricette') { void preloadRecipes(); return; }
  if (subtab === 'piano') void preloadExtra();
}
const WeekPlanPanel = lazyView(loadExtra, 'WeekPlanPanel');
const WeekReviewPage = lazyView(loadExtra, 'WeekReviewPage');
const MonthReviewPage = lazyView(loadExtra, 'MonthReviewPage');
const WeekArchivePanel = lazyView(loadExtra, 'WeekArchivePanel');
const WorkoutBuilder = lazyView(loadExtra, 'WorkoutBuilder');
const AnalysisPanel = lazyView(loadExtra, 'AnalysisPanel');
const StrengthPanel = lazyView(loadExtra, 'StrengthPanel');
const NutritionPlanPanel = lazyView(loadExtra, 'NutritionPlanPanel');
const CoachBoard = lazyView(loadExtra, 'CoachBoard');
const WeatherCard = lazyView(loadExtra, 'WeatherCard');
const RecipesPanel = lazyView(loadRecipes, 'RecipesPanel');
const RecoveryPanel = lazyView(loadRecovery, 'RecoveryPanel');

type Any = Record<string, any>;
const pad = (n: number) => String(n).padStart(2, '0');
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
function localStorageOrNull() {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}
function downloadCsv(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href; link.download = filename;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
const TRAINING_LOCAL_SUBTABS = ['settimana', 'archivio', 'builder', 'analisi', 'forza', 'board'];
const NUTRITION_SUBTABS = ['piano', 'diario', 'ricette'];
type HashRoute = { tab: string; profileSection: string; trainingSection: string; month: string };
type ShortcutKeyEvent = { metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; key: string; preventDefault: () => void };
const monthNow = () => todayStr().slice(0, 7);
function readHashRoute(hash: string): HashRoute {
  return normalizeRoute(parseHash(hash), monthNow());
}
const addDays = (s: string, n: number) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fmt = (v: any, digits = 0) => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? '—' : new Intl.NumberFormat('it-IT', { maximumFractionDigits: digits }).format(Number(v));
const dateIt = (s: string) => { try { return new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(s + 'T12:00:00')); } catch { return s; } };
const sportOf = (a: Any) => a.sportGroup || a.group || 'Altro';
/** Freschezza dati in italiano: età ultimo sync riuscito e prossimo tentativo. */
function freshnessText(conn: Any): string {
  const meta = conn?.syncMeta || {};
  const last = meta.lastSuccessAt || conn?.lastSyncAt;
  let base = 'mai sincronizzato';
  if (last) {
    const mins = Math.max(0, Math.round((Date.now() - new Date(last).getTime()) / 60000));
    base = mins < 2 ? 'aggiornato ora' : mins < 60 ? `aggiornato ${mins} min fa` : mins < 1440 ? `aggiornato ${Math.round(mins / 60)} h fa` : `aggiornato ${Math.round(mins / 1440)} g fa`;
  }
  if (meta.nextAttemptAt && new Date(meta.nextAttemptAt).getTime() > Date.now()) {
    const when = new Intl.DateTimeFormat('it-IT', { hour: '2-digit', minute: '2-digit' }).format(new Date(meta.nextAttemptAt));
    return `${base} · prossimo tentativo automatico alle ${when}`;
  }
  return base;
}
function toolDiagnostics(meta: Any): string {
  const tools = Array.isArray(meta?.tools) ? meta.tools : [];
  if (!tools.length) return '';
  return tools.map((t: Any) => `${t.name}: ${t.status === 'ok' ? `${t.rows || 0} giorni` : t.status === 'empty' ? 'nessun dato riconoscibile' : `errore${t.error ? ` (${t.error})` : ''}`}`).join(' · ');
}
const MODE_LABELS: Record<string, string> = { solo: 'Solo', ai: 'Coach AI', coach: 'Coach umano', team: 'Squadra' };
const modeLabel = (mode: string) => MODE_LABELS[mode] || mode;
const categoryLabel = (value: any) => ({ WORKOUT: 'Allenamento', RACE_A: 'Gara A', RACE_B: 'Gara B', RACE_C: 'Gara C', SICK: 'Malattia', INJURED: 'Infortunio', HOLIDAY: 'Ferie', NOTE: 'Nota' } as Record<string, string>)[String(value || '').toUpperCase()] || String(value || 'Allenamento');
function tabKeyNav(event: KeyboardEvent<HTMLDivElement>) {
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const next = tabKeyTarget(event.key, tabs.indexOf(document.activeElement as HTMLButtonElement), tabs.length);
  if (next < 0) return;
  event.preventDefault();
  tabs[next].focus();
  tabs[next].click();
}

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
  const numOrNull = (v: Any): number | null => (v === null || v === undefined || String(v) === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const sleep = numOrNull(w.sleepHours);
  const hrv = numOrNull(w.hrv);
  const rhr = numOrNull(w.restingHr);
  const ctl = numOrNull(w.ctl);
  const atl = numOrNull(w.atl);
  const form = ctl !== null && atl !== null ? Math.round((ctl - atl) * 10) / 10 : null;
  const measured = numOrNull(w.readiness);
  if (measured !== null && measured >= 0 && measured <= 100) {
    return { score: Math.round(measured), sleep, hrv, rhr, ctl, atl, form, source: 'Intervals' };
  }
  const hasSleep = sleep !== null && sleep > 0;
  const hasHrv = hrv !== null && hrv > 0;
  const hasRhr = rhr !== null && rhr > 0;
  if (!hasSleep && !hasHrv && !hasRhr && form === null) {
    return { score: null, sleep, hrv, rhr, ctl, atl, form, source: 'non disponibile' };
  }
  let score = 72;
  if (hasSleep) score += sleep >= 7.5 ? 10 : sleep >= 6.5 ? 4 : sleep < 6 ? -18 : -6;
  if (hasHrv) score += hrv >= 65 ? 6 : hrv < 55 ? -10 : 0;
  if (hasRhr && rhr > 55) score -= 8;
  if (form !== null) {
    if (form < -15) score -= 8;
    else if (form > 8) score += 6;
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), sleep, hrv, rhr, ctl, atl, form, source: 'stima' };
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
  const profile = state?.profile || {};
  const wt = weightOf(state);
  const weightRaw = wt?.kg ?? (Number(profile.weightKg) > 0 ? Number(profile.weightKg) : null);
  const weight = weightRaw ? Math.max(30, Math.min(250, weightRaw)) : null;
  const missing: string[] = [];
  if (profile.sex !== 'M' && profile.sex !== 'F') missing.push('sesso');
  if (!(Number(profile.birthYear) > 0)) missing.push('anno di nascita');
  if (!(Number(profile.heightCm) > 0)) missing.push('altezza');
  if (!weight) missing.push('peso');
  const evs0 = todayEvents(state);
  const load0 = evs0.reduce((s, e) => s + (Number(e.load) || 0), 0);
  if (missing.length) {
    return { available: false, missing, weight, bmr: null, load: load0, kcal: null, protein: weight ? Math.round(weight * 1.8) : null, fat: weight ? Math.round(weight * 0.9) : null, carbs: null, goal: state?.diet?.goal || 'performance', tdee: null, checkin: 0 };
  }
  const height = Math.max(120, Math.min(230, Number(profile.heightCm)));
  const age = Math.min(100, Math.max(10, new Date().getFullYear() - Number(profile.birthYear)));
  const bmr = Math.max(900, Math.round(10 * (weight as number) + 6.25 * height - 5 * age + (profile.sex === 'F' ? -161 : 5)));
  const evs = todayEvents(state);
  const load = evs.reduce((s, e) => s + (Number(e.load) || 0), 0);
  const goal = state?.diet?.goal || 'performance';
  const adj = goal === 'cut' ? -400 : goal === 'gain' ? 250 : goal === 'performance' ? 100 : 0;
  const ck = Array.isArray(state?.diet?.checkins) ? state.diet.checkins.slice(-1)[0] : null;
  const ckAdj = Math.max(-300, Math.min(300, Number(ck?.deltaKcal) || 0));
  const ad = adaptiveTdee(state, bmr);
  const base = ad ? ad.tdee : Math.round(bmr * 1.2 + load * 8);
  const kcal = Math.max(1200, Math.round(base + adj + ckAdj));
  const protein = Math.round((weight as number) * Math.max(0.8, Math.min(4, Number(state?.diet?.proteinPerKg) > 0 ? Number(state.diet.proteinPerKg) : 1.8)));
  const fat = Math.round((weight as number) * Math.max(0.4, Math.min(2, Number(state?.diet?.fatPerKg) > 0 ? Number(state.diet.fatPerKg) : 0.9)));
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { available: true, missing: [] as string[], weight, bmr, load, kcal, protein, fat, carbs, goal, tdee: ad?.tdee || null, checkin: ckAdj };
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
function adaptiveTdee(state: Any, bmr?: number) {
  const today = todayStr();
  const cutoff = addDays(today, -13);
  const ws = weightSeries(state).filter((x) => x.date >= cutoff && x.date <= today);
  if (ws.length < 3) return null;
  const first = ws[0]; const last = ws[ws.length - 1];
  const spanDays = Math.round((new Date(last.date + 'T12:00:00').getTime() - new Date(first.date + 'T12:00:00').getTime()) / 86400000);
  if (spanDays < 7) return null;
  const ik = intakeByDay(state).filter((x) => x.date >= first.date && x.date <= last.date && x.kcal > 0);
  if (ik.length < 4) return null;
  const deltaKg = last.kg - first.kg;
  const avgIntake = ik.reduce((s, x) => s + x.kcal, 0) / ik.length;
  const raw = avgIntake - (deltaKg * 7700) / spanDays;
  const floor = bmr ? Math.round(bmr * 1.0) : 900;
  const ceiling = bmr ? Math.round(bmr * 2.5) : 6000;
  const tdee = Math.round(Math.max(floor, Math.min(ceiling, raw)));
  const lastCheck = (state?.diet?.checkins || []).slice(-1)[0] || null;
  return { tdee, avgIntake: Math.round(avgIntake), deltaKg: Math.round(deltaKg * 100) / 100, spanDays, from: first.date, to: last.date, samples: ws.length, intakeDays: ik.length, lastCheck };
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

function parsePaceValue(input: string): number | null {
  const text = input.trim();
  if (!text) return null;
  const match = text.match(/^(\d{1,2}):([0-5]\d)$/);
  if (!match) return Number.NaN;
  const seconds = Number(match[1]) * 60 + Number(match[2]);
  return seconds > 0 ? seconds : Number.NaN;
}

/** Profilo atleta: dati usati per calorie, potenza, FC e passo. */
function ProfileCard({ state, save, toast }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void }) {
  const profile = state?.profile || {};
  const [sex, setSex] = useState(profile.sex === 'F' || profile.sex === 'M' ? profile.sex : '');
  const [birthYear, setBirthYear] = useState(profile.birthYear ? String(profile.birthYear) : '');
  const [heightCm, setHeightCm] = useState(profile.heightCm ? String(profile.heightCm) : '');
  const [weightKg, setWeightKg] = useState(profile.weightKg ? String(profile.weightKg) : '');
  const [ftp, setFtp] = useState(profile.ftp == null ? '' : String(profile.ftp));
  const [lthr, setLthr] = useState(profile.lthr == null ? '' : String(profile.lthr));
  const [hrMax, setHrMax] = useState(profile.hrMax == null ? '' : String(profile.hrMax));
  const detectedTz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Rome'; } catch { return 'Europe/Rome'; } })();
  const [timezone, setTimezone] = useState(profile.timezone || detectedTz);
  const [busy, setBusy] = useState(false);
  const timezoneOptions = (() => {
    const common = ['Europe/Rome', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Asia/Tokyo', 'Australia/Sydney', 'UTC'];
    try {
      const all = (Intl as Any).supportedValuesOf ? (Intl as Any).supportedValuesOf('timeZone') : common;
      return [...new Set([timezone, detectedTz, ...all])];
    } catch { return [...new Set([timezone, detectedTz, ...common])]; }
  })();
  const [pace, setPace] = useState(() => {
    const seconds = Number(profile.thresholdPaceSecPerKm);
    if (!Number.isFinite(seconds) || seconds <= 0) return '';
    return `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;
  });
  const currentYear = new Date().getFullYear();
  const numberOrNull = (value: string) => {
    const text = value.trim();
    if (!text) return null;
    const number = Number(text);
    return Number.isFinite(number) ? number : null;
  };
  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    // Salvataggio parziale consentito: si validano solo i campi compilati.
    const year = birthYear.trim() ? Number(birthYear) : null;
    if (year !== null && (!Number.isInteger(year) || year < 1900 || year > currentYear)) { toast(`Anno di nascita tra 1900 e ${currentYear}`); return; }
    const height = numberOrNull(heightCm);
    if (heightCm.trim() && (height == null || height < 100 || height > 250)) { toast('Altezza tra 100 e 250 cm'); return; }
    const weight = numberOrNull(weightKg);
    if (weightKg.trim() && (weight == null || weight < 30 || weight > 250)) { toast('Peso tra 30 e 250 kg'); return; }
    const ftpValue = numberOrNull(ftp);
    if (ftp.trim() && (ftpValue == null || ftpValue < 50 || ftpValue > 800)) { toast('FTP tra 50 e 800 W'); return; }
    const lthrValue = numberOrNull(lthr);
    if (lthr.trim() && (lthrValue == null || lthrValue < 80 || lthrValue > 230)) { toast('LTHR tra 80 e 230 bpm'); return; }
    const hrMaxValue = numberOrNull(hrMax);
    if (hrMax.trim() && (hrMaxValue == null || hrMaxValue < 100 || hrMaxValue > 250)) { toast('FC massima tra 100 e 250 bpm'); return; }
    if (lthrValue != null && hrMaxValue != null && lthrValue > hrMaxValue) { toast('LTHR non può superare la FC massima'); return; }
    const paceValue = parsePaceValue(pace);
    if (paceValue !== null && Number.isNaN(paceValue)) { toast('Passo soglia: usa il formato min:sec (es. 4:30)'); return; }
    const next = { ...state, profile: { ...profile, sex: sex === 'M' || sex === 'F' ? sex : null, birthYear: year, heightCm: height, weightKg: weight, ftp: ftpValue, lthr: lthrValue, hrMax: hrMaxValue, thresholdPaceSecPerKm: paceValue, timezone } };
    setBusy(true);
    try {
      await save(next);
      toast('Profilo atleta salvato');
    } catch (err: any) {
      toast(err?.message || 'Profilo non salvato: riprova.');
    } finally { setBusy(false); }
  }
  return (
    <article className="card">
      <div className="card-head"><span className="kicker">Profilo atleta</span><span className="pill">obiettivi e soglie</span></div>
      <p className="hint">Servono per kcal e soglie dei target.</p>
      <form className="form" onSubmit={saveProfile}>
        <div className="form-row three">
          <label>Sesso<select value={sex} onChange={(e) => setSex(e.target.value)}><option value="">Seleziona…</option><option value="M">Uomo</option><option value="F">Donna</option></select></label>
          <label>Anno di nascita<input placeholder="es. 1990" type="number" inputMode="numeric" min={1900} max={currentYear} value={birthYear} onChange={(e) => setBirthYear(e.target.value)} /></label>
          <label>Altezza cm<input placeholder="es. 175" type="number" inputMode="decimal" min={100} max={250} value={heightCm} onChange={(e) => setHeightCm(e.target.value)} /></label>
        </div>
        <div className="form-row">
          <label>Peso kg<input placeholder="es. 75" type="number" inputMode="decimal" step="0.1" min={30} max={250} value={weightKg} onChange={(e) => setWeightKg(e.target.value)} /></label>
          <label>FTP W<input type="number" inputMode="numeric" min={50} max={800} placeholder="es. 250" value={ftp} onChange={(e) => setFtp(e.target.value)} /></label>
        </div>
        <div className="form-row three">
          <label>FC massima bpm<input type="number" inputMode="numeric" min={100} max={250} placeholder="es. 190" value={hrMax} onChange={(e) => setHrMax(e.target.value)} /></label>
          <label>LTHR bpm<input type="number" inputMode="numeric" min={80} max={230} placeholder="es. 170" value={lthr} onChange={(e) => setLthr(e.target.value)} /></label>
          <label>Passo soglia /km<input value={pace} onChange={(e) => setPace(e.target.value)} placeholder="4:30" autoComplete="off" autoCapitalize="off" spellCheck={false} /></label>
        </div>
        <div className="form-row"><label>Fuso orario<select value={timezone} onChange={(e) => setTimezone(e.target.value)}>{timezoneOptions.map((tz: string) => <option key={tz} value={tz}>{tz}{tz === detectedTz ? ' (rilevato)' : ''}</option>)}</select></label></div>
        <div className="row"><button className="btn primary" type="submit" disabled={busy}>{busy ? 'Salvo…' : 'Salva profilo'}</button><span className="mini">Il peso più recente nelle misure ha precedenza su questo.</span></div>
      </form>
    </article>
  );
}

// Banner "Installa app" PWA: pulsante quando il browser offre
// beforeinstallprompt, istruzioni Safari su iPhone/iPad, nascosto se
// già standalone o chiuso di recente (14 giorni). Niente push promesse.
function InstallBanner() {
  const [promptEvent, setPromptEvent] = useState<any>(null);
  const [dismissedAt, setDismissedAt] = useState<number>(() => {
    try { return Number(localStorage.getItem('hah-install-dismissed')) || 0; } catch { return 0; }
  });
  const [installed, setInstalled] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState('');
  useEffect(() => {
    const onPrompt = (e: any) => { e.preventDefault(); setPromptEvent(e); };
    const onInstalled = () => { setInstalled(true); setPromptEvent(null); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  const standalone = installed || isStandalone({
    displayModeStandalone: typeof window !== 'undefined' && !!window.matchMedia?.('(display-mode: standalone)').matches,
    navigatorStandalone: !!(navigator as any).standalone
  });
  const mode = installBannerMode({
    standalone,
    hasPrompt: !!promptEvent,
    iosSafari: isIosSafari(navigator.userAgent, navigator.maxTouchPoints || 0),
    dismissedAt
  });
  if (!mode) return null;
  const dismiss = () => {
    const now = Date.now();
    setDismissedAt(now);
    try { localStorage.setItem('hah-install-dismissed', String(now)); } catch { /* ignore */ }
  };
  const install = async () => {
    if (!promptEvent || installing) return;
    setInstalling(true); setInstallError('');
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice.catch(() => null);
      if (choice?.outcome === 'accepted') setInstalled(true);
      else dismiss();
      setPromptEvent(null);
    } catch {
      setInstallError('Installa non disponibile ora: riprova.');
    } finally { setInstalling(false); }
  };
  return (
    <div className="install-banner" role="region" aria-label="Installa l’app">
      <div className="install-text">
        <strong>Installa Health Athlete</strong>
        <span>{mode === 'ios'
          ? 'Su iPhone: tocca Condividi, poi «Aggiungi alla schermata Home».'
          : 'Aprila dalla schermata Home, a schermo intero e più veloce.'}</span>
      </div>
      {mode === 'prompt' && <button className="btn primary" type="button" onClick={install} disabled={installing}>{installing ? 'Apro…' : 'Installa app'}</button>}
      <button className="btn small install-close" type="button" onClick={dismiss} disabled={installing} aria-label="Chiudi avviso installazione">Non ora</button>
      {installError && <span role="alert" style={{ flexBasis: '100%', fontSize: 12 }}>{installError}</span>}
    </div>
  );
}

function Login({ config, onDemo, onGoogle, error, busy }: { config: Config; onDemo: (r: 'athlete' | 'coach' | 'owner') => void; onGoogle: () => void; error: string; busy: boolean }) {
  return (
    <div className="login-screen">
      <aside className="login-hero">
        <div className="login-hero-brand"><span className="mark">HAH</span><div><strong>Health Athlete</strong><span>AI HUB</span></div></div>
        <div className="login-hero-copy">
          <p className="kicker">Il tuo centro di controllo</p>
          <h2>Allenati. Recupera. <span>Migliora.</span></h2>
          <p>Atleta, coach e squadra: allenamento, recupero, nutrizione e dati in un unico posto.</p>
          <div className="login-hero-points"><span>Dati protetti</span><span>Intervals.icu e MCP</span><span>Coach AI e squadre</span></div>
        </div>
        <span className="login-hero-foot">Health Athlete AI Hub</span>
      </aside>
      <main className="login-main">
        <div className="login-card">
          <div className="mark">HAH</div>
          <p className="kicker">HEALTH ATHLETE AI HUB</p>
          <h1>Il centro di controllo del tuo sport.</h1>
          <p className="lead">Atleta, coach, squadra. Collega i tuoi servizi e scegli come farti seguire.</p>
          {config.authUrl && config.backendReady && config.authReady ? (
            <button className="btn primary full" onClick={onGoogle} disabled={busy}>{busy ? 'Apro Google…' : 'Entra con Google'}</button>
          ) : config.authUrl && config.backendReady && !config.authReady ? (
            <p className="hint" role="status">Accesso sospeso: verifica la chiave di cifratura e il segreto admin Nhost.</p>
          ) : config.demo ? (
            <div className="demo-roles">
              <button className="role-card" onClick={() => onDemo('athlete')} disabled={busy}><strong>Atleta</strong><span>La tua plancia, il diario, il coach AI o umano.</span></button>
              <button className="role-card" onClick={() => onDemo('coach')} disabled={busy}><strong>Coach</strong><span>Roster, consensi, viste atleta e piani.</span></button>
              <button className="role-card" onClick={() => onDemo('owner')} disabled={busy}><strong>Squadra</strong><span>Squadre, inviti, libreria e calendario condiviso.</span></button>
            </div>
          ) : (
            <p className="hint" role="status">Accesso non disponibile: configura Nhost Auth e GraphQL (demo solo in sviluppo).</p>
          )}
          {config.demo && busy ? <p className="hint" role="status">Accesso in corso…</p> : null}
          {config.demo && <p className="hint">Modalità demo locale attiva: tutti i dati sono fittizi e non persistono.</p>}
          {error && <p className="error">{error}</p>}
          <InstallBanner />
          <div className="login-foot"><span>Gratis</span><span>Nessun abbonamento</span><span>Dati tuoi</span><span>AI BYOK</span></div>
        </div>
      </main>
    </div>
  );
}

function RefreshIcon({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M20 12a8 8 0 1 1-2.34-5.66" />
      <path d="M20 4.5V9h-4.5" />
    </svg>
  );
}

function WeekBars({ state }: { state: Any }) {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(todayStr(), i - 6));
  const vals = dates.map((d) => activities(state).filter((a) => a.date === d).reduce((s, a) => s + (Number(a.load) || 0), 0));
  const max = Math.max(60, ...vals);
  return (
    <div className="bars" role="list" aria-label="Carico ultimi 7 giorni">
      {dates.map((d, i) => (
        <div className={`bar-day${d === todayStr() ? ' today' : ''}`} key={d} role="listitem" aria-label={`${dateIt(d)}: carico ${vals[i] ? fmt(vals[i]) : 'nessuno'}`} title={`${dateIt(d)} · carico ${vals[i]}`}>
          <span className="bar-val" aria-hidden="true">{vals[i] ? fmt(vals[i]) : ''}</span>
          <div className="bar-track" aria-hidden="true"><span style={{ height: `${vals[i] ? Math.max(6, vals[i] / max * 100) : 0}%` }} /></div>
          <span className="bar-label" aria-hidden="true">{d.slice(8)}</span>
        </div>
      ))}
    </div>
  );
}

function DayNoteCard({ state, save, toast, date }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void; date: string }) {
  const savedNote = dayNoteForDate(state, date);
  const savedText = savedNote?.text || '';
  const savedLabel = savedNote?.savedAt ? dayNoteSavedLabel(savedNote.savedAt) : '';
  const [draft, setDraft] = useState(savedText);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setDraft(savedText); setError(''); }, [date, savedText]);

  async function saveNote() {
    if (busy) return;
    const validation = dayNoteTextError(draft);
    if (validation) { setError(validation); return; }
    const text = normalizeDayNoteText(draft);
    setBusy(true);
    setError('');
    const savedAt = new Date().toISOString();
    try {
      await save(withDayNote(state, date, text, savedAt));
      setDraft(text);
      toast('Nota di oggi salvata');
    } catch (e: any) {
      const message = e?.message || 'Nota di oggi non salvata: riprova.';
      setError(message);
      toast(message);
    } finally { setBusy(false); }
  }

  const inputId = `day-note-${date.replace(/[^0-9]/g, '')}`;
  return (
    <article className="card day-note-card" aria-busy={busy}>
      <div className="card-head"><span className="kicker">Nota di oggi</span><span className="pill">{savedText ? 'Salvata' : 'Nessuna'}</span></div>
      <p className="mini day-note-status">{savedText ? `${savedLabel ? `Nota salvata il ${savedLabel}.` : 'Nota salvata.'}` : 'Nessuna nota per oggi.'}</p>
      <form className="form day-note-form" onSubmit={(event) => { event.preventDefault(); void saveNote(); }}>
        <label htmlFor={inputId}>Scrivi la nota<textarea id={inputId} value={draft} maxLength={DAY_NOTE_MAX_CHARS} rows={2} placeholder="Come ti senti o cosa vuoi ricordare di oggi…" onChange={(event) => { setDraft(event.target.value); if (error) setError(''); }} disabled={busy} /></label>
        {error ? <p className="hint day-note-error" role="alert">{error}</p> : null}
        <div className="row day-note-actions">
          <span className="mini">{draft.length}/{DAY_NOTE_MAX_CHARS}</span>
          <button className="btn small primary" type="submit" disabled={busy || !draft.trim() || draft.trim() === savedText}>{busy ? 'Salvo…' : 'Salva nota'}</button>
        </div>
      </form>
    </article>
  );
}

function TodayView({ state, me, save, toast, onAction }: { state: Any; me: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void; onAction: (target: string) => void }) {
  const [cardPrefs, setCardPrefs] = useState<Any>(() => {
    const fromAccount = accountTodayCards(state);
    return fromAccount || readTodayCards(localStorageOrNull());
  });
  const [customizing, setCustomizing] = useState(false);
  const [savingCards, setSavingCards] = useState(false);
  const accountLayoutLoaded = useRef(false);
  useEffect(() => {
    if (accountLayoutLoaded.current) return;
    const fromAccount = accountTodayCards(state);
    if (!fromAccount) return;
    accountLayoutLoaded.current = true;
    setCardPrefs((current) => (serializeTodayCards(current) === serializeTodayCards(fromAccount) ? current : fromAccount));
    writeTodayCards(localStorageOrNull(), fromAccount);
  }, [state]);
  const w = latest(state);
  const r = checks(state);
  const acts = [...activities(state)].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const recent7 = acts.filter((a: Any) => String(a.date) >= addDays(todayStr(), -6)).length;
  const evs = todayEvents(state);
  const nut = todayMeals(state);
  const tg = targets(state);
  const wt = weightOf(state);
  const remaining = tg.kcal == null ? null : tg.kcal - nut.kcal;
  const noData = !acts.length && !wellness(state).length;
  const prefs = normalizeTodayCards(cardPrefs);
  const visibleIds = visibleTodayCards(prefs);
  const accountCards = accountTodayCards(state);
  const savedOnAccount = !!accountCards && serializeTodayCards(accountCards) === serializeTodayCards(prefs);

  function saveCards(next: Any) {
    const clean = normalizeTodayCards(next);
    setCardPrefs(clean);
    writeTodayCards(localStorageOrNull(), clean);
  }
  function toggleCard(id: string) { saveCards(toggleTodayCard(cardPrefs, id)); }
  function moveCard(id: string, direction: number) { saveCards(moveTodayCard(cardPrefs, id, direction)); }
  function resetCards() { saveCards(defaultTodayCards()); }
  async function saveCardsOnAccount() {
    if (savingCards) return;
    setSavingCards(true);
    try {
      await save(withAccountTodayCards(state, cardPrefs));
      toast('Disposizione salvata sull’account');
    } catch { /* saveState mostra già l’errore e ripristina lo stato */ }
    finally { setSavingCards(false); }
  }

  const cardContent: Record<string, any> = {
    readiness: (
      <div className="today-card-stack">
        <article className="card ink">
          <div className="card-head"><span className="kicker">Pronto</span><span className="pill light">{r.source}</span></div>
          <div className="display">{r.score === null ? '—' : r.score}{r.score !== null && <span className="unit">/100</span>}</div>
          <div className="metrics">
            <div><strong>{w.sleepHours != null ? `${fmt(w.sleepHours, 1)} h` : '—'}</strong><span>Sonno</span></div>
            <div><strong>{w.hrv != null ? `${fmt(w.hrv)} ms` : '—'}</strong><span>HRV</span></div>
            <div><strong>{w.restingHr != null ? `${fmt(w.restingHr)} bpm` : '—'}</strong><span>FC riposo</span></div>
          </div>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Forma e peso</span><span className="pill">{wt ? `${fmt(wt.kg, 1)} kg` : '—'}</span></div>
          <div className="metrics"><div><strong>{r.ctl === null ? '—' : fmt(r.ctl, 1)}</strong><span>Fitness</span></div><div><strong>{r.atl === null ? '—' : fmt(r.atl, 1)}</strong><span>Fatica</span></div><div><strong style={{ color: r.form !== null && r.form >= 0 ? 'var(--ok)' : 'var(--danger)' }}>{r.form === null ? '—' : `${r.form > 0 ? '+' : ''}${fmt(r.form, 1)}`}</strong><span>Forma</span></div></div>
          <p className="hint">Fitness, fatica e forma da Intervals.icu; sonno, HRV e FC in Corpo.</p>
        </article>
      </div>
    ),
    weather: <WeatherCard state={state} save={save} toast={toast} />,
    events: (
      <article className="card">
        <div className="card-head"><span className="kicker">Oggi in programma</span><span className="pill">{evs.length ? `${evs.length} eventi` : 'Riposo'}</span></div>
        {evs.length ? evs.map((e: Any) => <div className="row" key={e.id}><span className="dot" /><div><strong>{e.name}</strong><p>{categoryLabel(e.category)}{e.load ? ` · carico ${fmt(e.load)}` : ''}</p></div></div>) : <p className="empty-mini">Nessuna seduta in programma. Aggiungila da Allenamento → Settimana.</p>}
      </article>
    ),
    load: (
      <article className="card">
        <div className="card-head"><span className="kicker">Carico settimana</span><span className="mini">{recent7} attività negli ultimi 7 giorni</span></div>
        <WeekBars state={state} />
      </article>
    ),
    nutrition: (
      <article className="card">
        <div className="card-head"><span className="kicker">Bilancio energetico</span><span className="pill">{fmt(nut.kcal)} / {fmt(tg.kcal)} kcal</span></div>
        {remaining === null ? <p className="empty-mini">Target non disponibile: completa il profilo atleta in Corpo ({tg.missing.join(', ')}).</p> : <div className="display sm">{remaining >= 0 ? fmt(remaining) : `+${fmt(Math.abs(remaining))}`}<span className="unit">kcal {remaining >= 0 ? 'rimaste' : 'oltre'}</span></div>}
        <div className="macro"><div><span>Proteine</span><span>{fmt(nut.protein)} / {fmt(tg.protein)} g</span></div><div className="progress"><span style={{ width: `${Math.min(100, tg.protein ? nut.protein / tg.protein * 100 : 0)}%`, background: 'var(--accent)' }} /></div></div>
        <div className="macro"><div><span>Carboidrati</span><span>{fmt(nut.carbs)} / {fmt(tg.carbs)} g</span></div><div className="progress"><span style={{ width: `${Math.min(100, tg.carbs ? nut.carbs / tg.carbs * 100 : 0)}%`, background: 'var(--cyan)' }} /></div></div>
        <div className="macro"><div><span>Grassi</span><span>{fmt(nut.fat)} / {fmt(tg.fat)} g</span></div><div className="progress"><span style={{ width: `${Math.min(100, tg.fat ? nut.fat / tg.fat * 100 : 0)}%`, background: 'var(--gold)' }} /></div></div>
        <p className="hint">Acqua {fmt(nut.waterMl)} / {fmt(state?.diet?.waterTargetMl || 2500)} ml. Carico di oggi {fmt(tg.load)}.</p>
      </article>
    ),
    activities: (
      <article className="card">
        <div className="card-head"><span className="kicker">Ultime attività</span><span className="mini">{acts.length}</span></div>
        {acts.length ? acts.slice(0, 6).map((a: Any) => <div className="activity" key={a.id || `${a.date}-${a.name}`}><span className="sport">{sportOf(a).slice(0, 2).toUpperCase()}</span><div><strong>{a.name}</strong><p>{dateIt(a.date)} · {fmt(a.movingMin)} min · {fmt(a.distanceKm, 1)} km · carico {fmt(a.load)}</p></div></div>) : <p className="empty-mini">Nessuna attività recente: sincronizza Intervals.icu o registra un allenamento.</p>}
      </article>
    )
  };

  const customizeButton = (
    <button type="button" className="btn small today-customize-trigger" onClick={() => setCustomizing((open) => !open)} aria-expanded={customizing} aria-controls="today-customize-panel">{customizing ? 'Fine' : 'Modifica'}</button>
  );
  const customizePanel = customizing ? (
    <section className="card today-customize" id="today-customize-panel" aria-label="Personalizza le card di Oggi">
      <div className="card-head today-customize-head">
        <div><span className="kicker">Personalizza</span><h2 className="today-customize-title">Card di Oggi</h2></div>
        <button type="button" className="btn small" onClick={resetCards}>Ripristina predefinite</button>
      </div>
      <p className="hint">Mostra o nascondi le card e cambia il loro ordine. Le modifiche si applicano subito e restano su questo dispositivo; puoi salvarle anche sull’account.</p>
      <div className="today-account-sync">
        <div className="today-account-sync-copy">
          <strong>Disposizione sull’account</strong>
          <span role="status">{savedOnAccount ? 'Sincronizzata con il tuo account su tutti i dispositivi.' : accountCards ? 'Le modifiche locali non sono ancora salvate sull’account.' : 'Per ora è salvata solo su questo dispositivo.'}</span>
        </div>
        <button type="button" className="btn small primary" onClick={() => void saveCardsOnAccount()} disabled={savingCards || savedOnAccount}>{savingCards ? 'Salvo…' : savedOnAccount ? 'Salvata sull’account' : 'Salva sull’account'}</button>
      </div>
      <ol className="today-customize-list">
        {prefs.order.map((id: string, index: number) => {
          const meta = TODAY_CARDS.find((card: Any) => card.id === id) || { label: id, description: '' };
          const visible = !prefs.hidden.includes(id);
          return (
            <li className="today-customize-row" key={id}>
              <div className="today-customize-copy"><strong>{meta.label}</strong><span>{meta.description}</span></div>
              <div className="today-customize-actions">
                <button type="button" role="switch" aria-checked={visible} aria-label={`Mostra o nascondi ${meta.label}`} className={`today-switch${visible ? ' active' : ''}`} onClick={() => toggleCard(id)}>
                  <span className="today-switch-track" aria-hidden="true"><span /></span>
                  <span className="today-switch-state">{visible ? 'Visibile' : 'Nascosta'}</span>
                </button>
                <div className="today-order" role="group" aria-label={`Ordine di ${meta.label}`}>
                  <button type="button" className="btn small" onClick={() => moveCard(id, -1)} disabled={index === 0} aria-label={`Sposta ${meta.label} su`}>↑</button>
                  <button type="button" className="btn small" onClick={() => moveCard(id, 1)} disabled={index === prefs.order.length - 1} aria-label={`Sposta ${meta.label} giù`}>↓</button>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  ) : null;

  return (
    <section>
      <div className="view-head today-head">
        <div className="today-head-top"><p className="kicker">OGGI · {dateIt(todayStr())}</p>{customizeButton}</div>
        <h1>{noData ? 'La tua plancia è vuota.' : 'Come stai oggi.'}</h1>
        {noData ? <p>Collega Intervals.icu o usa diario e coach locale.</p> : <>
          {!!Object.keys(state.syncMeta || {}).length && <p className="mini">Dati {Object.entries(state.syncMeta).map(([provider, meta]: [string, Any]) => `${provider === 'intervals' ? 'Intervals.icu' : provider === 'garmin' ? 'Garmin Connect' : provider === 'oura' ? 'Oura' : provider.replace(/^mcp:/, '')}: ${freshnessText({ syncMeta: meta })}`).join(' · ')}</p>}
          <p>{r.score === null ? 'Readiness non disponibile: registra recupero o collega una sorgente.' : r.score >= 80 ? 'Pronto a spingere' : r.score >= 65 ? 'Giorno buono per lavorare' : r.score >= 50 ? 'Tieni la seduta controllata' : 'Meglio scaricare o Z2'}.</p>
        </>}
      </div>
      {customizePanel}
      <DayNoteCard state={state} save={save} toast={toast} date={todayStr()} />
      {noData
        ? <EmptyState title="Collega i tuoi servizi" description="Intervals.icu, Open Food Facts e Open-Meteo sono gratuiti. MCP opzionali." actionLabel="Apri Integrazioni" onAction={() => onAction('integrations')} />
        : <div className="grid two today-cards">
            {visibleIds.length ? visibleIds.map((id: string) => (
              <div className={`today-card-slot today-card-slot-${id}`} key={id}>{cardContent[id]}</div>
            )) : <p className="card empty-mini today-cards-empty">Nessuna card visibile. Usa Modifica per mostrarne una.</p>}
          </div>}
      <FirstStepsCard state={state} me={me} onAction={onAction} />
    </section>
  );
}

function TrainingView({ state, save, toast, refresh, routeSection, routeMonth, onRouteChange, request, onRequestHandled, searchFocusKey, onGoConnect }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void; refresh: () => Promise<void>; routeSection: string; routeMonth: string; onRouteChange: (section: string, month?: string, options?: { scroll?: boolean }) => void; request?: { nonce: number; subtab: string } | null; onRequestHandled?: (nonce: number) => void; searchFocusKey?: string; onGoConnect: () => void }) {
  const [sub, setSub] = useState(() => (request && TRAINING_LOCAL_SUBTABS.includes(request.subtab) ? request.subtab : 'settimana'));
  const [reviewFrom, setReviewFrom] = useState('');
  const [reviewCurrentFrom, setReviewCurrentFrom] = useState('');
  const [reviewCompareFrom, setReviewCompareFrom] = useState('');
  const [focusActivity, setFocusActivity] = useState<string | null>(null);
  const routeSub = routeSection === 'revisione' || routeSection === 'mese' ? 'revisione' : '';
  const requestedSub = request && TRAINING_LOCAL_SUBTABS.includes(request.subtab) ? request.subtab : '';
  const activeSub = routeSub || requestedSub || sub;
  const monthValue = isValidMonth(routeMonth) ? routeMonth : monthNow();
  useEffect(() => {
    if (!request) return;
    if (TRAINING_LOCAL_SUBTABS.includes(request.subtab)) setSub(request.subtab);
    onRequestHandled?.(request.nonce);
  }, [request?.nonce]);
  function openAnalysis(activityId: string) {
    setFocusActivity(activityId);
    setSub('analisi');
    if (routeSub) onRouteChange('');
  }
  function selectSub(id: string) {
    if (id === 'revisione') {
      if (routeSection === 'revisione') scrollShellToTop(document, window);
      else onRouteChange('revisione');
      return;
    }
    setSub(id);
    if (routeSub) onRouteChange('');
    else scrollShellToTop(document, window);
  }
  const acts = [...activities(state)].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 12);
  const evs = events(state).filter((e) => e.date >= todayStr()).sort((a, b) => (a.date + (a.startTime || '')).localeCompare(b.date + (b.startTime || ''))).slice(0, 8);
  const sport = new Map<string, number>();
  acts.forEach((a) => sport.set(sportOf(a), (sport.get(sportOf(a)) || 0) + (Number(a.load) || 0)));
  return (
    <section>
      <div className="view-head"><p className="kicker">CARICO, CALENDARIO, ANALISI</p><h1>Allenamento.</h1><p>Tutte le discipline, non solo bici.</p></div>
      <div className="subtabs" role="tablist" aria-label="Sezioni allenamento" onKeyDown={tabKeyNav}>
        {[['settimana', 'Settimana'], ['revisione', 'Revisione'], ['archivio', 'Archivio'], ['builder', 'Builder'], ['analisi', 'Analisi'], ['forza', 'Forza'], ['board', 'Gare e gear']].map(([id, label]) => <button key={id} role="tab" aria-selected={activeSub === id} tabIndex={activeSub === id ? 0 : -1} className={activeSub === id ? 'active' : ''} onPointerEnter={() => { void preloadExtra(); }} onPointerDown={() => { void preloadExtra(); }} onFocus={() => { void preloadExtra(); }} onClick={() => selectSub(id)}>{label}</button>)}
      </div>
      {activeSub === 'settimana' && <div>
        {!acts.length && !evs.length && <EmptyState title="Ancora nessun allenamento" description="Collega Intervals.icu o una sorgente per importare attività e calendario." actionLabel="Apri Integrazioni" onAction={onGoConnect} />}
        <div className="grid two">
          <article className="card">
            <div className="card-head"><span className="kicker">Carico per sport</span><span className="mini">ultime attività</span></div>
            {[...sport.entries()].map(([g, l]) => <div className="macro" key={g}><div><span>{g}</span><span>{fmt(l)}</span></div><div className="progress"><span style={{ width: `${Math.min(100, l / Math.max(...sport.values(), 1) * 100)}%`, background: g === 'Corsa' ? 'var(--accent)' : g === 'Forza' ? 'var(--cyan)' : 'var(--gold)' }} /></div></div>)}
            {!sport.size && <p className="empty-mini">Nessuna attività: collega Intervals.icu.</p>}
          </article>
          <article className="card">
            <div className="card-head"><span className="kicker">Prossimi allenamenti</span><span className="mini">{evs.length}</span></div>
            {evs.length ? evs.map((e) => <div className="event" key={e.id || `${e.date}-${e.name}`}><strong>{e.name}</strong><span>{dateIt(e.date)} {e.startTime || ''} · {categoryLabel(e.category)}{e.load ? ` · carico ${fmt(e.load)}` : ''}</span></div>) : <p className="empty-mini">Niente in calendario nei prossimi giorni.</p>}
          </article>
        </div>
        <WeekPlanPanel state={state} toast={toast} refresh={refresh} defaultFrom={reviewFrom || undefined} currentPeriodStart={reviewCurrentFrom || todayStr()} onFromChange={setReviewFrom} onOpenAnalysis={openAnalysis} />
        <article className="card">
          <div className="card-head"><span className="kicker">Attività recenti</span><span className="mini">{acts.length}</span></div>
          {acts.length ? acts.map((a) => <div className="activity" key={a.id || `${a.date}-${a.name}`} data-search-key={searchKey('activity', activityTargetId(a))}><span className="sport">{sportOf(a).slice(0, 2).toUpperCase()}</span><div><strong>{a.name}</strong><p>{dateIt(a.date)} · {fmt(a.movingMin)} min · {fmt(a.distanceKm, 1)} km · {fmt(a.avgHr)} bpm · carico {fmt(a.load)}</p></div></div>) : <p className="empty-mini">Nessuna attività recente.</p>}
        </article>
      </div>}
      {activeSub === 'revisione' && (routeSection === 'mese'
        ? <MonthReviewPage key={monthValue} month={monthValue} onMonthChange={(next: string) => onRouteChange('mese', next, { scroll: false })} onBack={() => onRouteChange('revisione')} state={state} save={save} toast={toast} />
        : <WeekReviewPage state={state} save={save} toast={toast} defaultFrom={reviewFrom || undefined} compareFrom={reviewCompareFrom || undefined} currentPeriodStart={reviewCurrentFrom || todayStr()} onFromChange={setReviewFrom} onOpenAnalysis={openAnalysis} onOpenMonth={() => onRouteChange('mese')} />)}
      {activeSub === 'archivio' && <WeekArchivePanel
        toast={toast}
        onOpenPeriod={(from, currentFrom) => { setReviewFrom(from); setReviewCompareFrom(''); setReviewCurrentFrom(currentFrom); onRouteChange('revisione'); }}
        onComparePeriods={(from, compareFrom, currentFrom) => { setReviewFrom(from); setReviewCompareFrom(compareFrom); setReviewCurrentFrom(currentFrom); onRouteChange('revisione'); }}
      />}
      {activeSub === 'builder' && <WorkoutBuilder state={state} toast={toast} refresh={refresh} searchFocusKey={searchFocusKey} />}
      {activeSub === 'analisi' && <AnalysisPanel state={state} toast={toast} refresh={refresh} focus={focusActivity} onFocusHandled={() => setFocusActivity(null)} />}
      {activeSub === 'forza' && <StrengthPanel state={state} toast={toast} refresh={refresh} />}
      {activeSub === 'board' && <CoachBoard state={state} save={save} toast={toast} refresh={refresh} />}
    </section>
  );
}

/** Scanner barcode: apre la fotocamera posteriore, legge un codice e ferma subito lo stream. */
function BarcodeScanner({ onDetected, toast }: { onDetected: (code: string) => void; toast: (s: string) => void }) {
  const [env] = useState(() => barcodeEnvironment());
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const aliveRef = useRef(true);
  const detectedRef = useRef(onDetected);
  const toastRef = useRef(toast);
  detectedRef.current = onDetected;
  toastRef.current = toast;

  function stopStream(video?: HTMLVideoElement | null) {
    stopCameraStream(streamRef.current);
    streamRef.current = null;
    const target = video || videoRef.current;
    if (target) target.srcObject = null;
  }

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      stopCameraStream(streamRef.current);
      streamRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    const detector = createBarcodeDetector();
    if (!detector) {
      const message = barcodeSupportMessage({ supported: false, reason: 'detector' });
      setError(message);
      toastRef.current(message);
      stopStream(video);
      setOpen(false);
      return;
    }
    let cancelled = false;
    let timer = 0;
    video.srcObject = stream;
    const tick = async () => {
      if (cancelled) return;
      try {
        const code = pickBarcodeCode(await detector.detect(video));
        if (code && !cancelled) {
          cancelled = true;
          stopStream(video);
          setOpen(false);
          setError('');
          detectedRef.current(code);
          return;
        }
      } catch { /* anteprima non ancora pronta: riprova al giro dopo */ }
      if (!cancelled) timer = window.setTimeout(tick, 250);
    };
    void video.play().catch(() => {}).then(() => { if (!cancelled) void tick(); });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (video.srcObject) video.srcObject = null;
      stopCameraStream(streamRef.current);
      streamRef.current = null;
    };
  }, [open]);

  async function openCamera() {
    if (starting || open) return;
    setError('');
    if (!env.supported) {
      const message = barcodeSupportMessage(env);
      setError(message);
      toast(message);
      return;
    }
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia(rearCameraConstraints());
      if (!aliveRef.current) { stopCameraStream(stream); return; }
      streamRef.current = stream;
      setOpen(true);
    } catch (err: any) {
      const message = cameraErrorMessage(err);
      setError(message);
      toast(message);
    } finally { setStarting(false); }
  }

  function closeCamera() {
    stopStream();
    setOpen(false);
  }

  return (
    <div className="barcode-scan" role="group" aria-label="Scansione barcode con la fotocamera">
      <div className="row">
        <button type="button" className="btn small" onClick={open ? closeCamera : () => { void openCamera(); }} disabled={starting} aria-busy={starting}>{starting ? 'Apro…' : open ? 'Chiudi' : 'Scansiona barcode'}</button>
        {open ? <span className="mini" role="status">Inquadra il codice a barre.</span> : null}
      </div>
      {open ? <video ref={videoRef} className="barcode-video" autoPlay muted playsInline aria-label="Anteprima fotocamera per scansionare il barcode" /> : null}
      {error ? <p className="hint barcode-error" role="alert">{error}</p> : null}
    </div>
  );
}

/** Riga alimento del diario: macro compatti e pannello espandibile con fibre, zuccheri e sodio salvati. */
function DiaryMealRow({ m, busy, removeMeal }: { m: Any; busy: string; removeMeal: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const micros = diaryMicroRows(m);
  return (
    <div className="diary-meal">
      <div className="meal">
        <div><strong>{m.name}</strong><span>{m.meal} · {fmt(m.kcal)} kcal · P {fmt(m.protein)} · C {fmt(m.carbs)} · G {fmt(m.fat)}</span></div>
        <div className="diary-meal-actions">
          <button type="button" className="diary-micro-toggle" aria-expanded={open} aria-controls={panelId} aria-label={`${open ? 'Nascondi' : 'Mostra'} fibre, zuccheri e sodio di ${m.name}`} title="Fibre, zuccheri e sodio" onClick={() => setOpen((value) => !value)}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <button className="x" onClick={() => removeMeal(m.id)} disabled={!!busy} aria-busy={busy === `meal:${m.id}`} aria-label={`Elimina ${m.name}`}>{busy === `meal:${m.id}` ? '…' : '×'}</button>
        </div>
      </div>
      <dl className="diary-micro-panel" id={panelId} aria-label={`Fibre, zuccheri e sodio di ${m.name}`} hidden={!open}>
        {micros.map((micro) => (
          <div className="diary-micro-item" key={micro.key}>
            <dt>{micro.label}</dt>
            <dd className={micro.available ? '' : 'missing'}>{micro.text}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function NutritionView({ state, save, toast, refresh, request, onRequestHandled, searchFocusKey }: { state: Any; save: (s: Any) => Promise<void>; toast: (s: string) => void; refresh: () => Promise<void>; request?: { nonce: number; subtab: string } | null; onRequestHandled?: (nonce: number) => void; searchFocusKey?: string }) {
  const [sub, setSub] = useState(() => (request && NUTRITION_SUBTABS.includes(request.subtab) ? request.subtab : 'piano'));
  const [q, setQ] = useState('');
  const [barcode, setBarcode] = useState('');
  const [mealType, setMealType] = useState('colazione');
  const [results, setResults] = useState<Any[]>([]);
  const [busy, setBusy] = useState('');
  const [grams, setGrams] = useState('100');
  const [mealFilter, setMealFilter] = useState(DIARY_MEAL_FILTER_ALL);
  const foodSearchRef = useRef<HTMLInputElement | null>(null);
  const diet = state?.diet || {};
  const [goal, setGoal] = useState(diet.goal || 'performance');
  const [ppk, setPpk] = useState(String(diet.proteinPerKg ?? 1.8));
  const [fpk, setFpk] = useState(String(diet.fatPerKg ?? 0.9));
  const [waterMl, setWaterMl] = useState(String(diet.waterTargetMl ?? 2500));
  const [ck, setCk] = useState('');
  useEffect(() => {
    if (!request) return;
    if (NUTRITION_SUBTABS.includes(request.subtab)) setSub(request.subtab);
    onRequestHandled?.(request.nonce);
  }, [request?.nonce]);
  const activeSub = request && NUTRITION_SUBTABS.includes(request.subtab) ? request.subtab : sub;
  const day = todayStr();
  const nut = todayMeals(state);
  const mealGroups = groupDayMeals(nut.meals);
  const mealFilterOptions = diaryMealFilters(mealGroups.groups);
  const activeMealFilter = mealFilter === DIARY_MEAL_FILTER_ALL || !mealGroups.groups.some((group: Any) => group.meal === mealFilter) ? DIARY_MEAL_FILTER_ALL : mealFilter;
  const visibleMealGroups = filterDayGroups(mealGroups.groups, activeMealFilter);
  const microTotals = diaryMicroTotals(nut.meals);
  const microWeek = diaryMicroWeek(state?.nutrition, day);
  const tg = targets(state);
  const calorieChart = diaryCalorieChart(state?.nutrition, day, { targetKcal: tg.kcal });
  const ad = adaptiveTdee(state, tg.bmr);
  async function search(codeOverride?: unknown) {
    if (busy) return;
    const code = (typeof codeOverride === 'string' ? codeOverride : barcode).trim();
    if (!q.trim() && !code) { toast('Scrivi un alimento o un barcode'); return; }
    setBusy('search');
    try { const data = await api(`/api/foods/search?q=${encodeURIComponent(q)}&barcode=${encodeURIComponent(code)}`); setResults(data.foods || []); if (!data.foods?.length) toast('Nessun alimento trovato'); }
    catch (e: any) { toast(e.message || 'Ricerca non riuscita'); }
    finally { setBusy(''); }
  }
  async function addFood(food: Any) {
    if (busy) return;
    setBusy(`food:${food.name}`);
    const g = Math.max(10, Math.min(2000, Number(grams) || 100));
    const f = g / 100;
    const scale = (v: Any) => v === null || v === undefined ? null : Math.round((Number(v) || 0) * f * 10) / 10;
    const old = state?.nutrition?.[day] || { meals: [], waterMl: 0 };
    const meals = [...(old.meals || []), { id: Math.random().toString(36).slice(2), meal: mealType, name: `${food.name} (${g} g)`, grams: g, kcal: Math.round((Number(food.kcal) || 0) * f), protein: scale(food.protein), carbs: scale(food.carbs), fat: scale(food.fat), fiber: scale(food.fiber), sugar: scale(food.sugar), sodium: scale(food.sodium), saturatedFat: scale(food.saturatedFat), caffeine: scale(food.caffeine) }];
    const next = { ...state, nutrition: { ...(state.nutrition || {}), [day]: { ...old, meals } } };
    try {
      await save(next);
      toast(`${food.name} (${g} g) aggiunto`);
    } catch (e: any) { toast(e.message || 'Alimento non aggiunto: riprova.'); }
    finally { setBusy(''); }
  }
  async function saveDiet(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const n = (v: string, d: number) => { const x = Number(v); return Number.isFinite(x) ? x : d; };
    const next = { ...state, diet: { ...(state.diet || {}), goal, proteinPerKg: Math.min(4, Math.max(1, n(ppk, 1.8))), fatPerKg: Math.min(2, Math.max(0.4, n(fpk, 0.9))), waterTargetMl: Math.min(6000, Math.max(1000, n(waterMl, 2500))) } };
    setBusy('diet');
    try {
      await save(next);
      toast('Obiettivo aggiornato');
    } catch (e: any) { toast(e.message || 'Obiettivo non salvato: riprova.'); }
    finally { setBusy(''); }
  }
  async function saveCheckin(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const delta = Math.max(-300, Math.min(300, Math.round(Number(ck) || 0)));
    const checkins = [...(state?.diet?.checkins || []), { date: day, deltaKcal: delta }].slice(-24);
    const next = { ...state, diet: { ...(state.diet || {}), checkins } };
    setBusy('checkin');
    try {
      await save(next);
      setCk('');
      toast(`Check-in: ${delta >= 0 ? '+' : ''}${delta} kcal`);
    } catch (e: any) { toast(e.message || 'Check-in non salvato: riprova.'); }
    finally { setBusy(''); }
  }
  async function addWater() {
    if (busy) return;
    setBusy('water');
    const old = state?.nutrition?.[day] || { meals: [], waterMl: 0 };
    const next = { ...state, nutrition: { ...(state.nutrition || {}), [day]: { ...old, waterMl: (Number(old.waterMl) || 0) + 250 } } };
    try { await save(next); }
    catch (e: any) { toast(e.message || 'Acqua non salvata: riprova.'); }
    finally { setBusy(''); }
  }
  async function removeMeal(id: string) {
    if (busy) return;
    setBusy(`meal:${id}`);
    const old = state?.nutrition?.[day] || { meals: [], waterMl: 0 };
    const next = { ...state, nutrition: { ...(state.nutrition || {}), [day]: { ...old, meals: (old.meals || []).filter((m: Any) => m.id !== id) } } };
    try { await save(next); toast('Pasto eliminato'); }
    catch (e: any) { toast(e.message || 'Pasto non eliminato: riprova.'); }
    finally { setBusy(''); }
  }
  function exportDiaryCsv() {
    const rows = diaryRows(state);
    if (!rows.length) { toast('Diario alimentare vuoto: nessun pasto da esportare.'); return; }
    downloadCsv('diario-alimentare.csv', diaryCsv(state));
    toast('Diario alimentare esportato in CSV.');
  }
  function focusFoodSearch() {
    const input = foodSearchRef.current;
    if (!input) return;
    try { input.scrollIntoView({ block: 'center' }); } catch { /* scroll non disponibile */ }
    input.focus();
  }
  return (
    <section>
      <div className="view-head"><p className="kicker">CARBURANTE E DIETE</p><h1>Nutrizione.</h1>{tg.available ? <p>Target {fmt(tg.kcal)} kcal · P {fmt(tg.protein)} g · C {fmt(tg.carbs)} g · G {fmt(tg.fat)} g{tg.load >= 60 ? ' · giorno duro' : ''}.</p> : <p>Target non disponibile: completa il profilo in Corpo ({tg.missing.join(', ')}).</p>}</div>
      <div className="subtabs" role="tablist" aria-label="Sezioni nutrizione" onKeyDown={tabKeyNav}>
        {[['piano', 'Piano e gara'], ['diario', 'Diario'], ['ricette', 'Ricette e pasti']].map(([id, label]) => <button key={id} role="tab" aria-selected={activeSub === id} tabIndex={activeSub === id ? 0 : -1} className={activeSub === id ? 'active' : ''} onPointerEnter={() => preloadNutritionSubtab(id)} onPointerDown={() => preloadNutritionSubtab(id)} onFocus={() => preloadNutritionSubtab(id)} onClick={() => { setSub(id); scrollShellToTop(document, window); }}>{label}</button>)}
      </div>
      {activeSub === 'piano' && <NutritionPlanPanel state={state} save={save} toast={toast} />}
      {activeSub === 'ricette' && <RecipesPanel state={state} toast={toast} refresh={refresh} searchFocusKey={searchFocusKey} />}
      {activeSub === 'diario' && <div>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Oggi</span><span className="pill">{fmt(nut.kcal)} kcal</span></div>
          {tg.kcal == null ? <p className="empty-mini">Completa il profilo in Corpo per vedere il target kcal.</p> : <div className="display sm">{nut.kcal - tg.kcal <= 0 ? fmt(tg.kcal - nut.kcal) : `+${fmt(nut.kcal - tg.kcal)}`}<span className="unit">kcal {nut.kcal <= tg.kcal ? 'rimaste' : 'oltre'}</span></div>}
          <div className="macro"><div><span>Proteine</span><span>{fmt(nut.protein)} / {fmt(tg.protein)} g</span></div><div className="progress"><span style={{ width: `${Math.min(100, tg.protein ? nut.protein / tg.protein * 100 : 0)}%`, background: 'var(--accent)' }} /></div></div>
          <div className="macro"><div><span>Carboidrati</span><span>{fmt(nut.carbs)} / {fmt(tg.carbs)} g</span></div><div className="progress"><span style={{ width: `${Math.min(100, tg.carbs ? nut.carbs / tg.carbs * 100 : 0)}%`, background: 'var(--cyan)' }} /></div></div>
          <div className="macro"><div><span>Grassi</span><span>{fmt(nut.fat)} / {fmt(tg.fat)} g</span></div><div className="progress"><span style={{ width: `${Math.min(100, tg.fat ? nut.fat / tg.fat * 100 : 0)}%`, background: 'var(--gold)' }} /></div></div>
          <div className="row" style={{ marginTop: 14 }}><button className="btn small" onClick={addWater} disabled={!!busy}>{busy === 'water' ? 'Aggiungo…' : '+250 ml acqua'}</button><span className="mini">{fmt(nut.waterMl)} ml</span></div>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Aggiungi cibo</span><span className="mini">Open Food Facts gratuito</span></div>
          <div className="form-row"><input ref={foodSearchRef} aria-label="Cerca alimento" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca alimento (es. yogurt greco)" /><input aria-label="Barcode" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="Barcode" inputMode="numeric" /></div>
          <div className="row"><select aria-label="Pasto" value={mealType} onChange={(e) => setMealType(e.target.value)}><option value="colazione">Colazione</option><option value="pranzo">Pranzo</option><option value="cena">Cena</option><option value="spuntino">Spuntino</option></select><input aria-label="Porzione in grammi" value={grams} onChange={(e) => setGrams(e.target.value)} placeholder="Porzione g" inputMode="numeric" style={{ maxWidth: 110 }} /><button className="btn primary" onClick={search} disabled={!!busy}>{busy === 'search' ? 'Cerco…' : 'Cerca'}</button></div>
          <BarcodeScanner onDetected={(code) => { setBarcode(code); void search(code); }} toast={toast} />
          {results.length > 0 && <div className="search-results">{results.slice(0, 8).map((f, i) => <button className="food-result" key={`${f.barcode || f.name}-${i}`} onClick={() => addFood(f)} disabled={!!busy} aria-busy={busy === `food:${f.name}`}><strong>{f.name}</strong><span>{f.brand || 'Open Food Facts'} · {fmt(f.kcal)} kcal · P {fmt(f.protein)} C {fmt(f.carbs)} G {fmt(f.fat)}{f.fiber != null ? ` · fibre ${fmt(f.fiber, 1)}` : ''}{f.sodium != null ? ` · sodio ${fmt(f.sodium, 2)}` : ''}{busy === `food:${f.name}` ? ' · aggiungo…' : ''}</span></button>)}</div>}
          <p className="hint">Per 100 g. Open Food Facts: controlla l’etichetta.</p>
        </article>
      </div>
      {mealGroups.groups.length > 0 && (
        <div className="diary-meal-filter" role="group" aria-label="Filtra i pasti di oggi per gruppo">
          {mealFilterOptions.map((option: Any, index: number) => (
            <button
              key={`${option.key}:${index}`}
              type="button"
              className={`chip${activeMealFilter === option.key ? ' active' : ''}`}
              aria-pressed={activeMealFilter === option.key}
              aria-label={option.key === DIARY_MEAL_FILTER_ALL ? 'Mostra tutti i gruppi' : `Mostra solo ${option.label}`}
              onClick={() => setMealFilter(option.key)}
            >{option.label}</button>
          ))}
        </div>
      )}
      <article className="card">
        <div className="card-head"><span className="kicker">Pasti di oggi</span><span className="row"><span className="mini">{nut.meals.length}</span><button className="btn small" type="button" onClick={exportDiaryCsv} aria-label="Esporta il diario alimentare in CSV">Esporta diario CSV</button></span></div>
        {mealGroups.groups.length ? <>
          {visibleMealGroups.length ? visibleMealGroups.map((group: Any) => (
            <section className="diary-group" key={group.meal || 'altro'} aria-label={`${group.label}: ${fmt(group.totals.kcal)} kcal, P ${fmt(group.totals.protein)} g, C ${fmt(group.totals.carbs)} g, G ${fmt(group.totals.fat)} g`}>
              <div className="diary-group-head"><strong>{group.label}</strong><span className="mini">{fmt(group.totals.kcal)} kcal · P {fmt(group.totals.protein)} g · C {fmt(group.totals.carbs)} g · G {fmt(group.totals.fat)} g</span></div>
              {group.items.map((m: Any) => <DiaryMealRow key={m.id} m={m} busy={busy} removeMeal={removeMeal} />)}
            </section>
          )) : <p className="empty-mini">Nessun pasto in questo gruppo oggi.</p>}
          <div className="diary-total" aria-label={`Totale giornata: ${fmt(mealGroups.totals.kcal)} kcal, P ${fmt(mealGroups.totals.protein)} g, C ${fmt(mealGroups.totals.carbs)} g, G ${fmt(mealGroups.totals.fat)} g`}>
            <strong>Totale giornata</strong><span className="mini">{fmt(mealGroups.totals.kcal)} kcal · P {fmt(mealGroups.totals.protein)} g · C {fmt(mealGroups.totals.carbs)} g · G {fmt(mealGroups.totals.fat)} g</span>
          </div>
        </> : <EmptyState className="empty-state-inline" title="Nessun pasto registrato oggi" description="Cerca un alimento o aggiungi una ricetta per iniziare il diario." actionLabel="Cerca un alimento" onAction={focusFoodSearch} />}
        <dl className="diary-micro-totals" aria-label={`Totali giornalieri di fibre, zuccheri e sodio: ${microTotals.map((micro: Any) => `${micro.label} ${micro.text}`).join(', ')}`}>
          {microTotals.map((micro: Any) => (
            <div className="diary-micro-total" key={micro.key}>
              <dt>{micro.label}</dt>
              <dd className={micro.available ? '' : 'missing'}>{micro.text}</dd>
            </div>
          ))}
        </dl>
      </article>
      {microWeek && (
        <article className="card diary-micro-week-card">
          <div className="card-head"><span className="kicker">Fibre, zuccheri e sodio ultimi 7 giorni</span><span className="mini">{microWeek.daysWithData}/7 giorni con pasti</span></div>
          {microWeek.nutrients.map((nutrient: Any) => (
            <section className="diary-mw-nutrient" key={nutrient.key}>
              <div className="diary-mw-head"><strong>{nutrient.label}</strong><span className="mini">{nutrient.daysWithData}/7 giorni con dati</span></div>
              <ol className="diary-mw-bars" role="list" aria-label={`${nutrient.label} degli ultimi 7 giorni: ${nutrient.days.map((d: Any) => `${dateIt(d.date)} ${d.text}`).join(', ')}`}>
                {nutrient.days.map((d: Any) => (
                  <li className={`diary-mw-day${d.date === day ? ' today' : ''}${d.available ? '' : ' empty'}`} key={d.date} role="listitem" aria-label={`${nutrient.label}, ${dateIt(d.date)}: ${d.text}`} title={`${d.date}: ${d.text}`}>
                    <span className="diary-mw-value" aria-hidden="true">{d.available ? d.text.replace(' g', '') : '—'}</span>
                    <span className="diary-mw-track" aria-hidden="true"><span style={{ height: `${d.heightPercent}%` }} /></span>
                    <span className="diary-mw-label" aria-hidden="true">{d.date.slice(8)}</span>
                  </li>
                ))}
              </ol>
            </section>
          ))}
          <p className="hint">Solo i pasti registrati negli ultimi 7 giorni; «—» dove il nutriente non è disponibile e nessun valore viene stimato.</p>
        </article>
      )}
      <article className="card diary-calories-card">
        <div className="card-head"><span className="kicker">Calorie ultimi 14 giorni</span><span className="mini">{fmt(calorieChart.daysWithData)}/14 giorni con pasti</span></div>
        <div className="diary-cal-chart">
          {calorieChart.targetPercent != null && <span className="diary-cal-target" aria-hidden="true" style={{ bottom: `${14 + Math.round((calorieChart.targetPercent / 100) * 64)}px` }} />}
          <ol className="diary-cal-bars" role="list" aria-label={`Calorie degli ultimi 14 giorni: ${fmt(calorieChart.daysWithData)} giorni con pasti registrati${calorieChart.targetKcal != null ? `, target ${fmt(calorieChart.targetKcal)} kcal al giorno` : ''}`}>
            {calorieChart.days.map((d: Any) => (
              <li className={`diary-cal-day${d.date === day ? ' today' : ''}${d.logged ? '' : ' empty'}`} key={d.date} role="listitem" aria-label={`${dateIt(d.date)}: ${d.logged ? `${fmt(d.kcal)} kcal` : 'nessun pasto registrato'}`} title={`${d.date}: ${d.logged ? `${fmt(d.kcal)} kcal` : 'nessun pasto registrato'}`}>
                <span className="diary-cal-value" aria-hidden="true">{d.logged ? fmt(d.kcal) : ''}</span>
                <span className="diary-cal-track" aria-hidden="true"><span style={{ height: `${d.heightPercent}%` }} /></span>
                <span className="diary-cal-label" aria-hidden="true">{d.date.slice(8)}</span>
              </li>
            ))}
          </ol>
        </div>
        <p className="hint">Solo i pasti registrati nel diario; i giorni senza pasti restano vuoti e non sono stimati.{calorieChart.targetKcal != null ? ` Linea tratteggiata: target ${fmt(calorieChart.targetKcal)} kcal al giorno.` : ''}</p>
      </article>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Spesa energetica</span><span className="pill">stima</span></div>
          {ad ? <div>
            <div className="display sm">{fmt(ad.tdee)}<span className="unit">kcal / giorno</span></div>
            <p className="hint">Media {fmt(ad.avgIntake)} kcal in {ad.intakeDays} giorni; {ad.deltaKg > 0 ? '+' : ''}{fmt(ad.deltaKg, 2)} kg dal {dateIt(ad.from)} al {dateIt(ad.to)}. Stima, non valore clinico.</p>
            <form onSubmit={saveCheckin} className="form-row"><input aria-label="Correzione kcal" value={ck} onChange={(e) => setCk(e.target.value)} placeholder="Correzione kcal (-300…300)" inputMode="numeric" /><button className="btn" type="submit" disabled={!!busy}>{busy === 'checkin' ? 'Salvo…' : 'Salva check-in'}</button></form>
            {ad.lastCheck && <p className="hint">Ultimo check-in {dateIt(ad.lastCheck.date)}: {Number(ad.lastCheck.deltaKcal) >= 0 ? '+' : ''}{fmt(ad.lastCheck.deltaKcal)} kcal sull’obiettivo.</p>}
          </div> : <p className="empty-mini">Servono almeno 4 giorni di diario e 3 pesate negli ultimi 14 giorni: la stima TDEE compare qui.</p>}
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Obiettivo e macro</span></div>
          <form onSubmit={saveDiet} className="form">
            <div className="form-row"><select value={goal} onChange={(e) => setGoal(e.target.value)}><option value="performance">Performance</option><option value="maintain">Mantenimento</option><option value="cut">Cut</option><option value="gain">Massa</option></select><label>Proteine g/kg<input type="number" step="0.1" value={ppk} onChange={(e) => setPpk(e.target.value)} /></label></div>
            <div className="form-row"><label>Grassi g/kg<input type="number" step="0.1" value={fpk} onChange={(e) => setFpk(e.target.value)} /></label><label>Acqua ml<input type="number" step="100" value={waterMl} onChange={(e) => setWaterMl(e.target.value)} /></label></div>
            <button className="btn primary" type="submit" disabled={!!busy}>{busy === 'diet' ? 'Salvo…' : 'Salva obiettivo'}</button>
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
  const [busy, setBusy] = useState('');
  const measureWeightRef = useRef<HTMLInputElement | null>(null);
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const fd = new FormData(form);
    const num = (v: any) => { const s = String(v || '').trim(); const n = Number(s); return s && Number.isFinite(n) ? n : null; };
    const item = { id: Math.random().toString(36).slice(2), date: String(fd.get('date') || todayStr()), weightKg: num(fd.get('weightKg')), waistCm: num(fd.get('waistCm')), chestCm: num(fd.get('chestCm')), notes: String(fd.get('notes') || '') };
    if (item.weightKg == null && item.waistCm == null && item.chestCm == null) { toast('Aggiungi almeno una misura'); return; }
    const next = { ...state, body: { ...(state.body || {}), measurements: [...rows, item] } };
    setBusy('add');
    try {
      await save(next);
      form.reset();
      toast('Misura salvata');
    } catch (err: any) { toast(err?.message || 'Misura non salvata: riprova.'); }
    finally { setBusy(''); }
  }
  async function del(id: string) {
    if (busy) return;
    if (!window.confirm('Eliminare questa misura?')) return;
    setBusy(`del:${id}`);
    const next = { ...state, body: { ...(state.body || {}), measurements: rows.filter((r: Any) => r.id !== id) } };
    try { await save(next); toast('Misura eliminata'); }
    catch (err: any) { toast(err?.message || 'Misura non eliminata: riprova.'); }
    finally { setBusy(''); }
  }
  function focusMeasureForm() {
    const input = measureWeightRef.current;
    if (!input) return;
    try { input.scrollIntoView({ block: 'center' }); } catch { /* scroll non disponibile */ }
    input.focus();
  }
  return (
    <section>
      <div className="view-head"><p className="kicker">PESO, MISURE, PROFILO</p><h1>Corpo.</h1><p>La tendenza conta più del singolo numero.</p></div>
      <div className="grid two">
        <article className="card"><div className="card-head"><span className="kicker">Peso</span><span className="pill">{wt ? `${fmt(wt.kg, 1)} kg` : '—'}</span></div><div className="display">{wt ? fmt(wt.kg, 1) : '—'}<span className="unit">kg</span></div><p className="hint">{wt ? `Ultima misura ${dateIt(wt.date)}.` : 'Aggiungi una misura o sincronizza Intervals.'}</p></article>
        <article className="card" data-search-key={searchKey('action', 'add-weight')}>
          <div className="card-head"><span className="kicker">Aggiungi misura</span></div>
          <form onSubmit={add} className="form">
            <div className="form-row"><label>Data<input type="date" name="date" defaultValue={todayStr()} /></label><label>Peso kg<input ref={measureWeightRef} type="number" step="0.1" name="weightKg" placeholder="75.0" /></label></div>
            <div className="form-row"><label>Vita cm<input type="number" step="0.5" name="waistCm" placeholder="82" /></label><label>Torace cm<input type="number" step="0.5" name="chestCm" placeholder="98" /></label></div>
            <label>Note<input name="notes" placeholder="Mattino, a digiuno" /></label>
            <button className="btn primary" type="submit" disabled={!!busy}>{busy === 'add' ? 'Salvo…' : 'Salva misura'}</button>
          </form>
        </article>
      </div>
      <ProfileCard state={state} save={save} toast={toast} />
      <RecoveryPanel state={state} save={save} toast={toast} />
      <article className="card">
        <div className="card-head"><span className="kicker">Recupero e tendenze</span><span className="mini">ultimi 28 giorni</span></div>
        {hrv ? <div className="metrics"><div><strong>{fmt(hrv.last, 0)} ms</strong><span>HRV oggi</span></div><div><strong style={{ color: hrv.z >= -0.5 ? 'var(--ok)' : 'var(--danger)' }}>{hrv.z > 0 ? '+' : ''}{fmt(hrv.z, 1)}</strong><span>Z-score</span></div><div><strong>{fmt(hrv.mean, 1)} ± {fmt(hrv.sd, 1)}</strong><span>Baseline {hrv.n} g</span></div></div> : <p className="empty-mini">Servono 7 giorni di HRV: la baseline a 28 giorni compare qui.</p>}
        <p className="hint">Sonno 7 g: {sl ? `${fmt(sl.avg7, 1)} h (${sl.n} notti)` : '—'}. Peso: {lastTrend ? `${fmt(lastTrend.kg, 1)} kg · EMA ${fmt(lastTrend.ema, 1)} kg` : '—'}.</p>
      </article>
      <article className="card">
        <div className="card-head"><span className="kicker">Misure recenti</span><span className="mini">{rows.length}</span></div>
        {rows.length ? rows.slice(0, 12).map((m: Any) => <div className="meal" key={m.id}><div><strong>{dateIt(m.date)}</strong><span>{[m.weightKg != null ? `${fmt(m.weightKg, 1)} kg` : '', m.waistCm != null ? `vita ${fmt(m.waistCm, 1)} cm` : '', m.chestCm != null ? `torace ${fmt(m.chestCm, 1)} cm` : '', m.notes].filter(Boolean).join(' · ')}</span></div><button className="x" onClick={() => del(m.id)} disabled={!!busy} aria-busy={busy === `del:${m.id}`} aria-label="Elimina misura">{busy === `del:${m.id}` ? '…' : '×'}</button></div>) : <EmptyState className="empty-state-inline" title="Nessuna misura manuale" description="Aggiungi peso, vita o torace: la tendenza compare qui." actionLabel="Aggiungi misura" onAction={focusMeasureForm} />}
      </article>
    </section>
  );
}

function ChatPanel({ providers, threads, threadId, setThreadId, messages, setMessages, onRefresh, toast }: { providers: Any[]; threads: Any[]; threadId: string | null; setThreadId: (s: string | null) => void; messages: Any[]; setMessages: (a: Any[]) => void; onRefresh: () => Promise<void>; toast: (s: string) => void }) {
  const [text, setText] = useState('');
  const [providerId, setProviderId] = useState('');
  const [busy, setBusy] = useState('');
  const [threadBusy, setThreadBusy] = useState(false);
  const [error, setError] = useState('');
  const messagesRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!threadId) { setMessages([]); return; }
    api(`/api/chat/threads/${threadId}`).then((d) => setMessages(d.messages || [])).catch((e: any) => { setMessages([]); setError(e?.message || 'Messaggi non caricati: riprova.'); });
  }, [threadId]);
  useEffect(() => {
    const element = messagesRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messages]);
  useEffect(() => {
    if (providerId && !providers.some((p: Any) => p.id === providerId)) setProviderId('');
  }, [providers, providerId]);
  async function openThread(id: string) {
    const t = threads.find((x: Any) => x.id === id);
    setError('');
    setProviderId(t?.providerId && providers.some((p: Any) => p.id === t.providerId) ? t.providerId : '');
    setThreadId(id);
  }
  async function newThread() {
    if (threadBusy) return;
    setError(''); setThreadBusy(true);
    try { const d = await api('/api/chat/threads', { method: 'POST', body: JSON.stringify({ title: 'Coach', providerId: providerId || null }) }); setThreadId(d.thread.id); setMessages([]); await onRefresh(); }
    catch (e: any) { const message = e.message || 'Nuova chat non riuscita: riprova.'; setError(message); toast(message); }
    finally { setThreadBusy(false); }
  }
  async function send() {
    if (!text.trim() || busy) return;
    setBusy('send'); setError('');
    const msg = text.trim();
    setText('');
    let tid = threadId;
    let optimistic = false;
    try {
      if (!tid) {
        const c = await api('/api/chat/threads', { method: 'POST', body: JSON.stringify({ title: 'Coach', providerId: providerId || null }) });
        tid = c.thread.id; setThreadId(tid); await onRefresh();
      }
      setMessages([...messages, { id: `local-${Date.now()}`, role: 'user', content: msg }]);
      optimistic = true;
      const d = await api(`/api/chat/threads/${tid}/messages`, { method: 'POST', body: JSON.stringify({ content: msg, providerId }) });
      setMessages(d.messages || []);
      await onRefresh();
    } catch (e: any) {
      const message = e.message || 'Chat non riuscita: riprova.';
      setError(message);
      toast(message);
      setText((current) => current || msg);
      if (optimistic && tid) {
        api(`/api/chat/threads/${tid}`).then((d) => setMessages(d.messages || [])).catch(() => {});
      }
    } finally { setBusy(''); }
  }
  return (
    <article className="card">
      <div className="card-head"><span className="kicker">Coach AI</span><button className="btn small" onClick={newThread} disabled={threadBusy || !!busy}>{threadBusy ? 'Creo…' : 'Nuova chat'}</button></div>
      <div className="chat-layout">
        <div className="threads">{threads.length ? threads.map((t) => <button key={t.id} className={`thread${threadId === t.id ? ' active' : ''}`} onClick={() => openThread(t.id)}>{t.title}</button>) : <p className="empty-mini">Nessun thread: scrivi la prima domanda.</p>}</div>
        <div className="chat">
          <div className="messages" ref={messagesRef} aria-live="polite">{messages.length ? messages.map((m: Any) => <div className={`msg ${m.role}`} key={m.id}><strong>{m.role === 'user' ? 'Tu' : 'Coach'}</strong><p>{m.content}</p></div>) : <p className="empty-mini">Chiedi: “Come sto oggi?”, “Adatta la settimana”, “Cosa mangio prima della soglia?”. Il coach locale funziona senza chiave.</p>}</div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="chat-input"><textarea aria-label="Scrivi al coach" value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Scrivi al coach…" /><select aria-label="Provider del coach" value={providerId} onChange={(e) => { setProviderId(e.target.value); setError(''); }}><option value="">Coach locale</option>{providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><button className="btn primary" onClick={send} disabled={!!busy || !text.trim()}>{busy ? 'Invio…' : 'Invia'}</button></div>
        </div>
      </div>
    </article>
  );
}

const AI_OAUTH_PENDING_KEY = 'hah_ai_oauth_pending';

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
  const [pError, setPError] = useState('');
  const [oauthBusy, setOauthBusy] = useState('');
  const [oauthPending, setOauthPending] = useState<Any>(null);
  const [oauthCode, setOauthCode] = useState('');
  const [scopeDrafts, setScopeDrafts] = useState<Record<string, string[]>>({});
  const [modeBusy, setModeBusy] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [codeBusy, setCodeBusy] = useState(false);
  const [linkBusy, setLinkBusy] = useState('');
  const [rosterBusy, setRosterBusy] = useState(false);
  const [athleteBusy, setAthleteBusy] = useState('');
  const [providerBusy, setProviderBusy] = useState('');
  useEffect(() => {
    coachRoster();
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('ai');
    if (outcome) {
      if (outcome === 'connected') {
        toast(`Provider AI collegato con OAuth${params.get('source') ? `: ${params.get('source')}` : ''}`);
        void onRefresh();
      } else if (outcome === 'error') {
        const message = `Accesso OAuth non riuscito: ${params.get('reason') || 'motivo non indicato'}`;
        setPError(message);
        toast(message);
      }
      params.delete('ai'); params.delete('source'); params.delete('reason');
      const query = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    }
    try {
      const saved = JSON.parse(window.localStorage.getItem(AI_OAUTH_PENDING_KEY) || 'null');
      if (saved?.pending && saved?.at && Date.now() - Number(saved.at) < 15 * 60 * 1000) {
        setOauthPending(saved);
        if (saved.name) setPName(saved.name);
        if (saved.kind) setPKind(saved.kind);
        if (saved.model) setPModel(saved.model);
      } else if (saved) window.localStorage.removeItem(AI_OAUTH_PENDING_KEY);
    } catch { /* storage non disponibile */ }
  }, []);
  async function saveMode(v: string) {
    if (modeBusy) return;
    if (v === mode) { toast(`Modalità: ${modeLabel(v)}`); return; }
    setModeBusy(v);
    try { await api('/api/profile', { method: 'PATCH', body: JSON.stringify({ mode: v }) }); setMode(v); await onRefresh(); toast(`Modalità: ${modeLabel(v)}`); }
    catch (e: any) { toast(e.message || 'Modalità non salvata: riprova.'); }
    finally { setModeBusy(''); }
  }
  async function inviteCoach() {
    if (inviteBusy) return;
    setInviteBusy(true);
    try { const d = await api('/api/coach/invite', { method: 'POST' }); setInvite(d.link); if (!d.existing) toast('Codice invito creato'); else toast('Hai già un coach attivo'); }
    catch (e: any) { toast(e.message || 'Invito non creato: riprova.'); }
    finally { setInviteBusy(false); }
  }
  async function acceptCode() {
    if (codeBusy) return;
    if (!code.trim()) { toast('Scrivi il codice coach'); return; }
    setCodeBusy(true);
    try { await api('/api/coach/accept', { method: 'POST', body: JSON.stringify({ code }) }); setCode(''); toast('Coach collegato'); await onRefresh(); }
    catch (e: any) { toast(e.message || 'Codice coach non valido: riprova.'); }
    finally { setCodeBusy(false); }
  }
  async function revoke(id: string) {
    if (linkBusy) return;
    if (!window.confirm('Revocare l’accesso del coach ai tuoi dati?')) return;
    setLinkBusy(`revoke:${id}`);
    try { await api(`/api/coach/revoke/${id}`, { method: 'POST' }); toast('Consenso revocato'); await onRefresh(); }
    catch (e: any) { toast(e.message || 'Revoca non riuscita: riprova.'); }
    finally { setLinkBusy(''); }
  }
  async function consent(linkId: string, scopes: string[]) {
    if (linkBusy) return;
    setLinkBusy(`consent:${linkId}`);
    try {
      await api(`/api/coach/consent/${linkId}`, { method: 'POST', body: JSON.stringify({ scopes }) });
      await onRefresh();
      setScopeDrafts((drafts) => { const next = { ...drafts }; delete next[linkId]; return next; });
      toast('Consensi aggiornati');
    } catch (e: any) { toast(e.message || 'Consensi non salvati: riprova.'); }
    finally { setLinkBusy(''); }
  }
  async function coachRoster() {
    if (rosterBusy) return;
    setRosterBusy(true);
    try { const d = await api('/api/coach/roster'); setRoster(d.roster || []); }
    catch (e: any) { setRoster([]); toast(e.message || 'Roster non caricato: riprova.'); }
    finally { setRosterBusy(false); }
  }
  async function openAthlete(id: string) {
    if (athleteBusy) return;
    setAthleteBusy(id);
    try { const d = await api(`/api/coach/athlete/${id}`); setCoachAthlete(d); }
    catch (e: any) { toast(e.message || 'Atleta non caricato: riprova.'); }
    finally { setAthleteBusy(''); }
  }
  async function addProvider() {
    if (providerBusy) return;
    if (!pName.trim()) { setPError('Dai un nome al provider.'); toast('Dai un nome al provider'); return; }
    setPError(''); setProviderBusy('add');
    try {
      await api('/api/ai/providers', { method: 'POST', body: JSON.stringify({ name: pName, kind: pKind, baseUrl: pBase, model: pModel, apiKey: pKey }) });
      setPName(''); setPKey(''); setPBase(''); setPModel('');
      toast('Provider salvato'); await onRefresh();
    } catch (e: any) { const message = e.message || 'Salvataggio del provider non riuscito'; setPError(message); toast(message); }
    finally { setProviderBusy(''); }
  }
  async function startOAuth() {
    if (providerBusy || oauthBusy) return;
    setPError('');
    if (!pName.trim()) { setPError('Dai un nome al provider prima di accedere con OAuth.'); toast('Dai un nome al provider'); return; }
    setOauthBusy('start');
    try {
      const d = await api('/api/ai/oauth/start', { method: 'POST', body: JSON.stringify({ name: pName, kind: pKind, model: pModel }) });
      if (d.mode === 'code') {
        const pending = { pending: d.pending, name: pName, kind: pKind, model: pModel, at: Date.now() };
        try { window.localStorage.setItem(AI_OAUTH_PENDING_KEY, JSON.stringify(pending)); } catch { /* storage non disponibile */ }
        setOauthPending(pending);
        const opened = window.open(d.authorizeUrl, '_blank');
        if (!opened) window.location.href = d.authorizeUrl;
      } else {
        window.location.href = d.authorizeUrl;
      }
    } catch (e: any) { const message = e.message || 'Accesso OAuth non disponibile'; setPError(message); toast(message); }
    finally { setOauthBusy(''); }
  }
  async function finishOAuth() {
    if (!oauthPending?.pending || oauthBusy) return;
    if (!oauthCode.trim()) { setPError('Incolla il codice mostrato da Claude dopo l’accesso.'); toast('Incolla il codice OAuth'); return; }
    setOauthBusy('finish'); setPError('');
    try {
      const d = await api('/api/ai/oauth/finish', { method: 'POST', body: JSON.stringify({ code: oauthCode, pending: oauthPending.pending }) });
      try { window.localStorage.removeItem(AI_OAUTH_PENDING_KEY); } catch { /* storage non disponibile */ }
      setOauthPending(null); setOauthCode('');
      setPName(''); setPModel(''); setPKey('');
      toast(`Provider collegato con OAuth${d.provider?.name ? `: ${d.provider.name}` : ''}`);
      await onRefresh();
    } catch (e: any) { const message = e.message || 'Accesso OAuth non riuscito'; setPError(message); toast(message); }
    finally { setOauthBusy(''); }
  }
  function cancelOAuth() {
    try { window.localStorage.removeItem(AI_OAUTH_PENDING_KEY); } catch { /* storage non disponibile */ }
    setOauthPending(null); setOauthCode(''); setPError('');
  }
  async function delProvider(id: string) {
    if (providerBusy) return;
    if (!window.confirm('Rimuovere questo provider AI? La chiave salvata viene eliminata.')) return;
    setProviderBusy(`del:${id}`);
    try { await api(`/api/ai/providers/${id}`, { method: 'DELETE' }); toast('Provider rimosso'); await onRefresh(); }
    catch (e: any) { toast(e.message || 'Provider non rimosso: riprova.'); }
    finally { setProviderBusy(''); }
  }
  const links = me.links || [];
  const scopeLabels: Record<string, string> = { activities: 'Allenamenti', wellness: 'Benessere e corpo', nutrition: 'Nutrizione', notes: 'Regole e note', chat: 'Chat AI', plans: 'Piani' };
  const linkStatusLabels: Record<string, string> = { pending: 'in attesa', active: 'attivo', revoked: 'revocato' };
  const providerKindLabels: Record<string, string> = { local: 'Locale', openai: 'OpenAI', anthropic: 'Anthropic', google: 'Google Gemini', groq: 'Groq', openrouter: 'OpenRouter', mistral: 'Mistral' };
  const oauthKinds: string[] = Array.isArray(me.aiOAuthKinds) ? me.aiOAuthKinds : [];
  const canOAuth = oauthKinds.includes(pKind);
  const allScopes = Object.keys(scopeLabels);
  return (
    <section>
      <div className="view-head"><p className="kicker">IL TUO METODO</p><h1>Coach.</h1><p>Da solo, con il coach AI, un coach umano o la squadra.</p></div>
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Modalità</span><span className="pill">{modeLabel(mode)}</span></div>
          <div className="mode-grid">{[['solo', 'Solo'], ['ai', 'Coach AI'], ['coach', 'Coach umano'], ['team', 'Squadra']].map(([v, l]) => <button key={v} className={`mode${mode === v ? ' active' : ''}`} onClick={() => saveMode(v)} disabled={!!modeBusy} aria-busy={modeBusy === v}>{modeBusy === v ? 'Salvo…' : l}</button>)}</div>
          <p className="hint">Cambi quando vuoi; decidi tu cosa condividere.</p>
          <div className="card-head" style={{ marginTop: 16 }}><span className="kicker">Coach umano</span></div>
          <div className="row"><button className="btn" onClick={inviteCoach} disabled={inviteBusy}>{inviteBusy ? 'Creo invito…' : 'Crea invito per un coach'}</button></div>
          {invite && <div className="code-box"><span>{invite.inviteCode || invite.code || '—'}</span><small>Il coach lo inserisce in “Accetta codice coach”.</small></div>}
          {links.length > 0 && <div style={{ marginTop: 12 }}>{links.map((l: Any) => {
            const selectedScopes: string[] = scopeDrafts[l.id] ?? l.scopes ?? [];
            return <div className="coach-link" key={l.id}>
              <div className="coach-link-main"><strong>{l.coach?.displayName || l.coach?.email || (l.status === 'pending' ? 'Invito in attesa' : 'Coach')}</strong><span>{linkStatusLabels[l.status] || l.status}{l.inviteCode ? ` · ${l.inviteCode}` : ''}</span>
                {l.status === 'active' && <fieldset className="consent-list"><legend>Ambiti condivisi</legend>{allScopes.map((scope) => <label key={scope}><input type="checkbox" checked={selectedScopes.includes(scope)} onChange={(e) => setScopeDrafts((drafts) => { const current = drafts[l.id] ?? l.scopes ?? []; return { ...drafts, [l.id]: e.target.checked ? [...current, scope] : current.filter((item: string) => item !== scope) }; })} />{scopeLabels[scope]}</label>)}</fieldset>}
              </div>
              {l.status === 'active' && <div className="row"><button className="btn small" onClick={() => consent(l.id, selectedScopes)} disabled={!scopeDrafts[l.id] || !!linkBusy} aria-busy={linkBusy === `consent:${l.id}`} aria-label="Salva gli ambiti condivisi">{linkBusy === `consent:${l.id}` ? 'Salvo…' : 'Salva'}</button><button className="x" onClick={() => revoke(l.id)} disabled={!!linkBusy} aria-busy={linkBusy === `revoke:${l.id}`} aria-label="Revoca accesso al coach">{linkBusy === `revoke:${l.id}` ? '…' : '×'}</button></div>}
            </div>;
          })}</div>}
          <div className="form-row" style={{ marginTop: 12 }}><input aria-label="Codice coach" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Codice coach" /><button className="btn" onClick={acceptCode} disabled={codeBusy}>{codeBusy ? 'Collego…' : 'Accetta codice coach'}</button></div>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">I tuoi coach AI</span><span className="mini">BYOK · gratis</span></div>
          {me.aiProviders?.length ? me.aiProviders.map((p: Any) => <div className="link-row" key={p.id}><div><strong>{p.name}</strong><span>{providerKindLabels[p.kind] || p.kind}{p.model ? ` · ${p.model}` : ''}{p.oauth ? ' · OAuth' : p.hasKey ? ' · chiave salvata' : ''}</span></div>{p.kind !== 'local' && <button className="btn small" onClick={() => delProvider(p.id)} disabled={!!providerBusy}>{providerBusy === `del:${p.id}` ? 'Rimuovo…' : 'Rimuovi'}</button>}</div>) : <p className="empty-mini">Nessun provider: il Coach locale è sempre disponibile, gratis.</p>}
          <div className="form" style={{ marginTop: 12 }}>
            <div className="form-row"><input aria-label="Nome provider" value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Nome (es. Claude)" /><select aria-label="Tipo provider" value={pKind} onChange={(e) => { setPKind(e.target.value); setPError(''); }}><option value="openai">OpenAI</option><option value="anthropic">Anthropic Claude</option><option value="google">Google Gemini</option><option value="groq">Groq</option><option value="openrouter">OpenRouter</option><option value="mistral">Mistral</option></select></div>
            <div className="form-row"><input aria-label="Base URL provider" value={pBase} onChange={(e) => setPBase(e.target.value)} placeholder="Base URL ufficiale provider (opzionale)" /><input aria-label="Modello provider" value={pModel} onChange={(e) => setPModel(e.target.value)} placeholder="Modello (es. claude-3-5-haiku-latest)" /></div>
            <input aria-label="API key del provider" type="password" value={pKey} onChange={(e) => setPKey(e.target.value)} placeholder="API key (resta cifrata sul server)" autoComplete="off" />
            <div className="row"><button className="btn primary" onClick={addProvider} disabled={!!providerBusy || !!oauthBusy}>{providerBusy === 'add' ? 'Salvo…' : 'Salva provider'}</button>{canOAuth && !oauthPending && <button type="button" className="btn" onClick={startOAuth} disabled={!!providerBusy || !!oauthBusy}>{oauthBusy === 'start' ? 'Apro l’accesso…' : 'Accedi con OAuth'}</button>}</div>
            {oauthPending && <div className="code-box" style={{ marginTop: 4 }}>
              <p className="hint">Accesso {providerKindLabels[oauthPending.kind] || oauthPending.kind} aperto: dopo il consenso copia il codice mostrato e incollalo qui.</p>
              <input aria-label="Codice OAuth del provider" value={oauthCode} onChange={(e) => setOauthCode(e.target.value)} placeholder="Codice (codice#state)" autoComplete="off" />
              <div className="row" style={{ marginTop: 8 }}><button type="button" className="btn primary" onClick={finishOAuth} disabled={!!oauthBusy}>{oauthBusy === 'finish' ? 'Collego…' : 'Completa accesso OAuth'}</button><button type="button" className="btn small" onClick={cancelOAuth}>Annulla</button></div>
            </div>}
          </div>
          {pError && <p className="error" role="alert">{pError}</p>}
          <p className="hint">Chiavi cifrate sul server. Coach locale senza chiavi; OAuth per OpenRouter e Claude, API key per gli altri.</p>
        </article>
      </div>
      <ChatPanel providers={me.aiProviders || []} threads={threads} threadId={threadId} setThreadId={setThreadId} messages={messages} setMessages={setMessages} onRefresh={onRefresh} toast={toast} />
      <div className="grid two">
        <article className="card">
          <div className="card-head"><span className="kicker">Roster coach</span><button className="btn small" onClick={coachRoster} disabled={rosterBusy}>{rosterBusy ? 'Aggiorno…' : 'Aggiorna'}</button></div>
          {roster.length ? roster.map((r: Any) => <div className="link-row" key={r.id}><div><strong>{r.athlete?.displayName || 'Atleta'}</strong><span>{r.scopes?.map((scope: string) => scopeLabels[scope] || scope).join(', ') || 'nessuno scope'}</span></div><button className="btn small" onClick={() => openAthlete(r.athleteId)} disabled={!!athleteBusy}>{athleteBusy === r.athleteId ? 'Apro…' : 'Apri'}</button></div>) : <p className="empty-mini">Nessun atleta collegato: accetta un codice invito qui sopra.</p>}
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Atleta condiviso</span><span className="pill">{coachAthlete ? 'consentito' : '—'}</span></div>
          {coachAthlete ? <div><strong>{coachAthlete.profile?.displayName || 'Atleta'}</strong><p className="hint">Ambiti: {coachAthlete.scopes?.map((scope: string) => scopeLabels[scope] || scope).join(', ') || 'nessuno'}</p><p className="hint">Attività: {coachAthlete.state?.intervals?.activities?.length || 0} · wellness: {coachAthlete.state?.intervals?.wellness?.length || 0} · pasti oggi: {coachAthlete.state?.nutrition?.[todayStr()]?.meals?.length || 0}</p></div> : <p className="empty-mini">Apri un atleta dal roster per vedere i dati consentiti.</p>}
        </article>
      </div>
    </section>
  );
}

function SyncRunsPanel({ toast, onRefresh }: { toast: (s: string) => void; onRefresh: () => Promise<void> }) {
  const [runs, setRuns] = useState<Any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  async function load() {
    setLoadError('');
    try {
      const d = await api('/api/connections/sync-runs?limit=12');
      setRuns(Array.isArray(d.runs) ? d.runs : []);
    } catch (e: any) { setRuns([]); setLoadError(e.message || 'Cronologia sync non disponibile: riprova.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  async function retry(runId: string) {
    setBusy(runId);
    try {
      const d = await api('/api/connections/sync-runs/retry', { method: 'POST', body: JSON.stringify({ runId }) });
      toast(d.status === 'ok' ? 'Retry completato senza errori' : 'Retry eseguito con errori: vedi la riga');
      if (d.status === 'ok') await onRefresh();
      await load();
    } catch (err: any) { toast(err.message || 'Retry non riuscito'); }
    finally { setBusy(''); }
  }
  const statusLabel: Any = { ok: 'Riuscito', partial: 'Parziale', error: 'Fallito' };
  return (
    <article className="card">
      <div className="card-head"><span className="kicker">Esecuzioni sync</span><span className="mini">{runs.length ? `${runs.length} recenti` : '—'}</span></div>
      {loading ? <SkeletonRows label="Caricamento della cronologia sync" rows={3} variant="row" action />
        : loadError ? <div className="week-archive-error" role="alert"><span>{loadError}</span><button className="btn small" type="button" onClick={() => { setLoading(true); void load(); }}>Riprova</button></div>
        : runs.length ? runs.map((r: Any) => {
          const when = r.startedAt ? new Date(r.startedAt) : null;
          const whenText = when && !Number.isNaN(when.getTime())
            ? new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(when)
            : '—';
          const rangeText = r.range?.wellness?.oldest ? `${r.range.wellness.oldest} → ${r.range.wellness.newest}` : '—';
          const failedResources = (r.resources || []).filter((x: Any) => !x.ok);
          const c = r.counts || {};
          return (
            <div className="link-row" key={r.id}>
              <div>
                <strong>{r.providerLabel || r.provider} · {whenText} · {r.trigger === 'scheduled' ? 'automatico' : 'manuale'}</strong>
                <span>{statusLabel[r.status] || r.status} · intervallo {rangeText}</span>
                <span>Nuovi: {c.wellness || 0} wellness · {c.activities || 0} attività · {c.events || 0} eventi</span>
                {!!failedResources.length && <span style={{ color: 'var(--danger)' }}>{failedResources.map((x: Any) => `${x.resource}: ${x.error}`).join(' · ')}</span>}
              </div>
              {r.status !== 'ok' && <button className="btn small" onClick={() => retry(r.id)} disabled={busy === r.id}>{busy === r.id ? 'Riprovo…' : 'Riprova'}</button>}
            </div>
          );
        }) : <p className="empty-mini">Nessun sync registrato: collega una sorgente e lancialo qui.</p>}
    </article>
  );
}

function McpSourcesCard({ toast, onRefresh, onHistory }: { toast: (s: string) => void; onRefresh: () => Promise<void>; onHistory?: () => void }) {
  const [sources, setSources] = useState<Any[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('');
  const [tools, setTools] = useState<Any[]>([]);
  const [tool, setTool] = useState('');
  const [toolFor, setToolFor] = useState('');
  const [toolOptions, setToolOptions] = useState<Any[]>([]);
  const [toolChoice, setToolChoice] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get('mcp');
    if (!outcome) return;
    if (outcome === 'connected') {
      toast(`Server MCP collegato${params.get('source') ? `: ${params.get('source')}` : ''}`);
      setReload((n) => n + 1);
      void onRefresh();
    } else if (outcome === 'error') {
      setError(`Login OAuth non riuscito: ${params.get('reason') || 'motivo non indicato'}`);
    }
    params.delete('mcp'); params.delete('source'); params.delete('reason');
    const query = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
  }, []);

  useEffect(() => {
    let alive = true;
    setLoadError('');
    api('/api/connections/mcp')
      .then((d) => { if (alive) setSources(Array.isArray(d.sources) ? d.sources : []); })
      .catch((err: any) => { if (alive) { setSources([]); setLoadError(err?.message || 'Sorgenti MCP non caricate: riprova.'); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [reload]);

  async function discover() {
    setBusy('discover'); setError(''); setTools([]); setTool('');
    try {
      const d = await api('/api/connections/mcp/tools', { method: 'POST', body: JSON.stringify({ url, token }) });
      const found = Array.isArray(d.tools) ? d.tools : [];
      setTools(found);
      setTool(found.some((t: Any) => t.name === d.defaultTool) ? d.defaultTool : (found[0]?.name || ''));
      if (!found.length) setError('Il server non espone strumenti.');
      else toast(`${found.length} strumenti trovati: scegli quello con i dati di sonno e recupero`);
    } catch (err: any) { const message = err.message || 'Server MCP non raggiungibile'; setError(message); toast(message); }
    finally { setBusy(''); }
  }

  async function loadSourceTools(provider: string, currentTool: string) {
    if (busy) return;
    setBusy(`tools:${provider}`); setError('');
    try {
      const d = await api('/api/connections/mcp/tools', { method: 'POST', body: JSON.stringify({ provider }) });
      const found = Array.isArray(d.tools) ? d.tools : [];
      setToolFor(provider);
      setToolOptions(found);
      if (found.some((t: Any) => t.name === currentTool)) setToolChoice(currentTool);
      else if (found.some((t: Any) => t.name === d.defaultTool)) setToolChoice(d.defaultTool);
      else setToolChoice(found[0]?.name || '');
      if (!found.length) { setError('Il server non espone strumenti.'); toast('Il server non espone strumenti'); }
    } catch (err: any) { const message = err.message || 'Server MCP non raggiungibile'; setError(message); toast(message); }
    finally { setBusy(''); }
  }

  async function saveTool(provider: string) {
    if (busy) return;
    if (!toolChoice) { setError('Scegli lo strumento da usare per il sync.'); toast('Scegli lo strumento da usare'); return; }
    setBusy(`tool:${provider}`); setError('');
    try {
      await api(`/api/connections/mcp/${encodeURIComponent(provider)}/tool`, { method: 'PATCH', body: JSON.stringify({ tool: toolChoice }) });
      toast(`Strumento del sync: ${toolChoice}`);
      setToolFor(''); setToolOptions([]);
      setReload((n) => n + 1);
      await onRefresh();
    } catch (err: any) { const message = err.message || 'Scelta dello strumento non riuscita'; setError(message); toast(message); }
    finally { setBusy(''); }
  }

  async function startOAuth() {
    if (busy) return;
    if (!name.trim() || !url.trim()) { setError('Servono un nome e l’URL del server MCP.'); toast('Servono nome e URL del server MCP'); return; }
    setBusy('oauth'); setError('');
    try {
      const d = await api('/api/connections/mcp/oauth/start', { method: 'POST', body: JSON.stringify({ name, url }) });
      if (!d.authorizeUrl) throw new Error('Il server MCP non ha restituito la pagina di accesso.');
      window.location.href = d.authorizeUrl;
    } catch (err: any) {
      const message = err.message || 'OAuth non disponibile per questo server';
      setError(message); toast(message);
      setBusy('');
    }
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!name.trim() || !url.trim()) { setError('Servono un nome e l’URL del server MCP.'); toast('Servono nome e URL del server MCP'); return; }
    setBusy('add'); setError('');
    try {
      const d = await api('/api/connections/mcp', { method: 'POST', body: JSON.stringify({ name, url, token, tool }) });
      if (d.status === 'error') { const message = d.error || 'Sorgente salvata, ma il primo sync non è riuscito.'; setError(message); toast(message); }
      else toast(`Sorgente MCP collegata: ${d.rows || 0} giorni di benessere`);
      setName(''); setUrl(''); setToken(''); setTools([]); setTool('');
      setReload((n) => n + 1);
      onHistory?.();
      await onRefresh();
    } catch (err: any) { const message = err.message || 'Collegamento non riuscito'; setError(message); toast(message); }
    finally { setBusy(''); }
  }

  async function syncSource(provider: string) {
    if (busy) return;
    setBusy(`sync:${provider}`); setError('');
    try {
      const d = await api('/api/connections/mcp/sync', { method: 'POST', body: JSON.stringify({ provider }) });
      if (d.status === 'error') { const message = d.error || 'Sync non riuscito.'; setError(message); toast(message); }
      else toast(`Sync MCP completato: ${d.rows || 0} giorni, ${d.counts?.wellness?.added ?? 0} nuovi`);
      setReload((n) => n + 1);
      onHistory?.();
      await onRefresh();
    } catch (err: any) { const message = err.message || 'Sync non riuscita'; setError(message); toast(message); }
    finally { setBusy(''); }
  }

  async function remove(provider: string) {
    if (busy) return;
    if (!window.confirm('Scollegare questa sorgente MCP? Il token salvato viene eliminato.')) return;
    setBusy(`remove:${provider}`);
    try {
      await api(`/api/connections/${encodeURIComponent(provider)}`, { method: 'DELETE' });
      toast('Sorgente MCP scollegata');
      setReload((n) => n + 1);
      await onRefresh();
    } catch (err: any) { const message = err.message || 'Sorgente non scollegata: riprova.'; setError(message); toast(message); }
    finally { setBusy(''); }
  }

  return (
    <article className="card mcp-sources">
      <div className="card-head"><span className="kicker">Server MCP</span><span className={`pill${sources.length ? ' good' : ''}`}>{sources.length ? `${sources.length} collegati` : 'Nessuno'}</span></div>
      <p className="hint">Server con sonno, HRV, FC o readiness: il sync usa gli strumenti di benessere e fonde i giorni per data. I valori Intervals.icu restano.</p>
      <p className="hint">Serve un server https. Con OAuth 2.1 scegli «Accedi con OAuth»; altrimenti usa token o API key.</p>
      {loadError ? <div className="week-archive-error" role="alert"><span>{loadError}</span><button className="btn small" type="button" onClick={() => { setLoading(true); setReload((n) => n + 1); }}>Riprova</button></div> : null}
      {loading ? <SkeletonRows label="Caricamento dei server MCP" rows={2} variant="row" action /> : sources.length ? sources.map((s: Any) => (
        <div key={s.provider}>
          <div className="link-row mcp-source-row">
            <div>
              <strong>{s.label}</strong>
              <span>{s.url || '—'}{s.tool ? ` · strumento ${s.tool}` : ' · nessuno strumento scelto'}{s.tools ? ` · ${s.tools} strumenti` : ''}{s.oauth ? ' · OAuth' : ''}</span>
              <span>{s.status === 'error' ? 'Errore nell’ultimo sync' : 'Collegato'} · {freshnessText(s)}</span>
              {!!toolDiagnostics(s.syncMeta) && <span>Strumenti benessere: {toolDiagnostics(s.syncMeta)}</span>}
              {s.lastError && <span style={{ color: 'var(--danger)' }}>{s.lastError}</span>}
            </div>
            <div className="row">
              <button className="btn small" onClick={() => loadSourceTools(s.provider, s.tool)} disabled={!!busy}>{busy === `tools:${s.provider}` ? 'Scopro…' : 'Scegli strumento'}</button>
              <button className="btn small" onClick={() => syncSource(s.provider)} disabled={!!busy}>{busy === `sync:${s.provider}` ? 'Sincronizzo…' : 'Sync ora'}</button>
              <button className="btn small" onClick={() => remove(s.provider)} disabled={!!busy}>{busy === `remove:${s.provider}` ? 'Scollego…' : 'Scollega'}</button>
            </div>
          </div>
          {toolFor === s.provider && (
            <div className="form" style={{ marginTop: 4, marginBottom: 10 }}>
              <label>Strumento per il sync
                <select aria-label={`Strumento per il sync di ${s.label}`} value={toolChoice} onChange={(e) => setToolChoice(e.target.value)}>
                  {toolOptions.map((t: Any) => <option key={t.name} value={t.name}>{t.name}{t.description ? ` — ${String(t.description).slice(0, 70)}` : ''}</option>)}
                </select>
              </label>
              <div className="row" style={{ marginTop: 8 }}>
                <button type="button" className="btn small primary" onClick={() => saveTool(s.provider)} disabled={!!busy || !toolChoice}>{busy === `tool:${s.provider}` ? 'Salvo…' : 'Usa questo strumento'}</button>
                <button type="button" className="btn small" onClick={() => { setToolFor(''); setToolOptions([]); }} disabled={!!busy}>Annulla</button>
              </div>
            </div>
          )}
        </div>
      )) : <p className="empty-mini">Nessun server MCP. Aggiungilo qui sotto con URL https e token.</p>}
      <form onSubmit={add} className="form">
        <div className="row">
          {[
            { label: 'Garmin', name: 'Garmin', url: 'https://missingmcp.com/garmin/mcp' },
            { label: 'WHOOP', name: 'WHOOP', url: 'https://missingmcp.com/whoop/mcp' },
            { label: 'Auto (Škoda)', name: 'Auto', url: 'https://missingmcp.com/car/mcp' }
          ].map((preset) => (
            <button key={preset.url} type="button" className="chip" onClick={() => { setName(preset.name); setUrl(preset.url); setTools([]); setTool(''); setError(''); }}>{preset.label}</button>
          ))}
        </div>
        <label>Nome<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Garmin" autoComplete="off" /></label>
        <label>URL del server MCP<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://missingmcp.com/garmin/mcp" autoComplete="off" inputMode="url" /></label>
        <label>Token o API key<input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Vuoto se il server usa il login OAuth" autoComplete="off" /></label>
        <div className="row">
          <button type="button" className="btn primary" onClick={startOAuth} disabled={!!busy || !name.trim() || !url.trim()}>{busy === 'oauth' ? 'Apro il login…' : 'Accedi con OAuth'}</button>
          <button type="button" className="btn" onClick={discover} disabled={!!busy || !url.trim()}>{busy === 'discover' ? 'Scopro…' : 'Scopri strumenti'}</button>
          <button type="submit" className="btn" disabled={!!busy || !name.trim() || !url.trim()}>{busy === 'add' ? 'Collego…' : 'Collega con token'}</button>
        </div>
        <p className="hint">OAuth per i server con accesso (Garmin, WHOOP, Auto); token per gli altri. Dopo il collegamento cambi strumento senza ricollegare.</p>
        {!!tools.length && (
          <label>Strumento per il sync
            <select value={tool} onChange={(e) => setTool(e.target.value)}>
              {tools.map((t: Any) => <option key={t.name} value={t.name}>{t.name}{t.description ? ` — ${String(t.description).slice(0, 70)}` : ''}</option>)}
            </select>
          </label>
        )}
        {error && <p className="hint" role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      </form>
    </article>
  );
}

function ConnectView({ me, state, setState, onRefresh, toast, onAccountDeleted }: { me: Any; state: Any; setState: (s: Any) => void; onRefresh: () => Promise<void>; toast: (s: string) => void; onAccountDeleted: () => void }) {
  const [athleteId, setAthleteId] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [garminKey, setGarminKey] = useState('');
  const [ouraToken, setOuraToken] = useState('');
  const [busy, setBusy] = useState('');
  const [alertBusy, setAlertBusy] = useState(false);
  const [testEmailBusy, setTestEmailBusy] = useState(false);
  const [testEmailOutcome, setTestEmailOutcome] = useState('');
  const [testEmailError, setTestEmailError] = useState('');
  const [pushStatus, setPushStatus] = useState<Any>(null);
  const [pushLoaded, setPushLoaded] = useState(false);
  const [pushLoadError, setPushLoadError] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushError, setPushError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [importPhase, setImportPhase] = useState('');
  const [importError, setImportError] = useState('');
  const [backupCandidate, setBackupCandidate] = useState<{ fileName: string; state: Any; summary: Any; notes: Any | null } | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [syncReload, setSyncReload] = useState(0);
  const [showMcpToken, setShowMcpToken] = useState(false);
  const [mcpTokenOverride, setMcpTokenOverride] = useState('');
  const [rotatingMcpToken, setRotatingMcpToken] = useState(false);
  const mcpToken = mcpTokenOverride || me.mcp?.token || '';
  const conns = me.connections || [];
  const intervals = conns.find((c: Any) => c.provider === 'intervals');
  const garmin = conns.find((c: Any) => c.provider === 'garmin');
  const oura = conns.find((c: Any) => c.provider === 'oura');
  const alertPreferences = {
    weeklyRecap: state.preferences?.trainingAlerts?.weeklyRecap === true,
    monthlyRecap: state.preferences?.trainingAlerts?.monthlyRecap === true,
    hardWorkoutReminder: state.preferences?.trainingAlerts?.hardWorkoutReminder === true,
    lowReadiness: state.preferences?.trainingAlerts?.lowReadiness === true,
    diaryReminder: state.preferences?.trainingAlerts?.diaryReminder === true,
    push: state.preferences?.trainingAlerts?.push === true
  };
  const emailAlertsOn = alertPreferences.weeklyRecap || alertPreferences.monthlyRecap || alertPreferences.hardWorkoutReminder || alertPreferences.lowReadiness || alertPreferences.diaryReminder;
  const alertsOn = emailAlertsOn || alertPreferences.push;
  const pushSupport = pushEnvironment();
  const pushConfigured = pushStatus?.configured === true && typeof pushStatus?.publicKey === 'string';
  const pushAvailable = pushConfigured && pushSupport.supported;
  const pushDisabledReason = !pushLoaded
    ? 'Controllo le notifiche push…'
    : pushLoadError
      ? 'Stato delle notifiche push non disponibile: riprova più tardi.'
      : !pushConfigured
        ? 'Notifiche push non configurate sul server (mancano le chiavi VAPID): le email funzionano come prima.'
        : !pushSupport.supported
          ? 'Questo browser non supporta le notifiche push: usa l’app installata su iPhone o un browser aggiornato.'
          : '';
  useEffect(() => {
    let alive = true;
    api('/api/push/status')
      .then((d) => { if (alive) { setPushStatus(d); setPushLoadError(false); } })
      .catch(() => { if (alive) { setPushStatus({ configured: false, publicKey: null, subscriptions: 0, lastPush: null }); setPushLoadError(true); } })
      .finally(() => { if (alive) setPushLoaded(true); });
    if (pushSupport.supported) {
      Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000))
      ]).then(async (reg) => {
        if (!reg || !alive) return;
        const sub = await reg.pushManager.getSubscription().catch(() => null);
        if (alive) setPushSubscribed(!!sub);
      }).catch(() => {});
    }
    return () => { alive = false; };
  }, []);
  const recapAttempt = state.trainingAlerts?.weeklyRecap;
  const monthlyRecapAttempt = state.trainingAlerts?.monthlyRecap;
  const diaryReminderAttempt = state.trainingAlerts?.diaryReminder;
  const recapWhenText = (attempt: Any) => {
    const date = attempt?.attemptedAt ? new Date(attempt.attemptedAt) : null;
    return date && !Number.isNaN(date.getTime())
      ? new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date)
      : '';
  };
  const recapWhen = recapWhenText(recapAttempt);
  const monthlyRecapWhen = recapWhenText(monthlyRecapAttempt);
  const diaryReminderWhen = recapWhenText(diaryReminderAttempt);
  const recapStatus: Any = { sent: 'Inviato', simulated: 'Simulato nel preview', failed: 'Fallito', sending: 'In corso' };
  async function updateAlertPreference(key: 'weeklyRecap' | 'monthlyRecap' | 'hardWorkoutReminder' | 'lowReadiness' | 'diaryReminder' | 'push', enabled: boolean, silent = false): Promise<boolean> {
    const preferences = { ...alertPreferences, [key]: enabled };
    setAlertBusy(true);
    try {
      const result = await api('/api/training-alerts/preferences', { method: 'PUT', body: JSON.stringify({ preferences }) });
      setState(result.state || { ...state, preferences: { ...(state.preferences || {}), trainingAlerts: preferences } });
      if (!silent) toast(enabled ? 'Consenso agli avvisi attivato' : 'Consenso agli avvisi revocato');
      return true;
    } catch (err: any) { if (!silent) toast(err.message || 'Salvataggio preferenze non riuscito'); return false; }
    finally { setAlertBusy(false); }
  }
  async function sendTestEmail() {
    if (testEmailBusy || alertBusy) return;
    setTestEmailBusy(true); setTestEmailOutcome(''); setTestEmailError('');
    try {
      const result = await api('/api/training-alerts/test-email', { method: 'POST' });
      const message = result?.message || (result?.simulated
        ? 'Email di prova simulata: nel preview l’invio non parte davvero.'
        : 'Email di prova inviata all’indirizzo dell’account.');
      setTestEmailOutcome(message); toast(message);
    } catch (err: any) {
      const message = err?.message || 'Invio dell’email di prova non riuscito: riprova.';
      setTestEmailError(message); toast(message);
    } finally { setTestEmailBusy(false); }
  }
  async function togglePush(enabled: boolean) {
    if (pushBusy || alertBusy || !pushAvailable || typeof pushStatus?.publicKey !== 'string') return;
    setPushBusy(true); setPushError('');
    try {
      if (!pushSupport.supported) throw new Error('Questo browser non supporta le notifiche push.');
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000))
      ]);
      if (!reg) throw new Error('Service worker non pronto: riapri l’app installata e riprova.');
      if (enabled) {
        const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
        if (permission !== 'granted') throw new Error('Permesso notifiche negato: riabilitalo dalle impostazioni del browser e riprova.');
        let subscription = await reg.pushManager.getSubscription();
        if (!subscription) subscription = await reg.pushManager.subscribe(subscribeOptions(pushStatus.publicKey));
        await api('/api/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: subscriptionPayload(subscription) }) });
        const saved = await updateAlertPreference('push', true, true);
        if (!saved) {
          await api('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: subscription.endpoint }) }).catch(() => {});
          await subscription.unsubscribe().catch(() => {});
          throw new Error('Notifiche push non attivate: il consenso non è stato salvato.');
        }
        setPushSubscribed(true);
        const status = await api('/api/push/status').catch(() => null);
        if (status) setPushStatus(status);
        toast('Notifiche push attive su questo dispositivo');
      } else {
        const subscription = await reg.pushManager.getSubscription();
        let remaining = pushStatus.subscriptions || 0;
        if (subscription) {
          const result = await api('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: subscription.endpoint }) });
          remaining = Number.isInteger(result.subscriptions) ? result.subscriptions : 0;
          await subscription.unsubscribe().catch(() => {});
        }
        setPushSubscribed(false);
        setPushStatus((prev: Any) => ({ ...(prev || {}), subscriptions: remaining }));
        const saved = await updateAlertPreference('push', remaining > 0, true);
        if (!saved) throw new Error('Notifiche push disattivate su questo dispositivo, ma il consenso non è stato aggiornato: riprova.');
        toast('Notifiche push disattivate');
      }
    } catch (err: any) {
      const message = err.message || 'Notifiche push non disponibili: riprova.';
      setPushError(message); toast(message);
    } finally { setPushBusy(false); }
  }
  async function connect(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy('connect');
    try {
      const d = await api('/api/connections/intervals', { method: 'POST', body: JSON.stringify({ athleteId, apiKey }) });
      setState(d.state || state); setAthleteId(''); setApiKey('');
      toast('Intervals.icu collegato e sincronizzato'); await onRefresh();
    } catch (err: any) { toast(err.message || 'Connessione non riuscita'); }
    finally { setBusy(''); }
  }
  async function sync(full = false) {
    if (busy) return;
    setBusy(full ? 'full' : 'sync');
    try {
      const d = await api('/api/connections/intervals/sync', { method: 'POST', body: JSON.stringify({ full }) });
      setState(d.state || state);
      const added = d.counts ? Object.values(d.counts).reduce((s: number, x: any) => s + (Number(x?.added) || 0), 0) : 0;
      toast(d.demo ? 'Dati demo già aggiornati' : d.status === 'ok' ? `Sync completato${added ? `: ${added} novità` : ' (nessuna novità)'}` : 'Sync parziale: vedi gli errori nella cronologia');
      await onRefresh();
    } catch (err: any) { toast(err.message || 'Sync non riuscita'); }
    finally { setBusy(''); setSyncReload((n) => n + 1); }
  }
  async function disconnect() {
    if (busy) return;
    if (!window.confirm('Scollegare Intervals.icu? I dati già sincronizzati restano nel tuo account.')) return;
    setBusy('disconnect');
    try { await api('/api/connections/intervals', { method: 'DELETE' }); toast('Intervals.icu scollegato'); await onRefresh(); }
    catch (err: any) { toast(err.message || 'Scollegamento non riuscito: riprova.'); }
    finally { setBusy(''); }
  }
  async function connectGarmin(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const apiKeyValue = garminKey.trim();
    if (!apiKeyValue) { toast('Incolla la chiave personale Garmin Connect'); return; }
    setBusy('garmin-connect');
    try {
      const d = await api('/api/connections/garmin', { method: 'POST', body: JSON.stringify({ apiKey: apiKeyValue }) });
      setState(d.state || state); setGarminKey('');
      const errors = Array.isArray(d.errors) ? d.errors.length : 0;
      toast(d.status === 'ok' ? 'Garmin Connect collegato e sincronizzato' : `Garmin collegato, sync parziale${errors ? `: ${errors} errori` : ''}`);
      await onRefresh(); setSyncReload((n) => n + 1);
    } catch (err: any) { toast(err.message || 'Connessione Garmin non riuscita'); }
    finally { setBusy(''); }
  }
  async function syncGarminNow(full = false) {
    if (busy) return;
    setBusy(full ? 'garmin-full' : 'garmin-sync');
    try {
      const d = await api('/api/connections/garmin/sync', { method: 'POST', body: JSON.stringify({ full }) });
      setState(d.state || state);
      const added = d.counts ? [d.counts.wellness, d.counts.activities].reduce((sum: number, x: any) => sum + (Number(x?.added) || 0), 0) : 0;
      toast(d.status === 'ok' ? `Sync Garmin completato${added ? `: ${added} novità` : ' (nessuna novità)'}` : 'Sync Garmin parziale: vedi gli errori nella cronologia');
      await onRefresh(); setSyncReload((n) => n + 1);
    } catch (err: any) { toast(err.message || 'Sync Garmin non riuscita'); }
    finally { setBusy(''); }
  }
  async function disconnectGarmin() {
    if (busy) return;
    if (!window.confirm('Scollegare Garmin Connect? I dati già sincronizzati restano nel tuo account.')) return;
    setBusy('garmin-disconnect');
    try { await api('/api/connections/garmin', { method: 'DELETE' }); toast('Garmin Connect scollegato'); await onRefresh(); }
    catch (err: any) { toast(err.message || 'Scollegamento non riuscito: riprova.'); }
    finally { setBusy(''); }
  }
  async function connectOura(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const tokenValue = ouraToken.trim();
    if (!tokenValue) { toast('Incolla il token personale Oura'); return; }
    setBusy('oura-connect');
    try {
      const d = await api('/api/connections/oura', { method: 'POST', body: JSON.stringify({ token: tokenValue }) });
      setState(d.state || state); setOuraToken('');
      const errors = Array.isArray(d.errors) ? d.errors.length : 0;
      toast(d.status === 'ok' ? 'Oura collegato e sincronizzato' : `Oura collegato, sync parziale${errors ? `: ${errors} errori` : ''}`);
      await onRefresh(); setSyncReload((n) => n + 1);
    } catch (err: any) { toast(err.message || 'Connessione Oura non riuscita'); }
    finally { setBusy(''); }
  }
  async function syncOuraNow(full = false) {
    if (busy) return;
    setBusy(full ? 'oura-full' : 'oura-sync');
    try {
      const d = await api('/api/connections/oura/sync', { method: 'POST', body: JSON.stringify({ full }) });
      setState(d.state || state);
      const added = d.counts?.wellness ? Number(d.counts.wellness.added) || 0 : 0;
      toast(d.status === 'ok' ? `Sync Oura completato${added ? `: ${added} novità` : ' (nessuna novità)'}` : 'Sync Oura parziale: vedi gli errori nella cronologia');
      await onRefresh(); setSyncReload((n) => n + 1);
    } catch (err: any) { toast(err.message || 'Sync Oura non riuscita'); }
    finally { setBusy(''); }
  }
  async function disconnectOura() {
    if (busy) return;
    if (!window.confirm('Scollegare Oura? I dati già sincronizzati restano nel tuo account.')) return;
    setBusy('oura-disconnect');
    try { await api('/api/connections/oura', { method: 'DELETE' }); toast('Oura scollegato'); await onRefresh(); }
    catch (err: any) { toast(err.message || 'Scollegamento non riuscito: riprova.'); }
    finally { setBusy(''); }
  }
  async function copyText(t: string, label: string) { try { await navigator.clipboard.writeText(t); toast(label); } catch { toast('Copia non riuscita'); } }
  async function rotateMcpToken() {
    if (!window.confirm('Ruotare il token MCP? Il token attuale smetterà subito di funzionare e dovrai incollare quello nuovo nel tuo client MCP.')) return;
    setRotatingMcpToken(true);
    try {
      const d = await api('/api/mcp-token/rotate', { method: 'POST' });
      setMcpTokenOverride(d.mcp?.token || '');
      setShowMcpToken(true);
      toast('Token MCP ruotato: copia quello nuovo');
      await onRefresh();
    } catch (err: any) { toast(err.message || 'Rotazione non riuscita'); }
    finally { setRotatingMcpToken(false); }
  }
  async function exportData() {
    setExporting(true);
    try {
      const d = await api('/api/export');
      const blob = new Blob([JSON.stringify(d.export, null, 2)], { type: 'application/json;charset=utf-8' });
      const href = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = href; link.download = `health-athlete-dati-${todayStr()}.json`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
      toast('Export dati scaricato');
    } catch (err: any) { toast(err.message || 'Export non riuscito'); }
    finally { setExporting(false); }
  }
  async function importBackup(input: HTMLInputElement) {
    if (importPhase) return;
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    setBackupCandidate(null); setImportError(''); setImportPhase('reading');
    try {
      const text = await file.text();
      const parsed = parseBackupJson(text);
      if (!parsed.ok) { setImportError(parsed.error); toast(parsed.error); return; }
      const checked = validateBackupState(parsed.state, state);
      if (!checked.ok) { setImportError(checked.error); toast(checked.error); return; }
      const notes = validateBackupNotes(parsed.backup);
      if (!notes.ok) { setImportError(notes.error); toast(notes.error); return; }
      const summary = backupSummary(parsed.state, parsed.backup);
      setBackupCandidate({
        fileName: file.name || 'backup.json',
        state: checked.state,
        notes: notes.notes,
        summary: {
          ...summary,
          notes: notes.counts.analysisNotes + notes.counts.weekNotes,
          tags: notes.counts.weekTags
        }
      });
    } catch (err: any) {
      const message = err?.message || 'File non leggibile: riprova.';
      setImportError(message); toast(message);
    } finally { setImportPhase(''); }
  }
  async function confirmImport() {
    if (!backupCandidate || importPhase) return;
    setImportPhase('saving'); setImportError('');
    try {
      const payload: Any = { state: backupCandidate.state, stateVersion: getStateVersion() };
      if (backupCandidate.notes) payload.backupNotes = backupCandidate.notes;
      const d = await api('/api/state', { method: 'PUT', body: JSON.stringify(payload) });
      setBackupCandidate(null);
      if (d?.state) setState(d.state);
      await onRefresh();
      toast('Backup ripristinato');
    } catch (err: any) {
      const message = err.status === 409
        ? (err.message || 'I dati sono cambiati in un’altra sessione: ricarica la pagina e riprova.')
        : (err.message || 'Importazione non riuscita: nessun dato è stato cambiato.');
      setImportError(message); toast(message);
    } finally { setImportPhase(''); }
  }
  async function deleteAccount() {
    if (deleteConfirmation !== 'ELIMINA IL MIO ACCOUNT') return;
    if (!window.confirm('Cancellare definitivamente account e dati? L’operazione è irreversibile e non esiste un cestino da cui recuperarli.')) return;
    setDeletingAccount(true); setDeleteError('');
    try {
      const d = await api('/api/account', { method: 'DELETE', body: JSON.stringify({ confirmation: deleteConfirmation }) });
      toast(d.message || 'Account e dati cancellati');
      onAccountDeleted();
    } catch (err: any) { setDeleteError(err.message || 'Cancellazione non riuscita: nessun dato è stato cancellato.'); }
    finally { setDeletingAccount(false); }
  }
  return (
    <section>
      <div className="view-head"><p className="kicker">COLLEGAMENTI E DATI</p><h1>Integrazioni.</h1><p>Collega i tuoi servizi. Token cifrati sul server, mai nel browser.</p></div>
      <div className="grid two">
        <article className="card" data-search-key={searchKey('action', 'sync')}>
          <div className="card-head"><span className="kicker">Intervals.icu</span><span className={`pill${intervals ? ' good' : ''}`}>{intervals ? 'Collegato' : 'Da collegare'}</span></div>
          {intervals?.demo ? <p className="hint">Connessione demo: dati di esempio. Con la tua API key arrivano wellness, attività e calendario.</p> : <form onSubmit={connect} className="form"><label>Athlete ID<input value={athleteId} onChange={(e) => setAthleteId(e.target.value)} placeholder="i123456" autoComplete="off" /></label><label>API key<input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="La tua API key personale" autoComplete="off" /></label><div className="row"><button className="btn primary" type="submit" disabled={!!busy}>{busy === 'connect' ? 'Sincronizzo…' : 'Collega e sincronizza'}</button>{intervals && <button type="button" className="btn" onClick={() => sync(false)} disabled={!!busy}>{busy === 'sync' ? 'Sincronizzo…' : 'Sync ora'}</button>}{intervals && <button type="button" className="btn small" onClick={() => sync(true)} disabled={!!busy}>{busy === 'full' ? 'Sincronizzo…' : 'Sync completo'}</button>}</div></form>}
          {intervals && <div className="row" style={{ marginTop: 12 }}><span className="mini">Dati {freshnessText({ ...intervals, syncMeta: state.syncMeta?.intervals })}</span><button className="btn small" onClick={disconnect} disabled={!!busy}>{busy === 'disconnect' ? 'Scollego…' : 'Scollega'}</button></div>}
        </article>
        <article className="card" data-search-key={searchKey('action', 'garmin')}>
          <div className="card-head"><span className="kicker">Garmin Connect</span><span className={`pill${garmin ? ' good' : ''}`}>{garmin ? 'Collegato' : 'Da collegare'}</span></div>
          <form onSubmit={connectGarmin} className="form">
            <label>Chiave personale Garmin Connect<input type="password" value={garminKey} onChange={(e) => setGarminKey(e.target.value)} placeholder="Chiave personale Garmin" autoComplete="off" spellCheck={false} /></label>
            <p className="hint">Crea la chiave in <a href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noopener noreferrer">Garmin Connect → API personale</a> (gratuita, sola lettura, scade dopo 30–365 giorni). Resta cifrata sul server e importa attività, sonno, HRV, FC a riposo, Body Battery, stress, respirazione e SpO2.</p>
            <div className="row">
              <button className="btn primary" type="submit" disabled={!!busy}>{busy === 'garmin-connect' ? 'Sincronizzo…' : 'Collega'}</button>
              {garmin && <button type="button" className="btn" onClick={() => syncGarminNow(false)} disabled={!!busy}>{busy === 'garmin-sync' ? 'Sincronizzo…' : 'Sync ora'}</button>}
              {garmin && <button type="button" className="btn small" onClick={() => syncGarminNow(true)} disabled={!!busy}>{busy === 'garmin-full' ? 'Sincronizzo…' : 'Sync completo'}</button>}
            </div>
          </form>
          {garmin && <div className="row" style={{ marginTop: 12 }}><span className="mini">Ultimo sync: {freshnessText({ ...garmin, syncMeta: state.syncMeta?.garmin })}</span><button className="btn small" type="button" onClick={disconnectGarmin} disabled={!!busy}>{busy === 'garmin-disconnect' ? 'Scollego…' : 'Scollega'}</button></div>}
          {(garmin?.lastError || state.syncMeta?.garmin?.lastError) && <p className="hint" role="alert" style={{ color: 'var(--danger)' }}>{garmin?.lastError || state.syncMeta?.garmin?.lastError}</p>}
          {garmin && <p className="hint">Il primo collegamento scarica l’ultimo anno; poi il sync è incrementale e idempotente. Scollegando, i dati già importati restano nel tuo account.</p>}
        </article>
        <article className="card" data-search-key={searchKey('action', 'oura')}>
          <div className="card-head"><span className="kicker">Oura</span><span className={`pill${oura ? ' good' : ''}`}>{oura ? 'Collegato' : 'Da collegare'}</span></div>
          <form onSubmit={connectOura} className="form">
            <label>Token personale Oura<input type="password" value={ouraToken} onChange={(e) => setOuraToken(e.target.value)} placeholder="Token personale Oura" autoComplete="off" spellCheck={false} /></label>
            <p className="hint">Crea il token in <a href="https://cloud.ouraring.com/personal-access-tokens" target="_blank" rel="noopener noreferrer">Oura → Token di accesso personali</a> (sola lettura). Resta cifrato sul server e importa sonno, readiness, HRV, FC a riposo, resilienza, SpO2, passi e stress.</p>
            <div className="row">
              <button className="btn primary" type="submit" disabled={!!busy}>{busy === 'oura-connect' ? 'Sincronizzo…' : 'Collega'}</button>
              {oura && <button type="button" className="btn" onClick={() => syncOuraNow(false)} disabled={!!busy}>{busy === 'oura-sync' ? 'Sincronizzo…' : 'Sync ora'}</button>}
              {oura && <button type="button" className="btn small" onClick={() => syncOuraNow(true)} disabled={!!busy}>{busy === 'oura-full' ? 'Sincronizzo…' : 'Sync completo'}</button>}
            </div>
          </form>
          {oura && <div className="row" style={{ marginTop: 12 }}><span className="mini">Ultimo sync: {freshnessText({ ...oura, syncMeta: state.syncMeta?.oura })}</span><button className="btn small" type="button" onClick={disconnectOura} disabled={!!busy}>{busy === 'oura-disconnect' ? 'Scollego…' : 'Scollega'}</button></div>}
          {(oura?.lastError || state.syncMeta?.oura?.lastError) && <p className="hint" role="alert" style={{ color: 'var(--danger)' }}>{oura?.lastError || state.syncMeta?.oura?.lastError}</p>}
          {oura && <p className="hint">Il primo collegamento scarica l’ultimo anno; poi il sync è incrementale e idempotente. Scollegando, i dati già importati restano nel tuo account.</p>}
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">Fonti gratuite</span><span className="pill good">Senza chiave</span></div>
          <div className="activity"><span className="sport">OF</span><div><strong>Open Food Facts</strong><p>Ricerca cibo, barcode e macro. Chiamato dal server, senza chiave.</p></div></div>
          <div className="activity"><span className="sport">OM</span><div><strong>Open-Meteo</strong><p>Meteo, pioggia e vento per uscite e gare. Senza chiave.</p></div></div>
          <div className="activity"><span className="sport">CL</span><div><strong>Coach locale</strong><p>Risposte e piano senza chiave: resta sempre disponibile.</p></div></div>
          <p className="hint">I server MCP si collegano qui sotto; stesso sync e cronologia di Intervals.icu.</p>
        </article>
        <article className="card">
          <div className="card-head"><span className="kicker">MCP per il coach</span><span className={`pill${me.mcp?.token ? ' good' : ''}`}>{me.mcp?.token ? 'Pronto' : '—'}</span></div>
          {me.mcp?.url ? <div>
            <div className="link-row"><div><strong>URL</strong><span>{me.mcp.url}</span></div><button className="btn small" onClick={() => copyText(me.mcp.url, 'URL MCP copiato')}>Copia</button></div>
            <div className="link-row"><div><strong>Token</strong><span>{showMcpToken ? mcpToken : '••••••••••••••••'}</span></div><div className="row"><button className="btn small" type="button" onClick={() => setShowMcpToken(!showMcpToken)} aria-label={showMcpToken ? 'Nascondi token MCP' : 'Mostra token MCP'}>{showMcpToken ? 'Nascondi' : 'Mostra'}</button><button className="btn small" type="button" onClick={() => copyText(mcpToken, 'Token MCP copiato')}>Copia</button><button className="btn small" type="button" onClick={rotateMcpToken} disabled={rotatingMcpToken}>{rotatingMcpToken ? 'Ruoto…' : 'Ruota token'}</button></div></div>
            <p className="hint">Nel tuo client MCP incolla URL e token (X-API-Key o Bearer). Accesso in sola lettura. Ruotalo se finisce in mani sbagliate.</p>
          </div> : <p className="empty-mini">Accedi per ottenere URL e token MCP.</p>}
        </article>
      </div>
      <McpSourcesCard toast={toast} onRefresh={onRefresh} onHistory={() => setSyncReload((n) => n + 1)} />
      <article className="card training-alerts">
        <div className="card-head"><span className="kicker">Avvisi email allenamento</span><span className={`pill${alertsOn ? ' good' : ''}`}>{alertsOn ? 'Opt-in attivo' : 'Disattivati'}</span></div>
        <p className="hint">Scegli gli avvisi email e, se vuoi, anche push sul telefono. Consenso revocabile; nel preview l’invio email è simulato.{me.demo ? ' La demo non invia email reali.' : ''}</p>
        <fieldset className="alert-options" disabled={alertBusy}>
          <legend>Le mie notifiche</legend>
          <label><input type="checkbox" checked={alertPreferences.weeklyRecap} onChange={(e) => updateAlertPreference('weeklyRecap', e.target.checked)} /><span><strong>Recap settimanale</strong><small>Attività e carico degli ultimi 7 giorni.</small></span></label>
          <label><input type="checkbox" checked={alertPreferences.monthlyRecap} onChange={(e) => updateAlertPreference('monthlyRecap', e.target.checked)} /><span><strong>Recap mensile</strong><small>Riepilogo del mese precedente: carico, sessioni, aderenza, sonno/HRV e note.</small></span></label>
          <label><input type="checkbox" checked={alertPreferences.hardWorkoutReminder} onChange={(e) => updateAlertPreference('hardWorkoutReminder', e.target.checked)} /><span><strong>Sedute dure imminenti</strong><small>Promemoria il giorno prima per sedute con carico ≥ 60.</small></span></label>
          <label><input type="checkbox" checked={alertPreferences.lowReadiness} onChange={(e) => updateAlertPreference('lowReadiness', e.target.checked)} /><span><strong>Readiness insolitamente bassa</strong><small>Avviso sotto 55 con dati recenti; indica se è stima.</small></span></label>
          <label><input type="checkbox" checked={alertPreferences.diaryReminder} onChange={(e) => updateAlertPreference('diaryReminder', e.target.checked)} /><span><strong>Promemoria diario</strong><small>La sera, se oggi il diario è ancora vuoto: email e, se attive, anche push.</small></span></label>
        </fieldset>
        {alertBusy ? <p className="mini" role="status">Salvo la preferenza…</p> : null}
        <div className="push-block">
          <label className="alert-toggle">
            <input type="checkbox" checked={pushSubscribed} onChange={(e) => { void togglePush(e.target.checked); }} disabled={!pushAvailable || pushBusy || alertBusy} aria-describedby="push-hint" />
            <span><strong>Notifiche push sul telefono</strong><small>Stessi avvisi qui sopra, anche ad app chiusa. Il permesso lo chiediamo solo ora.</small></span>
          </label>
          {pushBusy ? <p className="mini" role="status">Aggiorno le notifiche push…</p> : null}
          {pushDisabledReason
            ? <p className="hint" id="push-hint" role="status">{pushDisabledReason}</p>
            : <p className="hint" id="push-hint">Vale solo per questo dispositivo: ogni telefono o browser si attiva a parte.{pushStatus?.subscriptions ? ` Dispositivi iscritti: ${pushStatus.subscriptions}.` : ''}</p>}
          {pushError ? <p className="hint push-error" role="alert">{pushError}</p> : null}
          <div className="alert-status" role="status"><strong>Ultimo invio push</strong><span>{pushLastText(pushStatus?.lastPush)}</span></div>
        </div>
        <div className="alert-status" role="status"><strong>Ultimo recap settimanale</strong><span>{recapAttempt ? `${recapStatus[recapAttempt.status] || 'Stato non disponibile'}${recapWhen ? ` · ${recapWhen}` : ''}` : 'Nessun recap inviato finora.'}</span></div>
        <div className="alert-status" role="status"><strong>Ultimo recap mensile</strong><span>{monthlyRecapAttempt ? `${recapStatus[monthlyRecapAttempt.status] || 'Stato non disponibile'}${monthlyRecapWhen ? ` · ${monthlyRecapWhen}` : ''}` : 'Nessun recap mensile inviato finora.'}</span></div>
        <div className="alert-status" role="status"><strong>Ultimo promemoria diario</strong><span>{diaryReminderAttempt ? `${recapStatus[diaryReminderAttempt.status] || 'Stato non disponibile'}${diaryReminderWhen ? ` · ${diaryReminderWhen}` : ''}` : 'Nessun promemoria inviato finora.'}</span></div>
        <div className="push-block alert-test" data-search-key={searchKey('action', 'test-email')}>
          <div className="row">
            <button className="btn small" type="button" onClick={() => { void sendTestEmail(); }} disabled={testEmailBusy || alertBusy} aria-busy={testEmailBusy}>{testEmailBusy ? 'Invio…' : 'Invia email di prova'}</button>
            <span className="mini">All’indirizzo dell’account; non cambia consensi né stato dei recap.</span>
          </div>
          {testEmailBusy ? <p className="mini" role="status">Invio dell’email di prova…</p> : null}
          {testEmailOutcome ? <p className="hint" role="status">{testEmailOutcome}</p> : null}
          {testEmailError ? <p className="hint push-error" role="alert">{testEmailError}</p> : null}
        </div>
      </article>
      <article className="card">
        <div className="card-head"><span className="kicker">Stato connessioni</span><span className="mini">{conns.length}</span></div>
        {conns.length ? conns.map((c: Any) => <div className="link-row" key={c.id || c.provider}><div><strong>{c.provider === 'intervals' ? 'Intervals.icu' : c.provider === 'garmin' ? 'Garmin Connect' : c.provider === 'oura' ? 'Oura' : (c.athleteRef || c.provider)}</strong><span>{c.status === 'connected' ? 'Collegato' : c.status === 'error' ? 'Errore' : c.status} · {c.category === 'recovery' ? 'Recupero' : c.category === 'training' ? 'Allenamento' : c.category}{` · ${freshnessText({ ...c, syncMeta: state.syncMeta?.[c.provider] })}`}</span>{!!toolDiagnostics(state.syncMeta?.[c.provider]) && <span>Strumenti: {toolDiagnostics(state.syncMeta?.[c.provider])}</span>}{c.lastError && <span style={{ color: 'var(--danger)' }}>{c.lastError}</span>}</div></div>) : <p className="empty-mini">Nessuna connessione. Collega Intervals.icu o un server MCP per iniziare.</p>}
        {me.encryption?.ephemeral && <p className="hint" style={{ color: 'var(--danger)' }}>Chiave di cifratura temporanea in sviluppo: i nuovi token si perdono al riavvio.</p>}
      </article>
      <SyncRunsPanel key={syncReload} toast={toast} onRefresh={onRefresh} />
      <article className="card">
        <div className="card-head"><span className="kicker">I tuoi dati</span><span className="pill">export</span></div>
        <p className="hint">Scarica profilo, piano, attività, diario, note ed etichette in JSON. Token esclusi.</p>
        <div className="row">
          <button className="btn" type="button" onClick={exportData} disabled={exporting}>{exporting ? 'Preparo il file…' : 'Esporta i dati'}</button>
          <button className="btn" type="button" onClick={() => backupInputRef.current?.click()} disabled={!!importPhase || exporting}>{importPhase === 'reading' ? 'Leggo il file…' : 'Importa backup'}</button>
          <span className="mini">JSON · {todayStr()}</span>
        </div>
        <input ref={backupInputRef} type="file" accept="application/json,.json" style={{ display: 'none' }} tabIndex={-1} aria-hidden="true" onChange={(e) => { const input = e.currentTarget; void importBackup(input); }} />
        {importError && <p className="hint" role="alert" style={{ color: 'var(--danger)' }}>{importError}</p>}
        {backupCandidate && (
          <div className="backup-preview">
            <p className="mini"><strong>{backupCandidate.fileName}</strong></p>
            <ul className="backup-summary" aria-label="Riepilogo backup da importare">
              <li><span>Profilo</span><strong>{backupCandidate.summary.profile}</strong></li>
              <li><span>Attività</span><strong>{backupCandidate.summary.activities}</strong></li>
              <li><span>Piano</span><strong>{backupCandidate.summary.plan} sedute · {backupCandidate.summary.events} eventi</strong></li>
              <li><span>Note</span><strong>{backupCandidate.summary.notes}</strong></li>
              <li><span>Etichette settimana</span><strong>{backupCandidate.summary.tags}</strong></li>
            </ul>
            <p className="hint">Confermando sostituisci profilo, piano, diario, misure e analisi con il backup. Se presenti, vengono ripristinate anche note di analisi, note settimanali ed etichette settimana; attività, calendario e dati sincronizzati restano quelli attuali.</p>
            <div className="row">
              <button className="btn primary" type="button" onClick={() => { void confirmImport(); }} disabled={!!importPhase}>{importPhase === 'saving' ? 'Ripristino…' : 'Conferma ripristino'}</button>
              <button className="btn" type="button" onClick={() => setBackupCandidate(null)} disabled={!!importPhase}>Annulla</button>
            </div>
          </div>
        )}
        <div className="danger-zone">
          <div className="card-head"><span className="kicker">Cancella account</span><span className="pill">irreversibile</span></div>
          <p className="hint">Cancella profilo, dati, connessioni, token, link coach e squadre. Irreversibile: esporta prima. L’identità Google/Nhost resta.</p>
          <form className="form" onSubmit={(e) => { e.preventDefault(); void deleteAccount(); }}>
            <label>Per confermare scrivi esattamente ELIMINA IL MIO ACCOUNT
              <input value={deleteConfirmation} onChange={(e) => setDeleteConfirmation(e.target.value)} placeholder="ELIMINA IL MIO ACCOUNT" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
            </label>
            <div className="row"><button className="btn danger" type="submit" disabled={deletingAccount || deleteConfirmation !== 'ELIMINA IL MIO ACCOUNT'}>{deletingAccount ? 'Cancello…' : 'Cancella definitivamente account e dati'}</button></div>
            {deleteError && <p className="hint" role="alert" style={{ color: 'var(--danger)' }}>{deleteError}</p>}
          </form>
        </div>
      </article>
    </section>
  );
}

function TeamView({ me, onRefresh, toast }: { me: Any; onRefresh: () => Promise<void>; toast: (s: string) => void }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState('');
  const teams = me.teams || [];
  async function create(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) { toast('Scrivi il nome della squadra'); return; }
    setBusy('create');
    try { await api('/api/teams', { method: 'POST', body: JSON.stringify({ name }) }); setName(''); toast('Squadra creata'); await onRefresh(); }
    catch (err: any) { toast(err.message || 'Squadra non creata: riprova.'); }
    finally { setBusy(''); }
  }
  async function join(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!code.trim()) { toast('Scrivi il codice invito'); return; }
    setBusy('join');
    try { await api('/api/teams/join', { method: 'POST', body: JSON.stringify({ code }) }); setCode(''); toast('Entrato nella squadra'); await onRefresh(); }
    catch (err: any) { toast(err.message || 'Codice non valido: riprova.'); }
    finally { setBusy(''); }
  }
  return (
    <section>
      <div className="view-head"><p className="kicker">SQUADRE</p><h1>Squadra.</h1><p>Inviti, roster e ruoli. Gratis.</p></div>
      <div className="grid two">
        <article className="card"><div className="card-head"><span className="kicker">Crea squadra</span></div><form onSubmit={create} className="form"><input aria-label="Nome squadra" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome squadra" /><button className="btn primary" disabled={!!busy}>{busy === 'create' ? 'Creo…' : 'Crea'}</button></form></article>
        <article className="card"><div className="card-head"><span className="kicker">Entra con codice</span></div><form onSubmit={join} className="form"><input aria-label="Codice invito squadra" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Codice invito" /><button className="btn" disabled={!!busy}>{busy === 'join' ? 'Entro…' : 'Entra'}</button></form></article>
      </div>
      {teams.length ? teams.map((t: Any) => <article className="card" key={t.id}><div className="card-head"><span className="kicker">{t.name}</span><span className="pill">codice {t.inviteCode}</span></div><p className="hint">{t.members?.length || 0} membri: {(t.members || []).map((m: Any) => `${m.profile?.displayName || 'Atleta'} (${m.role === 'owner' ? 'proprietario' : 'membro'})`).join(', ')}</p></article>) : <article className="card"><p className="empty-mini">Nessuna squadra. Creane una o entra con un codice.</p></article>}
    </section>
  );
}

function AppearanceView({ appearance, onChange }: { appearance: Any; onChange: (next: Any) => void }) {
  const theme = appearance?.theme || 'auto';
  const density = appearance?.density || 'comfortable';
  const themeLabel = THEME_CHOICES.find((c: Any) => c.value === theme)?.label || 'Automatico';
  const densityLabel = DENSITY_CHOICES.find((c: Any) => c.value === density)?.label || 'Comoda';
  return (
    <section>
      <div className="view-head"><p className="kicker">ASPETTO</p><h1>Aspetto.</h1><p>Tema e densità dell’interfaccia, salvati solo su questo dispositivo.</p></div>
      <article className="card appearance-card">
        <fieldset className="appearance-group">
          <legend>Tema</legend>
          <div className="appearance-grid theme">
            {THEME_CHOICES.map((choice: Any) => (
              <label key={choice.value} className={`appearance-choice${theme === choice.value ? ' active' : ''}`}>
                <input type="radio" name="appearance-theme" value={choice.value} checked={theme === choice.value} onChange={() => onChange({ theme: choice.value, density })} />
                <span>{choice.label}</span>
              </label>
            ))}
          </div>
          <p className="hint">In Automatico segue l’impostazione chiaro/scuro del dispositivo.</p>
        </fieldset>
        <fieldset className="appearance-group">
          <legend>Densità</legend>
          <div className="appearance-grid density">
            {DENSITY_CHOICES.map((choice: Any) => (
              <label key={choice.value} className={`appearance-choice${density === choice.value ? ' active' : ''}`}>
                <input type="radio" name="appearance-density" value={choice.value} checked={density === choice.value} onChange={() => onChange({ theme, density: choice.value })} />
                <span>{choice.label}</span>
              </label>
            ))}
          </div>
          <p className="hint">Compatta riduce spaziature e altezze senza cambiare contenuti o funzioni.</p>
        </fieldset>
        <p className="hint" role="status">Tema attuale: {themeLabel} · Densità {densityLabel}.</p>
      </article>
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
  const [route, setRoute] = useState<HashRoute>(() => readHashRoute(window.location.hash));
  const [toast, setToast] = useState('');
  const [threads, setThreads] = useState<Any[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Any[]>([]);
  const [coachAthlete, setCoachAthlete] = useState<Any>(null);
  const [autoSyncing, setAutoSyncing] = useState(false);
  const [appearance, setAppearance] = useState<Any>(() => storedAppearance());
  const [loggingOut, setLoggingOut] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchFocus, setSearchFocus] = useState<{ nonce: number; key: string } | null>(null);
  const [trainingRequest, setTrainingRequest] = useState<{ nonce: number; subtab: string } | null>(null);
  const [nutritionRequest, setNutritionRequest] = useState<{ nonce: number; subtab: string } | null>(null);
  const [online, setOnline] = useState(() => !isOffline(typeof navigator === 'undefined' ? null : navigator));
  const [networkFailed, setNetworkFailed] = useState(false);
  const [lastRefreshAt, setLastRefreshAt] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [pullStage, setPullStage] = useState<'idle' | 'pulling' | 'ready'>('idle');
  const navNonce = useRef(0);
  const autoSyncDone = useRef(false);
  const shellTopRef = useRef<HTMLDivElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const pullIndicatorRef = useRef<HTMLDivElement | null>(null);
  const refreshBusyRef = useRef(false);
  const retryPendingRef = useRef(false);
  const signedInRef = useRef(false);
  const refreshHandlerRef = useRef<(announce?: boolean) => Promise<void>>(async () => {});
  const tab = route.tab;
  const profileSection = route.profileSection;
  const trainingSection = route.trainingSection;
  const monthRoute = route.month;

  useEffect(() => {
    const node = shellTopRef.current;
    if (!node) return;
    const update = () => document.documentElement.style.setProperty('--shell-top-h', `${Math.ceil(node.getBoundingClientRect().height)}px`);
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => { window.removeEventListener('resize', update); document.documentElement.style.removeProperty('--shell-top-h'); };
    }
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => { observer.disconnect(); document.documentElement.style.removeProperty('--shell-top-h'); };
  }, [me, loading, tab]);

  // Scorciatoia Ctrl/Cmd+K: apre la ricerca globale quando c'è una sessione.
  useEffect(() => {
    if (!me) return;
    const onKeyDown = (event: ShortcutKeyEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      if (String(event.key).toLowerCase() !== 'k') return;
      event.preventDefault();
      setSearchOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [me]);

  // Stato di rete: le richieste API segnalano successo o errore di rete.
  useEffect(() => {
    return subscribeNetwork((event) => {
      if (event === 'network-error') {
        setOnline(!isOffline(typeof navigator === 'undefined' ? null : navigator));
        setNetworkFailed(true);
        retryPendingRef.current = true;
        return;
      }
      setOnline(true);
      setNetworkFailed(false);
      if (retryPendingRef.current && signedInRef.current && !refreshBusyRef.current) {
        void refreshHandlerRef.current(false);
      }
    });
  }, []);

  // Eventi online/offline del browser: al ritorno della rete riprova da solo.
  useEffect(() => {
    const syncOnline = () => {
      const nextOnline = !isOffline(typeof navigator === 'undefined' ? null : navigator);
      setOnline(nextOnline);
      if (nextOnline) {
        if (retryPendingRef.current && signedInRef.current && !refreshBusyRef.current) {
          void refreshHandlerRef.current(false);
        }
      } else {
        retryPendingRef.current = true;
      }
    };
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

  // Gesto pull-to-refresh dentro l'area scorrevole del guscio mobile.
  useEffect(() => {
    const main = mainRef.current;
    if (!main || !me) return;
    let active = false;
    let startY = 0;
    let startScrollTop = 0;
    let distance = 0;
    const apply = (value: number) => {
      const indicator = pullIndicatorRef.current;
      if (!indicator) return;
      indicator.style.height = value > 0 ? `${value}px` : '0px';
      indicator.style.opacity = value > 0 ? '1' : '0';
    };
    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1 || refreshBusyRef.current) return;
      if (!isPullViewport(typeof window === 'undefined' ? 0 : window.innerWidth)) return;
      if (main.scrollTop > 0) return;
      active = true;
      startY = event.touches[0].clientY;
      startScrollTop = main.scrollTop;
      distance = 0;
    };
    const onMove = (event: TouchEvent) => {
      if (!active) return;
      const touch = event.touches[0];
      if (!touch) return;
      if (touch.clientY < startY && main.scrollTop > startScrollTop) {
        active = false;
        distance = 0;
        apply(0);
        setPullStage('idle');
        return;
      }
      const next = pullDistance({ startY, currentY: touch.clientY, startScrollTop });
      if (next > 0) {
        if (event.cancelable) event.preventDefault();
        distance = next;
        apply(next);
        const phase = pullPhase(next);
        setPullStage((previous) => (previous === phase ? previous : phase));
      } else {
        distance = 0;
        apply(0);
        setPullStage((previous) => (previous === 'idle' ? previous : 'idle'));
      }
    };
    const onEnd = () => {
      if (!active) return;
      active = false;
      const refreshNow = shouldPullRefresh(distance);
      distance = 0;
      apply(0);
      setPullStage('idle');
      if (refreshNow) void refreshHandlerRef.current(true);
    };
    const onCancel = () => {
      if (!active) return;
      active = false;
      distance = 0;
      apply(0);
      setPullStage('idle');
    };
    main.addEventListener('touchstart', onStart, { passive: true });
    main.addEventListener('touchmove', onMove, { passive: false });
    main.addEventListener('touchend', onEnd, { passive: true });
    main.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      main.removeEventListener('touchstart', onStart);
      main.removeEventListener('touchmove', onMove);
      main.removeEventListener('touchend', onEnd);
      main.removeEventListener('touchcancel', onCancel);
    };
  }, [me?.user?.id, loading]);

  // L'indicatore resta visibile per l'intera durata dell'aggiornamento manuale.
  useEffect(() => {
    const indicator = pullIndicatorRef.current;
    if (!indicator) return;
    const height = refreshing ? 44 : 0;
    indicator.style.height = `${height}px`;
    indicator.style.opacity = height > 0 ? '1' : '0';
  }, [refreshing]);

  // Evidenzia e porta in vista l'elemento scelto dalla ricerca, anche dopo il caricamento lazy.
  useEffect(() => {
    if (!searchFocus) return;
    let cancelled = false;
    let target: HTMLElement | null = null;
    let pulseTimer = 0;
    let fallbackTimer = 0;
    let observer: MutationObserver | null = null;
    const prefersReduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const findTarget = () => {
      if (!searchFocus.key) return document.querySelector<HTMLElement>('.main .view-head');
      const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-search-key]'));
      return nodes.find((node) => node.getAttribute('data-search-key') === searchFocus.key) || null;
    };
    const reveal = (element: HTMLElement) => {
      if (target && target !== element) target.classList.remove('search-hit');
      window.clearTimeout(pulseTimer);
      target = element;
      element.classList.add('search-hit');
      try { element.scrollIntoView({ block: 'center', behavior: prefersReduced ? 'auto' : 'smooth' }); } catch { /* scroll non disponibile */ }
      pulseTimer = window.setTimeout(() => { target?.classList.remove('search-hit'); }, 2800);
    };
    const found = findTarget();
    if (found) reveal(found);
    else {
      observer = new MutationObserver(() => {
        if (cancelled) return;
        const element = findTarget();
        if (!element) return;
        observer?.disconnect();
        observer = null;
        reveal(element);
      });
      observer.observe(document.body, { childList: true, subtree: true });
      fallbackTimer = window.setTimeout(() => {
        if (cancelled || target) return;
        const heading = document.querySelector<HTMLElement>('.main .view-head');
        if (heading) reveal(heading);
      }, 4000);
    }
    return () => {
      cancelled = true;
      observer?.disconnect();
      window.clearTimeout(pulseTimer);
      window.clearTimeout(fallbackTimer);
      target?.classList.remove('search-hit');
    };
  }, [searchFocus]);

  // Indirizzo canonico: hash vuoto o non riconosciuto diventa #/oggi (o il mese corrente).
  useEffect(() => {
    if (loading) return;
    const hash = routeToHash(route);
    if (window.location.hash === hash) return;
    try { window.history.replaceState(null, '', hash); } catch { /* indirizzo non scrivibile */ }
  }, [loading, route]);

  // Indietro/Avanti del browser e modifiche manuali all'hash riportano la stessa vista.
  useEffect(() => {
    const syncFromLocation = () => {
      const next = readHashRoute(window.location.hash);
      const hash = routeToHash(next);
      if (window.location.hash !== hash) {
        try { window.history.replaceState(null, '', hash); } catch { /* indirizzo non scrivibile */ }
      }
      setSearchOpen(false);
      setSearchFocus(null);
      setTrainingRequest(null);
      setNutritionRequest(null);
      setRoute((current) => (routeToHash(current) === hash ? current : next));
      scrollShellToTop(document, window);
    };
    window.addEventListener('popstate', syncFromLocation);
    window.addEventListener('hashchange', syncFromLocation);
    return () => {
      window.removeEventListener('popstate', syncFromLocation);
      window.removeEventListener('hashchange', syncFromLocation);
    };
  }, []);

  useEffect(() => {
    applyAppearanceToDocument(appearance);
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyAppearanceToDocument(appearance);
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    }
    return undefined;
  }, [appearance]);

  useEffect(() => {
    // iPhone: il guscio segue lo schermo visibile (anche con la tastiera
    // aperta) e il campo in uso resta visibile nell'area che scorre.
    const viewport = window.visualViewport;
    const root = document.documentElement;
    const sync = () => {
      const height = viewportAppHeight(viewport, window.innerHeight);
      if (height) root.style.setProperty('--app-h', `${height}px`);
    };
    let frame = 0;
    const update = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        sync();
        const active = document.activeElement as HTMLElement | null;
        const main = document.querySelector('.main');
        if (main && active && active !== document.body && main.contains(active)) {
          try { active.scrollIntoView({ block: 'nearest' }); } catch { /* niente scrollIntoView */ }
        }
      });
    };
    sync();
    viewport?.addEventListener('resize', update);
    viewport?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    document.addEventListener('focusin', update);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      viewport?.removeEventListener('resize', update);
      viewport?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      document.removeEventListener('focusin', update);
      root.style.removeProperty('--app-h');
    };
  }, []);

  function notify(msg: string) { setToast(msg); window.setTimeout(() => setToast(''), 3200); }
  function navigateRoute(next: HashRoute, options: { replace?: boolean; scroll?: boolean } = {}) {
    const target = normalizeRoute(next, monthNow());
    const hash = routeToHash(target);
    setSearchFocus(null);
    setTrainingRequest(null);
    setNutritionRequest(null);
    setRoute(target);
    if (window.location.hash !== hash) {
      try {
        if (options.replace) window.history.replaceState(null, '', hash);
        else window.history.pushState(null, '', hash);
      } catch {
        window.location.hash = hash;
      }
    }
    if (options.scroll !== false) scrollShellToTop(document, window);
  }
  function selectTab(id: string) {
    // Profilo riapre sempre l'hub, anche se eri dentro Coach, Integrazioni o Squadra.
    preloadTab(id);
    navigateRoute({ tab: id, profileSection: 'hub', trainingSection: '', month: '' });
  }
  function openProfileSection(section: string) {
    navigateRoute({ tab: 'profile', profileSection: section, trainingSection: '', month: '' });
  }
  function backToProfileHub() {
    navigateRoute({ tab: 'profile', profileSection: 'hub', trainingSection: '', month: '' });
  }
  function updateTrainingRoute(section: string, month?: string, options: { scroll?: boolean } = {}) {
    const nextSection = section === 'revisione' || section === 'mese' ? section : '';
    const nextMonth = nextSection === 'mese' ? (month && isValidMonth(month) ? month : monthNow()) : '';
    navigateRoute({ tab: 'training', profileSection: 'hub', trainingSection: nextSection, month: nextMonth }, options);
  }
  function openOnboardingAction(target: string) {
    if (target === 'integrations') { openProfileSection('connect'); return; }
    if (target === 'sessionGoal') { navigateRoute({ tab: 'training', profileSection: 'hub', trainingSection: 'revisione', month: '' }); return; }
    if (target === 'firstLog') {
      selectTab('body');
      navNonce.current += 1;
      setSearchFocus({ nonce: navNonce.current, key: searchKey('action', 'add-weight') });
      return;
    }
    if (target === 'profile') selectTab('body');
  }
  function consumeViewRequest(nonce: number) {
    setTrainingRequest((current) => (current?.nonce === nonce ? null : current));
    setNutritionRequest((current) => (current?.nonce === nonce ? null : current));
  }
  function openSearchResult(result: Any) {
    if (!result) return;
    setSearchOpen(false);
    preloadTab(result.tab || 'today');
    navNonce.current += 1;
    const nonce = navNonce.current;
    navigateRoute({
      tab: result.tab || 'today',
      profileSection: result.profileSection || 'hub',
      trainingSection: result.trainingSection || '',
      month: result.month || ''
    }, { scroll: !result.highlightKey });
    if (result.tab === 'training' && result.trainingSubtab) setTrainingRequest({ nonce, subtab: result.trainingSubtab });
    if (result.tab === 'nutrition' && result.nutritionSubtab) setNutritionRequest({ nonce, subtab: result.nutritionSubtab });
    setSearchFocus({ nonce, key: result.highlightKey || '' });
  }
  function changeAppearance(next: Any) {
    const clean = normalizeAppearance(next);
    setAppearance(clean);
    try { writeAppearance(window.localStorage, clean); } catch { /* storage non disponibile */ }
    applyAppearanceToDocument(clean);
  }
  async function loadMe() {
    const m = await api('/api/me');
    setMe(m);
    setThreads(m.threads || []);
    const s = await api('/api/state');
    setState(s.state || {});
    setLastRefreshAt(Date.now());
    setNetworkFailed(false);
    setOnline(true);
    retryPendingRef.current = false;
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
  function resetSession() {
    setToken(null); setStateVersion(null); setMe(null); setState({}); setThreads([]); setThreadId(null); setMessages([]); setCoachAthlete(null); setSearchOpen(false);
    navigateRoute({ tab: 'today', profileSection: 'hub', trainingSection: '', month: '' }, { replace: true, scroll: false });
  }
  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try { await api('/api/auth/logout', { method: 'POST' }); resetSession(); }
    catch (e: any) { notify(e.message || 'Logout non riuscito: riprova.'); }
    finally { setLoggingOut(false); }
  }
  async function saveState(s: Any) {
    const previous = state;
    setState(s);
    try {
      await api('/api/state', { method: 'PUT', body: JSON.stringify({ state: s, stateVersion: getStateVersion() }) });
      setLastRefreshAt(Date.now());
      setNetworkFailed(false);
      retryPendingRef.current = false;
    } catch (e: any) {
      if (e.status === 409) {
        // CAS: un'altra tab/dispositivo ha salvato prima. Ricarica lo stato
        // aggiornato invece di tenere in UI la copia vecchia.
        try { await loadMe(); } catch { setState(previous); }
        notify('Dati aggiornati in un’altra sessione: ho ricaricato la versione più recente, riprova la modifica.');
      } else {
        setState(previous);
        notify(e.message || 'Salvataggio non riuscito');
      }
      throw e;
    }
  }
  async function refresh() {
    try { await loadMe(); }
    catch (e: any) {
      if (isNetworkError(e)) retryPendingRef.current = true;
      notify(e?.message || 'Aggiornamento non riuscito: riprova.');
    }
  }
  async function manualRefresh(announce = true) {
    if (refreshBusyRef.current) return;
    refreshBusyRef.current = true;
    setRefreshing(true);
    try { await loadMe(); }
    catch (e: any) {
      if (isNetworkError(e)) retryPendingRef.current = true;
      if (announce) notify(e?.message || 'Aggiornamento non riuscito: riprova.');
    } finally {
      refreshBusyRef.current = false;
      setRefreshing(false);
    }
  }
  // Sync invisibile all'apertura: connessioni stantie (>6h) si aggiornano in
  // background senza bloccare la UI; indicatore discreto in header.
  useEffect(() => {
    if (!me || me.demo || autoSyncDone.current) return;
    autoSyncDone.current = true;
    let alive = true;
    setAutoSyncing(true);
    api('/api/connections/auto-sync', { method: 'POST', body: '{}' })
      .then(async (d) => { if (alive && d.synced > 0) await loadMe(); })
      .catch(() => {})
      .finally(() => { if (alive) setAutoSyncing(false); });
    return () => { alive = false; };
  }, [me?.user?.id]);
  useEffect(() => {
    signedInRef.current = !!me;
    refreshHandlerRef.current = manualRefresh;
  });

  if (loading) return <div className="boot">Carico Health Athlete AI Hub…</div>;
  if (error || !config) return <div className="boot error">{error || 'Configurazione non disponibile'}</div>;
  if (!me) return <Login config={config} onDemo={loginDemo} onGoogle={loginGoogle} error={authError} busy={busy} />;

  const mode = me.profile?.mode || 'solo';
  const notice = networkNotice({ online, failed: networkFailed, lastUpdateAt: lastRefreshAt });
  return (
    <div className="app">
      <div className="shell-top" ref={shellTopRef}>
        <header className="topbar">
          <div className="brand"><span className="mark">HAH</span><div><strong>Health Athlete</strong><span>AI HUB</span></div></div>
          <div className="top-right"><button type="button" className="btn small search-trigger" onClick={() => setSearchOpen(true)} aria-label="Apri ricerca globale (Ctrl/Cmd+K)" aria-haspopup="dialog" aria-expanded={searchOpen}><SearchIcon /><span className="search-trigger-label">Cerca</span><kbd>Ctrl K</kbd></button><button type="button" className="btn small refresh-trigger" onClick={() => void manualRefresh()} disabled={refreshing} aria-label={refreshing ? 'Aggiornamento in corso' : 'Aggiorna i dati'}><RefreshIcon size={16} /><span>{refreshing ? 'Aggiorno…' : 'Aggiorna'}</span></button><span className="pill">{modeLabel(mode)}</span><span className="pill">{me.demo ? 'Demo' : 'Account'}</span>{autoSyncing && <span className="pill" role="status">Aggiorno i dati…</span>}<button className="btn small" onClick={logout} disabled={loggingOut}>{loggingOut ? 'Esco…' : 'Esci'}</button></div>
        </header>
        {notice && (
          <div className={`network-bar ${notice.status}`} role="status" aria-live="polite">
            <span className="network-bar-dot" aria-hidden="true" />
            <span className="network-bar-text"><strong>{notice.title}</strong><span>{notice.detail}</span></span>
            <button type="button" className="btn small network-retry" onClick={() => void manualRefresh()} disabled={refreshing}>{refreshing ? 'Riprovo…' : 'Riprova'}</button>
          </div>
        )}
      </div>
      <InstallBanner />
      <main className="main" ref={mainRef}>
        <div ref={pullIndicatorRef} className={`pull-indicator${pullStage === 'ready' ? ' ready' : ''}${refreshing ? ' refreshing' : ''}`} role="status" aria-live="polite">
          {refreshing || pullStage !== 'idle' ? <><span className="pull-indicator-icon"><RefreshIcon size={18} /></span><span>{pullMessage(pullStage, refreshing)}</span></> : null}
        </div>
        <Suspense fallback={<ViewSkeleton tab={tab} profileSection={profileSection} trainingSection={trainingSection} />}>
        {tab === 'today' && <div role="tabpanel" id="panel-today" aria-labelledby="tab-today"><TodayView state={state} me={me} save={saveState} toast={notify} onAction={openOnboardingAction} /></div>}
        {tab === 'training' && <div role="tabpanel" id="panel-training" aria-labelledby="tab-training"><TrainingView state={state} save={saveState} toast={notify} refresh={refresh} routeSection={trainingSection} routeMonth={monthRoute} onRouteChange={updateTrainingRoute} request={trainingRequest} onRequestHandled={consumeViewRequest} searchFocusKey={searchFocus?.key || ''} onGoConnect={() => openProfileSection('connect')} /></div>}
        {tab === 'nutrition' && <div role="tabpanel" id="panel-nutrition" aria-labelledby="tab-nutrition"><NutritionView state={state} save={saveState} toast={notify} refresh={refresh} request={nutritionRequest} onRequestHandled={consumeViewRequest} searchFocusKey={searchFocus?.key || ''} /></div>}
        {tab === 'body' && <div role="tabpanel" id="panel-body" aria-labelledby="tab-body"><BodyView state={state} save={saveState} toast={notify} /></div>}
        {tab === 'profile' && <div role="tabpanel" id="panel-profile" aria-labelledby="tab-profile">
          {profileSection === 'hub' && <ProfileHub onOpen={openProfileSection} />}
          {profileSection === 'coach' && <div><ProfileBack onBack={backToProfileHub} /><CoachView me={me} state={state} onRefresh={refresh} toast={notify} threads={threads} setThreads={setThreads} threadId={threadId} setThreadId={setThreadId} messages={messages} setMessages={setMessages} coachAthlete={coachAthlete} setCoachAthlete={setCoachAthlete} /></div>}
          {profileSection === 'connect' && <div><ProfileBack onBack={backToProfileHub} /><ConnectView me={me} state={state} setState={setState} onRefresh={refresh} toast={notify} onAccountDeleted={resetSession} /></div>}
          {profileSection === 'team' && <div><ProfileBack onBack={backToProfileHub} /><TeamView me={me} onRefresh={refresh} toast={notify} /></div>}
          {profileSection === 'appearance' && <div><ProfileBack onBack={backToProfileHub} /><AppearanceView appearance={appearance} onChange={changeAppearance} /></div>}
        </div>}
        </Suspense>
      </main>
      <BottomNav tab={tab} onSelect={selectTab} onKeyNav={tabKeyNav} onPreload={preloadTab} />
      {searchOpen && <SearchPalette state={state} onClose={() => setSearchOpen(false)} onSelect={openSearchResult} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
