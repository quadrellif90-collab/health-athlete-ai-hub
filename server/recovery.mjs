// Recupero: check-in soggettivo giornaliero (fatica, indolenzimento, stress, umore)
// e tendenze 7/28/42 giorni per sonno, HRV e FC a riposo.
// Ogni valore dichiara la propria fonte: misurato, manuale, stima o dato di esempio.

const ISODATE = /^\d{4}-\d{2}-\d{2}$/;
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const round = (v, digits = 1) => {
  const p = 10 ** digits;
  return Math.round(v * p) / p;
};
const addDays = (s, n) => {
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
};
const todayIso = () => new Date().toISOString().slice(0, 10);

export const SCALE = { min: 1, max: 5 };
export const SUBJECTIVE = [
  { key: 'fatigue', label: 'Fatica', options: ['Fresco', 'Leggero', 'Medio', 'Molto', 'Distrutto'] },
  { key: 'soreness', label: 'Indolenzimento', options: ['Nessuno', 'Leggero', 'Medio', 'Forte', 'Molto forte'] },
  { key: 'stress', label: 'Stress', options: ['Calmo', 'Basso', 'Medio', 'Alto', 'Molto alto'] },
  { key: 'mood', label: 'Umore', options: ['Basso', 'Così così', 'Buono', 'Ottimo', 'Eccellente'] }
];
export const WINDOWS = [7, 28, 42];
export const METRICS = [
  { key: 'sleepHours', label: 'Sonno', unit: 'h', digits: 1 },
  { key: 'hrv', label: 'HRV', unit: 'ms', digits: 0 },
  { key: 'restingHr', label: 'FC a riposo', unit: 'bpm', digits: 0 }
];

export const SOURCE_LABELS = {
  measured: 'misurato',
  manual: 'manuale',
  estimate: 'stima',
  demo: 'dato di esempio',
  unknown: 'fonte non indicata',
  mixed: 'fonti miste',
  none: 'nessun dato'
};

/** Classifica la fonte dichiarata da una riga di wellness. */
export function sourceKind(source) {
  const s = String(source ?? '').trim().toLowerCase();
  if (!s) return 'unknown';
  if (s.includes('stima') || s.includes('estimate') || s.includes('calcolat')) return 'estimate';
  if (s.includes('demo')) return 'demo';
  if (['manuale', 'manual', 'checkin', 'check-in', 'utente', 'user'].some((k) => s.includes(k))) return 'manual';
  if (['intervals', 'garmin', 'wahoo', 'oura', 'whoop', 'polar', 'withings', 'fitbit', 'device', 'apple', 'health'].some((k) => s.includes(k))) return 'measured';
  return 'unknown';
}

const MAX_CHECKIN_DAYS = 400;

/** Valida il check-in soggettivo del giorno. Almeno una voce, valori interi 1..5. */
export function validateCheckin(input, today = todayIso()) {
  const errors = [];
  const rawDate = String(input?.date ?? '').trim();
  const date = rawDate || today;
  if (!ISODATE.test(date)) errors.push('Data del check-in non valida.');
  else if (date > today) errors.push('Non puoi registrare un check-in nel futuro.');
  const value = { date, source: 'manuale' };
  let filled = 0;
  for (const { key, label } of SUBJECTIVE) {
    const raw = input?.[key];
    if (raw === null || raw === undefined || raw === '') { value[key] = null; continue; }
    const n = num(raw);
    if (n === null || !Number.isInteger(n) || n < SCALE.min || n > SCALE.max) {
      errors.push(`${label}: serve un numero intero da ${SCALE.min} a ${SCALE.max}.`);
      continue;
    }
    value[key] = n;
    filled += 1;
  }
  if (!filled) errors.push('Compila almeno una voce del check-in.');
  if (errors.length) return { ok: false, errors, value: null };
  return { ok: true, errors: [], value };
}

