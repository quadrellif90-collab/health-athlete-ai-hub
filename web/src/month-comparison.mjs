// Confronto del mese con il precedente: differenze assolute e percentuali
// calcolate solo tra valori registrati in entrambi i mesi, mai stimati.

const METRICS = [
  { key: 'actualLoad', label: 'Carico svolto', unit: '', digits: 0, read: (m) => m?.summary?.actualLoad },
  { key: 'completedSessions', label: 'Sessioni completate', unit: '', digits: 0, read: (m) => m?.summary?.completedSessions },
  { key: 'compliance', label: 'Aderenza', unit: '%', digits: 0, read: (m) => { const v = numeric(m?.summary?.compliance); return v === null ? null : v * 100; } },
  { key: 'sleepHours', label: 'Sonno medio', unit: 'h', digits: 1, read: (m) => m?.recovery?.sleepHours?.average },
  { key: 'hrv', label: 'HRV media', unit: 'ms', digits: 1, read: (m) => m?.recovery?.hrv?.average },
  { key: 'weightKg', label: 'Peso medio', unit: 'kg', digits: 1, read: (m) => m?.weight?.averageKg },
  { key: 'diaryDays', label: 'Giorni di diario', unit: '', digits: 0, read: (m) => numeric(m?.nutrition?.of) > 0 ? numeric(m?.nutrition?.loggedDays) : null }
];

function numeric(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

/** Righe di confronto tra il mese corrente e il precedente; null dove manca uno dei due valori. */
export function monthComparison(current, previous) {
  const rows = METRICS.map((metric) => {
    const currentValue = numeric(metric.read(current));
    const previousValue = numeric(metric.read(previous));
    const both = currentValue !== null && previousValue !== null;
    const delta = both ? currentValue - previousValue : null;
    return {
      key: metric.key,
      label: metric.label,
      unit: metric.unit,
      digits: metric.digits,
      currentValue,
      previousValue,
      delta,
      percentChange: both && previousValue !== 0 ? (delta / previousValue) * 100 : null
    };
  });
  return { available: Boolean(current && previous), rows };
}

function sportName(value) {
  const sport = typeof value === 'string' ? value.trim() : '';
  return sport ? sport.slice(0, 40) : 'Altro';
}

function sportLoadMap(month) {
  const groups = new Map();
  for (const row of Array.isArray(month?.sportLoad) ? month.sportLoad : []) {
    if (!row || typeof row !== 'object') continue;
    const sport = sportName(row.sport);
    const planned = numeric(row.plannedLoad);
    const actual = numeric(row.actualLoad);
    const existing = groups.get(sport);
    if (!existing) {
      groups.set(sport, { sport, plannedLoad: planned, actualLoad: actual });
      continue;
    }
    existing.plannedLoad = existing.plannedLoad === null || planned === null ? null : existing.plannedLoad + planned;
    existing.actualLoad = existing.actualLoad === null || actual === null ? null : existing.actualLoad + actual;
  }
  return groups;
}

function sportDelta(currentValue, previousValue) {
  return currentValue === null || previousValue === null ? null : currentValue - previousValue;
}

/**
 * Confronto del carico pianificato e svolto per sport tra il mese selezionato
 * e il precedente, usando i carichi per sport già calcolati dal server.
 * Sport senza etichetta raggruppati in «Altro»; differenza solo se il carico
 * esiste in entrambi i mesi, altrimenti null (mai valori inventati).
 */
export function monthSportComparison(current, previous) {
  const currentGroups = sportLoadMap(current);
  const previousGroups = sportLoadMap(previous);
  const sports = [...new Set([...currentGroups.keys(), ...previousGroups.keys()])];
  const rows = sports.map((sport) => {
    const cur = currentGroups.get(sport) || { sport, plannedLoad: null, actualLoad: null };
    const prev = previousGroups.get(sport) || { sport, plannedLoad: null, actualLoad: null };
    return {
      sport,
      current: { plannedLoad: cur.plannedLoad, actualLoad: cur.actualLoad },
      previous: { plannedLoad: prev.plannedLoad, actualLoad: prev.actualLoad },
      plannedDelta: sportDelta(cur.plannedLoad, prev.plannedLoad),
      actualDelta: sportDelta(cur.actualLoad, prev.actualLoad)
    };
  }).sort((a, b) => (b.current.actualLoad ?? -1) - (a.current.actualLoad ?? -1)
    || (b.previous.actualLoad ?? -1) - (a.previous.actualLoad ?? -1)
    || a.sport.localeCompare(b.sport, 'it'));
  return { available: Boolean(current && previous), rows };
}
