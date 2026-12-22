// Allenamento strutturato: builder di sedute, stima del carico, push sul calendario
// Intervals.icu, confronto piano/fatto, gear e regole del coach strutturato.

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const r0 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
const r1 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const iso = (d = new Date()) => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, d)); dt.setUTCDate(dt.getUTCDate() + n); return dt.toISOString().slice(0, 10); };

const STEP_TYPES = ['warmup', 'work', 'recovery', 'cooldown', 'rest'];
const TARGET_KINDS = ['power', 'hr', 'pace', 'rpe'];
const STEP_LABELS = { warmup: 'Riscaldamento', work: 'Lavoro', recovery: 'Recupero', cooldown: 'Defaticamento', rest: 'Pausa' };

/** Normalizza un passo del builder in forma compatta e verificabile. */
export function normalizeStep(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const durationMin = clamp(num(raw.durationMin) ?? 5, 0.5, 300);
  const kind = STEP_TYPES.includes(raw.kind) ? raw.kind : 'work';
  const target = raw.target && typeof raw.target === 'object' ? raw.target : {};
  const targetKind = TARGET_KINDS.includes(target.kind) ? target.kind : null;
  const from = num(target.from);
  const to = num(target.to);
  return {
    kind,
    label: String(raw.label || '').slice(0, 60) || STEP_LABELS[kind],
    durationMin: r1(durationMin),
    repeat: clamp(Math.round(num(raw.repeat) ?? 1), 1, 20),
    target: { kind: targetKind, from: from ?? null, to: to ?? to ?? from },
    note: raw.note ? String(raw.note).slice(0, 120) : null
  };
}

/** Intensità relativa (IF) di un passo: i target power/HR sono già percentuali di FTP/LTHR. */
function stepIntensity(step, profile = {}) {
  const t = step.target || {};
  const from = num(t.from);
  const to = num(t.to) ?? from;
  if (from === null && to === null) return null; // niente intensità inventata
  const mid = ((from ?? to) + (to ?? from)) / 2;
  if (t.kind === 'power' || t.kind === 'hr') return clamp(mid / 100, 0.2, 1.6);
  if (t.kind === 'pace') {
    const threshold = num(profile.thresholdPaceSecPerKm);
    if (!threshold || !mid) return null;
    return clamp(threshold / mid, 0.4, 1.4);
  }
  if (t.kind === 'rpe') return clamp(mid / 10, 0.2, 1.2);
  return null;
}

/** Carico stimato (TSS-like) dalla struttura della seduta. */
export function estimateLoad(steps, profile = {}) {
  let minutes = 0;
  let knownMinutes = 0;
  let weighted = 0;
  for (const step of steps || []) {
    const reps = step.repeat || 1;
    const total = step.durationMin * reps;
    minutes += total;
    const intensity = stepIntensity(step, profile);
    if (intensity === null) continue;
    knownMinutes += total;
    weighted += total * intensity * intensity;
  }
  const unknownMinutes = Math.round(minutes - knownMinutes);
  const complete = minutes > 0 && unknownMinutes === 0;
  return {
    minutes: Math.round(minutes),
    load: complete ? Math.round((weighted / 60) * 100) : null,
    if: complete ? r1(Math.sqrt(weighted / minutes)) : null,
    knownMinutes: Math.round(knownMinutes),
    unknownMinutes
  };
}