/** Inserisce o aggiorna il check-in di una data, senza duplicati. */
export function upsertCheckin(list, value, updatedAt = new Date().toISOString()) {
  const current = (Array.isArray(list) ? list : []).filter((c) => c && typeof c === 'object' && ISODATE.test(String(c.date || '')));
  const entry = { ...value, updatedAt };
  const next = current.filter((c) => c.date !== value.date).concat(entry);
  next.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return next.slice(-MAX_CHECKIN_DAYS);
}

/** Ultimo check-in fino a una data (default: tutti). */
export function latestCheckin(checkins, asOf) {
  const rows = (Array.isArray(checkins) ? checkins : [])
    .filter((c) => c && typeof c === 'object' && ISODATE.test(String(c.date || '')))
    .filter((c) => !asOf || String(c.date) <= asOf)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return rows[rows.length - 1] || null;
}

function describeSourceLabel(sources) {
  if (!sources.length) return SOURCE_LABELS.none;
  return sources.map(({ kind, label, n, providers }) => {
    const providerList = kind === 'measured' && providers.length ? ` [${providers.join(', ')}]` : '';
    return `${label} (${n})${providerList}`;
  }).join(' + ');
}

/**
 * Medie 7/28/42 giorni di sonno, HRV e FC a riposo.
 * Ogni finestra indica quanti giorni hanno un valore e da quale fonte arrivano.
 */
export function recoveryTrends(wellness = [], options = {}) {
  const asOf = ISODATE.test(String(options.asOf || '')) ? String(options.asOf) : todayIso();
  const rows = (Array.isArray(wellness) ? wellness : [])
    .map((w) => ({
      ...w,
      date: String(w?.date || '').slice(0, 10),
      source: String(w?.source || '').trim().toLowerCase()
    }))
    .filter((w) => ISODATE.test(w.date));

  const metrics = {};
  for (const metric of METRICS) {
    const windows = {};
    for (const days of WINDOWS) {
      const from = addDays(asOf, -(days - 1));
      const used = rows.filter((r) => r.date >= from && r.date <= asOf && num(r[metric.key]) !== null);
      const values = used.map((r) => Number(r[metric.key]));
      const byKind = new Map();
      used.forEach((r) => {
        const kind = r.estimated === true ? 'estimate' : sourceKind(r.source);
        const entry = byKind.get(kind) || { n: 0, providers: new Set() };
        entry.n += 1;
        if (r.source) entry.providers.add(r.source);
        byKind.set(kind, entry);
      });
      const sources = [...byKind.entries()].map(([kind, entry]) => ({
        kind,
        label: SOURCE_LABELS[kind] || kind,
        n: entry.n,
        providers: [...entry.providers].sort()
      }));
      windows[days] = {
        avg: values.length ? round(values.reduce((s, x) => s + x, 0) / values.length, metric.digits) : null,
        n: values.length,
        days,
        from,
        to: asOf,
        sources,
        sourceLabel: describeSourceLabel(sources)
      };
    }
    metrics[metric.key] = { key: metric.key, label: metric.label, unit: metric.unit, digits: metric.digits, windows };
  }
  return {
    asOf,
    windows: WINDOWS,
    metrics,
    note: 'Medie sui giorni con un valore disponibile; ogni cella indica la fonte (misurato, manuale, stima o dato di esempio). I valori stimati sono marcati come stime.'
  };
}

/** Medie soggettive su una finestra (default 7 giorni), per il contesto del coach. */
export function subjectiveTrend(checkins = [], asOf = todayIso(), days = 7) {
  const from = addDays(asOf, -(days - 1));
  const rows = (Array.isArray(checkins) ? checkins : []).filter((c) => c && ISODATE.test(String(c.date || '')) && c.date >= from && c.date <= asOf);
  const out = { days, n: rows.length };
  for (const { key } of SUBJECTIVE) {
    const vals = rows.map((r) => num(r[key])).filter((v) => v !== null);
    out[key] = vals.length ? round(vals.reduce((s, x) => s + x, 0) / vals.length, 1) : null;
  }
  return out;
}
