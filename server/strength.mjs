// Forza: registro serie, volume, progressione e libreria esercizi.
// I set letti da Garmin via MCP arrivano già normalizzati; qui si aggrega e si legge la tendenza.

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const r1 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null);

export const EXERCISES = [
  { id: 'squat', name: 'Squat', group: 'gambe' },
  { id: 'deadlift', name: 'Stacco da terra', group: 'posteriore' },
  { id: 'lunge', name: 'Affondi', group: 'gambe' },
  { id: 'hipthrust', name: 'Hip thrust', group: 'glutei' },
  { id: 'stepup', name: 'Step up', group: 'gambe' },
  { id: 'calfraise', name: 'Calf raise', group: 'polpacci' },
  { id: 'bench', name: 'Panca piana', group: 'spinta' },
  { id: 'row', name: 'Rematore', group: 'tirata' },
  { id: 'pullup', name: 'Trazioni', group: 'tirata' },
  { id: 'ohp', name: 'Military press', group: 'spinta' },
  { id: 'plank', name: 'Plank', group: 'core' },
  { id: 'sideplank', name: 'Plank laterale', group: 'core' },
  { id: 'deadbug', name: 'Dead bug', group: 'core' },
  { id: 'nordic', name: 'Nordic hamstring', group: 'posteriore' }
];

/** Serie normalizzata: esercizio, ripetizioni, carico, RPE. */
export function normalizeSet(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const reps = num(raw.reps);
  const loadKg = num(raw.loadKg);
  const seconds = num(raw.seconds);
  if (reps === null && seconds === null) return null;
  return {
    exercise: String(raw.exercise || '').slice(0, 60) || 'Esercizio',
    sets: Math.max(1, Math.min(20, Math.round(num(raw.sets) || 1))),
    reps: reps !== null ? Math.max(1, Math.min(200, Math.round(reps))) : null,
    loadKg: loadKg !== null ? Math.max(0, loadKg) : null,
    seconds: seconds !== null ? Math.max(1, seconds) : null,
    rpe: num(raw.rpe) !== null ? Math.max(1, Math.min(10, num(raw.rpe))) : null,
    note: raw.note ? String(raw.note).slice(0, 120) : null
  };
}

/** Volume (kg sollevati) e serie per esercizio in una sessione. */
export function sessionVolume(sets) {
  let volume = 0;
  let totalSets = 0;
  const byExercise = new Map();
  for (const s of Array.isArray(sets) ? sets : []) {
    const setVolume = (s.loadKg || 0) * (s.reps || 0) * (s.sets || 1);
    volume += setVolume;
    totalSets += s.sets || 1;
    const cur = byExercise.get(s.exercise) || { exercise: s.exercise, sets: 0, volume: 0, bestLoad: 0 };
    cur.sets += s.sets || 1;
    cur.volume += setVolume;
    cur.bestLoad = Math.max(cur.bestLoad, s.loadKg || 0);
    byExercise.set(s.exercise, cur);
  }
  return { volume: Math.round(volume), sets: totalSets, byExercise: [...byExercise.values()].map((x) => ({ ...x, volume: Math.round(x.volume) })) };
}

/** Progressione: volume e carico massimo per settimana, con e1RM (Epley). */
export function strengthProgression(sessions) {
  const list = (Array.isArray(sessions) ? sessions : []).filter((s) => s && s.date).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const weeks = new Map();
  const best = new Map();
  for (const s of list) {
    const d = new Date(`${s.date}T12:00:00`);
    const monday = new Date(d);
    monday.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const key = monday.toISOString().slice(0, 10);
    const v = sessionVolume(s.sets || []);
    const row = weeks.get(key) || { week: key, sessions: 0, volume: 0, sets: 0 };
    row.sessions += 1;
    row.volume += v.volume;
    row.sets += v.sets;
    weeks.set(key, row);
    for (const set of s.sets || []) {
      if (!set.exercise || !set.loadKg || !set.reps) continue;
      const e1rm = set.loadKg * (1 + set.reps / 30);
      const cur = best.get(set.exercise);
      if (!cur || e1rm > cur.e1rm) best.set(set.exercise, { exercise: set.exercise, e1rm: r1(e1rm), loadKg: set.loadKg, reps: set.reps, date: s.date });
    }
  }
  const rows = [...weeks.values()].sort((a, b) => a.week.localeCompare(b.week));
  const last = rows[rows.length - 1] || null;
  const prev = rows[rows.length - 2] || null;
  return {
    weeks: rows,
    records: [...best.values()].sort((a, b) => b.e1rm - a.e1rm),
    trend: last && prev && prev.volume ? r1((last.volume / prev.volume - 1) * 100) : null,
    source: 'registro serie'
  };
}
