// Riepiloghi settimanali puri (roadmap 74–76/76): carico per sport,
// obiettivo settimanale di sessioni e recupero del periodo.
// Solo valori reali già presenti: carico o misura mancanti = non disponibili,
// mai stimati o sostituiti da zero.

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const round1 = (v) => Math.round(v * 10) / 10;

const TYPE_LABELS = {
  ride: 'Bici', virtualride: 'Bici', gravelride: 'Bici', mountainbikeride: 'Bici',
  run: 'Corsa', virtualrun: 'Corsa', trailrun: 'Corsa',
  swim: 'Nuoto', openwaterswim: 'Nuoto',
  weighttraining: 'Forza', workout: 'Forza', strength: 'Forza',
  walk: 'Cammino', hike: 'Cammino'
};

/** Etichetta sport di una riga pianificata/svolta; senza etichetta = «Altro». */
export function sportLabel(item) {
  const group = typeof item?.sportGroup === 'string' ? item.sportGroup.trim() : '';
  if (group) return group.slice(0, 40);
  const type = typeof item?.type === 'string' ? item.type.trim() : '';
  if (!type) return 'Altro';
  return TYPE_LABELS[type.toLowerCase().replace(/[^a-z]/g, '')] || type.slice(0, 40);
}

/**
 * Carico pianificato/svolto raggruppato per sport, dalle righe del confronto
 * piano/fatto e dalle attività non pianificate. Se anche un solo carico del
 * gruppo manca, il totale del gruppo è non disponibile (null) e il conteggio
 * dei mancanti resta dichiarato in plannedMissing/actualMissing.
 */
export function weekSportLoad(comparison) {
  const rows = Array.isArray(comparison?.rows) ? comparison.rows : null;
  const unplanned = Array.isArray(comparison?.unplanned) ? comparison.unplanned : null;
  if (!rows && !unplanned) return null;
  const groups = new Map();
  const groupFor = (item) => {
    const sport = sportLabel(item);
    if (!groups.has(sport)) {
      groups.set(sport, {
        sport, plannedSessions: 0, completedSessions: 0,
        plannedLoad: 0, actualLoad: 0, plannedMissing: 0, actualMissing: 0
      });
    }
    return groups.get(sport);
  };
  const addLoad = (group, kind, value) => {
    const load = num(value);
    if (load === null) group[`${kind}Missing`] += 1;
    else group[`${kind}Load`] += load;
  };
  for (const row of rows || []) {
    if (row?.planned) {
      const group = groupFor(row.planned);
      group.plannedSessions += 1;
      addLoad(group, 'planned', row.planned.load);
    }
    if (row?.actual) {
      const group = groupFor(row.actual);
      group.completedSessions += 1;
      addLoad(group, 'actual', row.actual.load);
    }
  }
  for (const activity of unplanned || []) {
    if (!activity) continue;
    const group = groupFor(activity);
    group.completedSessions += 1;
    addLoad(group, 'actual', activity.load);
  }
  return [...groups.values()]
    .map((group) => ({
      sport: group.sport,
      plannedSessions: group.plannedSessions,
      completedSessions: group.completedSessions,
      plannedLoad: group.plannedMissing ? null : Math.round(group.plannedLoad),
      actualLoad: group.actualMissing ? null : Math.round(group.actualLoad),
      plannedMissing: group.plannedMissing,
      actualMissing: group.actualMissing
    }))
    .sort((a, b) => (b.actualLoad ?? -1) - (a.actualLoad ?? -1)
      || (b.plannedLoad ?? -1) - (a.plannedLoad ?? -1)
      || a.sport.localeCompare(b.sport, 'it'));
}

/** Sessioni completate del periodo (abbinate + senza piano); null se ignote. */
export function completedSessions(comparison) {
  const rows = Array.isArray(comparison?.rows) ? comparison.rows : null;
  const unplanned = Array.isArray(comparison?.unplanned) ? comparison.unplanned : null;
  if (!rows || !unplanned) return null;
  return rows.filter((row) => row?.actual).length + unplanned.length;
}

const WEEKLY_SESSION_GOAL_MAX = 21;

/** Obiettivo settimanale di sessioni: intero 1–21, altrimenti nessun obiettivo. */
export function normalizeWeeklySessionGoal(value) {
  if (value === null || value === undefined || value === '') return null;
  const goal = Number(value);
  if (!Number.isInteger(goal) || goal < 1 || goal > WEEKLY_SESSION_GOAL_MAX) return null;
  return goal;
}

/** Progresso reale verso l'obiettivo; null senza obiettivo o senza conteggio. */
export function sessionGoalProgress(comparison, goalValue) {
  const goal = normalizeWeeklySessionGoal(goalValue);
  if (goal === null) return null;
  const completed = completedSessions(comparison);
  if (completed === null) return { goal, completed: null, remaining: null, percent: null, reached: null };
  return {
    goal,
    completed,
    remaining: Math.max(0, goal - completed),
    percent: Math.round((completed / goal) * 100),
    reached: completed >= goal
  };
}

function fieldSource(row, field) {
  const owner = row?.fieldsSource?.[field];
  const source = typeof owner === 'string' && owner.trim() ? owner.trim()
    : typeof row?.source === 'string' && row.source.trim() ? row.source.trim() : null;
  return source;
}

function measureSummary(rows, field) {
  const values = [];
  const sources = new Set();
  for (const row of rows) {
    const value = num(row?.[field]);
    if (value === null || value <= 0) continue;
    values.push(value);
    sources.add(fieldSource(row, field) || 'fonte non dichiarata');
  }
  if (!values.length) return { average: null, days: 0, sources: [] };
  return {
    average: round1(values.reduce((sum, value) => sum + value, 0) / values.length),
    days: values.length,
    sources: [...sources].sort()
  };
}

/**
 * Recupero registrato nel periodo: durata sonno e HRV medi sui soli giorni
 * con misura presente, con fonte per misura. Nessuna stima dei giorni mancanti.
 */
export function recoverySummary(wellness, from, to) {
  const byDate = new Map();
  for (const row of Array.isArray(wellness) ? wellness : []) {
    const date = String(row?.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < from || date > to) continue;
    byDate.set(date, row);
  }
  const rows = [...byDate.values()];
  return {
    sleepHours: measureSummary(rows, 'sleepHours'),
    hrv: measureSummary(rows, 'hrv')
  };
}