/** Testo nel formato workout di Intervals.icu, pronto per il push. */
function workoutDescription(workout) {
  const lines = [];
  let lastKind = null;
  for (const step of workout.steps || []) {
    if (step.kind !== lastKind) {
      const fallback = STEP_LABELS[step.kind] || 'Lavoro';
      if (lines.length) lines.push('');
      lines.push(String(step.label || fallback).slice(0, 60));
      lastKind = step.kind;
    }
    const reps = step.repeat > 1 ? `${step.repeat}x ` : '';
    lines.push(`- ${reps}${step.durationMin}m ${rangeText(step)}${step.note ? ` # ${step.note}` : ''}`.trim());
  }
  return lines.join('\n');
}

function rangeText(step) {
  const t = step.target || {};
  const from = num(t.from);
  const to = num(t.to);
  const unit = t.kind === 'power' ? '%' : t.kind === 'hr' ? '%' : t.kind === 'pace' ? 's' : '';
  if (t.kind === 'rpe') {
    if (from !== null && to !== null && from !== to) return `RPE ${from}-${to}`;
    return from !== null ? `RPE ${from}` : '';
  }
  if (t.kind === 'pace') {
    if (from !== null && to !== null && from !== to) return `${formatPace(from)}-${formatPace(to)}/km`;
    return from !== null ? `${formatPace(from)}/km` : '';
  }
  if (from === null && to === null) return '';
  if (from !== null && to !== null && from !== to) return `${Math.round(from)}-${Math.round(to)}${unit}`;
  return `${Math.round(from ?? to)}${unit}`;
}

export function formatPace(secPerKm) {
  const s = Math.round(num(secPerKm) || 0);
  if (!s) return '—';
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

/** Costruisce una seduta completa e la valida. */
export function buildWorkout(input = {}, profile = {}) {
  const steps = (Array.isArray(input.steps) ? input.steps : []).map(normalizeStep).filter(Boolean);
  if (!steps.length) {
    const err = new Error('La seduta non ha passi: aggiungi almeno riscaldamento e lavoro.');
    err.status = 400;
    throw err;
  }
  const total = estimateLoad(steps, profile);
  if (total.minutes > 420) {
    const err = new Error('Seduta troppo lunga: massimo 7 ore.');
    err.status = 400;
    throw err;
  }
  const workout = {
    id: input.id || null,
    name: String(input.name || 'Seduta').slice(0, 120),
    type: String(input.type || 'Ride').slice(0, 40),
    sportGroup: String(input.sportGroup || '').slice(0, 40) || null,
    steps,
    minutes: total.minutes,
    load: total.load,
    intensity: total.if,
    notes: input.notes ? String(input.notes).slice(0, 400) : null
  };
  workout.description = workoutDescription(workout);
  return workout;
}

/** Libreria di sedute pronte, costruite da zero (nessun testo esterno). */
export function workoutLibrary(profile = {}) {
  const templates = [
    {
      id: 'z2-long', name: 'Lungo Z2', type: 'Ride',
      steps: [
        { kind: 'warmup', label: 'Riscaldamento', durationMin: 15, target: { kind: 'power', from: 50, to: 70 } },
        { kind: 'work', label: 'Z2 continuo', durationMin: 135, target: { kind: 'power', from: 65, to: 75 }, note: 'cadenza 85-90' },
        { kind: 'cooldown', label: 'Defaticamento', durationMin: 10, target: { kind: 'power', from: 50, to: 60 } }
      ]
    },
    {
      id: 'threshold-3x10', name: 'Soglia 3 × 10', type: 'Ride',
      steps: [
        { kind: 'warmup', label: 'Riscaldamento', durationMin: 20, target: { kind: 'power', from: 55, to: 75 } },
        { kind: 'work', label: 'Soglia', durationMin: 10, repeat: 3, target: { kind: 'power', from: 95, to: 100 } },
        { kind: 'recovery', label: 'Recupero', durationMin: 5, repeat: 2, target: { kind: 'power', from: 50, to: 60 } },
        { kind: 'cooldown', label: 'Defaticamento', durationMin: 10, target: { kind: 'power', from: 50, to: 60 } }
      ]
    },
    {
      id: 'vo2-5x3', name: 'VO2max 5 × 3', type: 'Ride',
      steps: [
        { kind: 'warmup', label: 'Riscaldamento', durationMin: 20, target: { kind: 'power', from: 55, to: 78 } },
        { kind: 'work', label: 'VO2max', durationMin: 3, repeat: 5, target: { kind: 'power', from: 110, to: 120 } },
        { kind: 'recovery', label: 'Recupero', durationMin: 3, repeat: 4, target: { kind: 'power', from: 45, to: 55 } },
        { kind: 'cooldown', label: 'Defaticamento', durationMin: 12, target: { kind: 'power', from: 45, to: 55 } }
      ]
    },
    {
      id: 'run-tempo', name: 'Corsa tempo 20′', type: 'Run',
      steps: [
        { kind: 'warmup', label: 'Riscaldamento', durationMin: 15, target: { kind: 'hr', from: 65, to: 75 } },
        { kind: 'work', label: 'Tempo', durationMin: 20, target: { kind: 'pace', from: 265, to: 255 } },
        { kind: 'cooldown', label: 'Defaticamento', durationMin: 10, target: { kind: 'hr', from: 60, to: 70 } }
      ]
    },
    {
      id: 'recovery-spin', name: 'Recupero Z1', type: 'Ride',
      steps: [
        { kind: 'work', label: 'Z1', durationMin: 45, target: { kind: 'rpe', from: 2, to: 3 } }
      ]
    },
    {
      id: 'strength-legs', name: 'Forza gambe', type: 'WeightTraining',
      steps: [
        { kind: 'warmup', label: 'Mobilità', durationMin: 10, target: { kind: 'rpe', from: 3, to: 4 } },
        { kind: 'work', label: 'Squat + affondi + hip thrust', durationMin: 35, target: { kind: 'rpe', from: 7, to: 8 }, note: '4 × 6, recupero 2′' },
        { kind: 'cooldown', label: 'Core e stretching', durationMin: 10, target: { kind: 'rpe', from: 3, to: 4 } }
      ]
    }
  ];
  const requiresFor = (t) => [...new Set(t.steps.map((step) => step.target?.kind).filter((kind) => kind === 'power' || kind === 'hr' || kind === 'pace')
    .map((kind) => kind === 'power' ? 'ftp' : kind === 'hr' ? 'lthr' : 'thresholdPace'))];
  return templates.map((t) => {
    const template = { ...t, steps: t.steps.map((step) => ({ ...step, target: { ...step.target } })) };
    if (template.id === 'run-tempo') {
      const threshold = num(profile.thresholdPaceSecPerKm);
      const work = template.steps.find((step) => step.kind === 'work');
      // Niente passo assoluto inventato: derivato dalla soglia o RPE dichiarato.
      work.target = threshold > 0
        ? { kind: 'pace', from: Math.round(threshold + 15), to: Math.round(threshold + 5) }
        : { kind: 'rpe', from: 6, to: 7 };
    }
    return { ...buildWorkout(template, profile), source: 'libreria', requires: requiresFor(template) };
  });
}

/** Evento nel formato accettato da Intervals.icu (POST /athlete/{id}/events). */
export function toIntervalsEvent(workout, date, options = {}) {
  const startTime = options.startTime || null;
  return {
    category: options.category || 'WORKOUT',
    start_date_local: startTime ? `${date}T${startTime}:00` : `${date}T00:00:00`,
    type: workout.type || 'Ride',
    name: workout.name,
    description: workout.description,
    moving_time: Math.round((workout.minutes || 0) * 60),
    ...(workout.load === null || workout.load === undefined ? {} : { icu_training_load: Math.round(workout.load) }),
    external_id: options.externalId || `hah-${workout.id || workout.name}-${date}`.replace(/\s+/g, '-').slice(0, 120)
  };
}

/**
 * Confronto piano contro fatto.
 * planned: evento/seduta pianificata; actual: attività; analysis: analisi stream.
 */
export function planVsActual(planned, actual, analysis) {
  if (!planned && !actual) return null;
  const plannedMin = num(planned?.movingMin) || num(planned?.minutes) || null;
  const plannedLoad = num(planned?.load) || null;
  const actualMin = num(actual?.movingMin) || num(analysis?.durationMin) || null;
  const actualLoad = num(actual?.load) || null;
  const durationRatio = plannedMin && actualMin ? r1(actualMin / plannedMin) : null;
  const loadRatio = plannedLoad && actualLoad ? r1(actualLoad / plannedLoad) : null;
  let status = 'done';
  if (!actual) status = 'missed';
  else if (durationRatio !== null && durationRatio < 0.6) status = 'partial';
  else if (durationRatio !== null && durationRatio > 1.25) status = 'longer';
  const dec = analysis?.decoupling?.pct ?? null;
  const flags = [];
  if (durationRatio !== null && durationRatio < 0.6) flags.push(`Seduta accorciata: ${r0(actualMin)}′ su ${r0(plannedMin)}′ previsti.`);
  if (loadRatio !== null && loadRatio > 1.15) flags.push(`Carico oltre il previsto (${r0(actualLoad)} vs ${r0(plannedLoad)}): controlla l'intensità.`);
  if (dec !== null && dec > 5) flags.push(`Deriva aerobica ${r1(dec)}%: seconda metà in calo, probabile fame di carboidrati o caldo.`);
  if (dec !== null && dec < -5) flags.push(`Deriva negativa ${r1(dec)}%: hai chiuso più forte della partenza.`);
  return {
    planned: planned ? { date: planned.date || null, name: planned.name || null, minutes: plannedMin, load: plannedLoad, sportGroup: planned.sportGroup || null, type: planned.type || null } : null,
    actual: actual ? { date: actual.date || null, name: actual.name || null, id: actual.id ?? null, minutes: actualMin, load: actualLoad, avgHr: num(actual.avgHr), avgPower: num(actual.avgPower), sportGroup: actual.sportGroup || null, type: actual.type || null } : null,
    durationRatio,
    loadRatio,
    status,
    decoupling: dec,
    flags,
    source: { planned: 'calendario', actual: actual?.source || 'attività', analysis: analysis ? 'stream' : null }
  };
}

function sportCategory(item) {
  const value = `${item?.sportGroup || ''} ${item?.type || ''}`.toLowerCase();
  if (/run|corsa|jog/.test(value)) return 'run';
  if (/ride|cycl|bike|bici|gravel|mountain/.test(value)) return 'ride';
  if (/swim|nuoto/.test(value)) return 'swim';
  if (/weight|strength|forza/.test(value)) return 'strength';
  return null;
}

function timeMinutes(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value || ''));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** Trova il workout a passi che corrisponde all’attività da confrontare. */
export function plannedWorkoutForActivity(events, workouts, activity) {
  if (!activity?.date) return null;
  const activitySport = sportCategory(activity);
  const activityName = String(activity.name || '').trim().toLocaleLowerCase();
  const actualTime = timeMinutes(activity.time);
  const candidates = (Array.isArray(events) ? events : [])
    .filter((event) => event?.date === activity.date && String(event.category || '').toUpperCase() === 'WORKOUT')
    .filter((event) => {
      const plannedSport = sportCategory(event);
      return !activitySport || !plannedSport || activitySport === plannedSport;
    })
    .map((event) => {
      let steps = Array.isArray(event.plannedSteps) ? event.plannedSteps : null;
      if (!steps?.length) {
        const eventName = String(event.name || '').trim().toLocaleLowerCase();
        const saved = (Array.isArray(workouts) ? workouts : []).find((workout) => {
          const savedSport = sportCategory(workout);
          return String(workout?.name || '').trim().toLocaleLowerCase() === eventName
            && Array.isArray(workout.steps) && workout.steps.length > 0
            && (!activitySport || !savedSport || savedSport === activitySport);
        });
        steps = saved?.steps || null;
      }
      if (!steps?.length) return null;
      const eventTime = timeMinutes(event.startTime);
      return {
        event,
        steps,
        nameMatch: activityName && activityName === String(event.name || '').trim().toLocaleLowerCase() ? 0 : 1,
        timeDistance: actualTime !== null && eventTime !== null ? Math.abs(actualTime - eventTime) : 0
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.nameMatch - b.nameMatch || a.timeDistance - b.timeDistance);
  return candidates[0] ? { event: candidates[0].event, steps: candidates[0].steps } : null;
}

/** Settimana pianificata contro settimana svolta, giorno per giorno. */
export function weekPlanVsActual(events, activities, analyses, from, to) {
  const acts = (Array.isArray(activities) ? activities : []).filter((a) => a && a.date >= from && a.date <= to);
  const evs = (Array.isArray(events) ? events : []).filter((e) => e && e.date >= from && e.date <= to);
  const byDate = new Map();
  for (const a of acts) {
    if (!byDate.has(a.date)) byDate.set(a.date, []);
    byDate.get(a.date).push(a);
  }
  const rows = evs.map((e) => {
    const same = (byDate.get(e.date) || []).filter((a) => (a.sportGroup || '') === (e.sportGroup || '') || !e.sportGroup);
    const match = same[0] || (byDate.get(e.date) || [])[0] || null;
    const analysis = match ? (analyses || []).find((x) => x && x.activityId === match.id) || null : null;
    return { date: e.date, ...planVsActual(e, match, analysis), analyzed: Boolean(analysis) };
  });
  const plannedLoad = evs.reduce((s, e) => s + (num(e.load) || 0), 0);
  const actualLoad = acts.reduce((s, a) => s + (num(a.load) || 0), 0);
  return {
    from,
    to,
    rows,
    plannedLoad: r0(plannedLoad),
    actualLoad: r0(actualLoad),
    unplanned: acts.filter((a) => !evs.some((e) => e.date === a.date)).map((a) => ({ ...a, analyzed: (analyses || []).some((x) => x && x.activityId === a.id) })),
    compliance: plannedLoad ? r1(actualLoad / plannedLoad) : null,
    source: 'calendario + attività'
  };
}

/** Gear: km percorsi per bici/scarpe e prossima manutenzione. */
export function gearStatus(gear, activities) {
  const list = (Array.isArray(gear) ? gear : []).map((g) => {
    const match = String(g.match || '').toLowerCase().trim();
    const km = (Array.isArray(activities) ? activities : []).reduce((s, a) => {
      const gearName = String(a.gear || '').toLowerCase();
      const name = String(a.name || '').toLowerCase();
      const hit = match && (gearName.includes(match) || name.includes(match));
      return hit ? s + (num(a.distanceKm) || 0) : s;
    }, 0);
    const total = r1(km + (num(g.offsetKm) || 0));
    const every = num(g.serviceEveryKm) || null;
    const since = num(g.sinceServiceKm) || 0;
    const due = every ? r1(every - (total - since)) : null;
    return {
      id: g.id || null,
      name: String(g.name || 'Componente').slice(0, 60),
      kind: g.kind || 'bike',
      km: total,
      serviceEveryKm: every,
      dueInKm: due,
      due: due !== null ? due <= 0 : false,
      wearPct: every ? clamp(Math.round(((total - since) / every) * 100), 0, 200) : null,
      note: g.note || null
    };
  });
  return { items: list, due: list.filter((g) => g.due), source: 'attività + offset manuale' };
}

/** Regole del coach strutturato, verificate su una settimana di calendario. */
export const COACH_RULES = [
  { id: 'no-two-hard', label: 'Mai due giorni duri di fila', detail: 'Almeno 48 h tra sedute con carico ≥ 60.' },
  { id: 'long-day', label: 'Un giorno lungo a settimana', detail: 'La seduta più lunga vale almeno il 30% del tempo settimanale.' },
  { id: 'ramp', label: 'Ramp massimo +10%', detail: 'Il carico settimanale non cresce più del 10% rispetto alla settimana prima.' },
  { id: 'rest-day', label: 'Almeno un giorno di riposo', detail: 'Un giorno senza sedute pianificate.' },
  { id: 'sleep', label: 'Sonno medio ≥ 7 h', detail: 'Con sonno sotto 7 h la qualità va spostata o ridotta.' },
  { id: 'protein', label: 'Proteine ≥ 1,6 g/kg', detail: 'Sotto questa soglia la massa magra non è protetta.' }
];

export function checkWeek({ events, activities, wellness, weightKg, proteinPerKg, hardThreshold = 60 }) {
  const evs = (Array.isArray(events) ? events.filter((e) => e && e.date) : []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const acts = (Array.isArray(activities) ? activities : []).filter(Boolean);
  const w = (Array.isArray(wellness) ? wellness : []).filter(Boolean);
  const findings = [];
  const days = evs.map((e) => e.date);

  for (let i = 1; i < evs.length; i++) {
    const prev = evs[i - 1];
    const cur = evs[i];
    const gap = Math.round((new Date(`${cur.date}T12:00:00`).getTime() - new Date(`${prev.date}T12:00:00`).getTime()) / 86400000);
    if (gap === 1 && (num(prev.load) || 0) >= hardThreshold && (num(cur.load) || 0) >= hardThreshold) {
      findings.push({ rule: 'no-two-hard', severity: 'high', message: `${prev.date} e ${cur.date} sono entrambi duri: sposta uno dei due.` });
    }
  }
  if (evs.length) {
    const weekMin = evs.reduce((s, e) => s + (num(e.movingMin) || 0), 0);
    const longest = Math.max(...evs.map((e) => num(e.movingMin) || 0));
    if (weekMin > 0 && longest / weekMin < 0.3) findings.push({ rule: 'long-day', severity: 'medium', message: 'Nessuna seduta lunga: la più lunga è sotto il 30% del volume settimanale.' });
    const busy = new Set(days);
    const weekdays = Array.from({ length: 7 }, (_, i) => addDays(evs[0].date, i));
    if (weekdays.every((d) => busy.has(d) && (evs.filter((e) => e.date === d).reduce((s, e) => s + (num(e.load) || 0), 0)) > 0)) {
      findings.push({ rule: 'rest-day', severity: 'medium', message: 'Sette giorni di fila con sedute: inserisci un giorno di riposo.' });
    }
  }
  const cutoff = addDays(iso(), -7);
  const recent = w.filter((x) => String(x.date) >= cutoff);
  const prevCut = addDays(iso(), -14);
  const prev = w.filter((x) => String(x.date) >= prevCut && String(x.date) < cutoff);
  const load = (rows) => (Array.isArray(activities) ? activities : []).filter((a) => a && rows.some((r) => String(r.date) === String(a.date))).reduce((s, a) => s + (num(a.load) || 0), 0);
  const thisLoad = load(recent);
  const lastLoad = load(prev);
  if (lastLoad > 0 && thisLoad / lastLoad > 1.1) findings.push({ rule: 'ramp', severity: 'high', message: `Carico +${Math.round((thisLoad / lastLoad - 1) * 100)}% sulla settimana prima: oltre il +10%.` });
  const sleeps = recent.map((x) => num(x.sleepHours)).filter((v) => v !== null && v > 0);
  if (sleeps.length >= 3) {
    const avg = sleeps.reduce((s, v) => s + v, 0) / sleeps.length;
    if (avg < 7) findings.push({ rule: 'sleep', severity: 'medium', message: `Sonno medio ${r1(avg)} h: sotto 7 h, riduci la qualità o sposta la seduta dura.` });
  }
  const ppk = num(proteinPerKg);
  if (ppk !== null && ppk < 1.6) findings.push({ rule: 'protein', severity: 'low', message: num(weightKg) > 0 ? `Proteine ${ppk} g/kg: alza almeno a 1,6 g/kg (${Math.round(num(weightKg) * 1.6)} g al giorno).` : `Proteine ${ppk} g/kg: alza almeno a 1,6 g/kg.` });
  return { findings, checked: evs.length, days, compiled: evs.length > 0 || acts.length > 0 };
}

/** Proposta di settimana: applica la regola violata e restituisce l'anteprima. */
export function proposeWeek({ events, findings, hardThreshold = 60, maxSessions = 6 }) {
  const evs = (Array.isArray(events) ? events : []).map((e) => ({ ...e })).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const changes = [];
  const problemRules = new Set((findings || []).map((f) => f.rule));
  if (problemRules.has('no-two-hard')) {
    for (let i = 1; i < evs.length; i++) {
      const prev = evs[i - 1];
      const cur = evs[i];
      const gap = Math.round((new Date(`${cur.date}T12:00:00`).getTime() - new Date(`${prev.date}T12:00:00`).getTime()) / 86400000);
      if (gap === 1 && (num(prev.load) || 0) >= hardThreshold && (num(cur.load) || 0) >= hardThreshold) {
        const from = cur.name;
        cur.name = 'Recupero Z1';
        cur.description = `Recupero Z1 (proposto: era «${from}» il giorno dopo ${prev.date}).`;
        cur.load = Math.round((num(cur.load) || 0) * 0.4);
        cur.movingMin = Math.round((num(cur.movingMin) || 60) * 0.6);
        changes.push({ date: cur.date, from, to: 'Recupero Z1', reason: 'Mai due giorni duri di fila' });
      }
    }
  }
  if (problemRules.has('rest-day') && evs.length > maxSessions) {
    const drop = evs.reduce((worst, e) => ((num(e.load) || 0) < (num(worst.load) || 0) && (num(e.load) || 0) > 0 ? e : worst), evs[0]);
    const from = drop.name;
    drop.name = 'Riposo';
    drop.description = 'Riposo proposto dalle regole del coach.';
    drop.load = 0;
    drop.movingMin = 0;
    changes.push({ date: drop.date, from, to: 'Riposo', reason: 'Serve un giorno di riposo' });
  }
  return { preview: evs, changes, source: 'regole del coach' };
}
