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
