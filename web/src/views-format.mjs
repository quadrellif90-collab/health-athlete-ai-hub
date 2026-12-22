// Formattazione pura estratta da views-extra.tsx (P2-01): numeri, date,
// etichette, target e CSV di confronto. Nessun DOM, nessun I/O.

export const pad = (n) => String(n).padStart(2, '0');
export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const fmt = (v, digits = 0) => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? '—' : new Intl.NumberFormat('it-IT', { maximumFractionDigits: digits }).format(Number(v));
export const dateIt = (s) => { try { return new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${s}T12:00:00`)); } catch { return s; } };
export const fullDateIt = (s) => { try { return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${s}T12:00:00`)); } catch { return s || '—'; } };
export function archivePeriodLabel(from, to) {
  try {
    const dayMonth = (value) => new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short' }).format(new Date(`${value}T12:00:00`));
    const sameYear = from.slice(0, 4) === to.slice(0, 4);
    return `${dayMonth(from)}${sameYear ? '' : ` ${from.slice(0, 4)}`} – ${dayMonth(to)} ${to.slice(0, 4)}`;
  } catch { return `${from || '—'} – ${to || '—'}`; }
}
export const clock = (sec) => { const s = Math.round(Number(sec) || 0); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const r = s % 60; return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`; };
export const categoryLabel = (value) => ({ WORKOUT: 'Allenamento', RACE_A: 'Gara A', RACE_B: 'Gara B', RACE_C: 'Gara C', SICK: 'Malattia', INJURED: 'Infortunio', HOLIDAY: 'Ferie', NOTE: 'Nota' })[String(value || '').toUpperCase()] || String(value || 'Allenamento');
export const sportTypeLabel = (value) => ({ Ride: 'Bici', Run: 'Corsa', Swim: 'Nuoto', WeightTraining: 'Forza' })[String(value || '')] || String(value || '');
export function workoutTargetText(target) {
  if (!target?.kind) return 'Nessun target';
  const from = target.from;
  const to = target.to;
  const range = from != null && to != null && Number(from) !== Number(to) ? `${from}–${to}` : from ?? to ?? '—';
  if (target.kind === 'power') return `${range}% FTP`;
  if (target.kind === 'hr') return `${range}% LTHR`;
  if (target.kind === 'pace') return `${from != null ? clock(from) : '—'}${to != null && Number(to) !== Number(from) ? `–${clock(to)}` : ''}/km`;
  if (target.kind === 'rpe') return `RPE ${range}`;
  return 'Nessun target';
}
export function comparisonMeasure(label, value, unit, delta, digits = 0) {
  if (value == null) return `${label}: —`;
  const difference = delta == null ? '' : ` (Δ ${Number(delta) > 0 ? '+' : ''}${fmt(delta, digits)} ${unit} vs target)`;
  return `${label}: ${fmt(value, digits)} ${unit}${difference}`;
}
export function comparisonPace(value, delta) {
  if (value == null) return 'Passo: —';
  const difference = delta == null ? '' : ` (Δ ${Number(delta) > 0 ? '+' : ''}${fmt(delta)} s/km vs target)`;
  return `Passo: ${clock(value)}/km${difference}`;
}
export function comparisonOptional(label, value, unit, digits = 0) {
  return value == null ? `${label}: non disponibile` : `${label}: ${fmt(value, digits)} ${unit}`;
}
export const csvCell = (value) => {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
/** CSV del confronto a intervalli: solo valori già calcolati e mostrati nel dettaglio. */
export function comparisonCsv(session, options = {}) {
  const comparison = session?.stepComparison;
  const intervals = comparison?.intervals || [];
  const units = comparison?.units || {};
  const lines = [
    `# Attività: ${session?.date || ''} · ${session?.name || ''}`,
    `# Workout: ${comparison?.workoutName || ''}`,
    `# Piano: ${comparison?.source?.planned || 'workout pianificato'} · Misure: ${comparison?.source?.actual || 'stream Intervals'}`,
    `# Deriva aerobica (%): ${comparison?.decoupling?.pct ?? ''}`
  ];
  if (options.includeIntervals === false) {
    const summary = comparison?.workSummary || null;
    lines.push(['riepilogo', 'valore'].join(','));
    if (summary) {
      lines.push(['tempo_lavoro_sec', summary.workTimeSec ?? ''].map(csvCell).join(','));
      lines.push(['intervalli_con_registrazione', summary.workCount ?? ''].map(csvCell).join(','));
      lines.push(['potenza_media_W', summary.avgPower ?? ''].map(csvCell).join(','));
      lines.push(['fc_media_bpm', summary.avgHr ?? ''].map(csvCell).join(','));
      lines.push(['passo_medio_s_km', summary.avgPaceSecPerKm ?? ''].map(csvCell).join(','));
      lines.push(['deriva_pct', summary.decoupling?.pct ?? ''].map(csvCell).join(','));
    } else {
      lines.push(['riepilogo seduta', 'non disponibile'].map(csvCell).join(','));
    }
  } else {
    lines.push(['indice', 'tipo', 'etichetta', 'durata_sec', 'copertura_pct', 'stato', 'target', 'potenza_W', 'passo_s_km', 'fc_bpm', 'cadenza', 'velocita_km_h', 'delta_potenza_W', 'delta_passo_s_km', 'delta_fc_bpm'].join(','));
    for (const step of intervals) {
      const actual = step.actual || {};
      const diff = step.differences || {};
      lines.push([
        step.index, step.kind, step.label, step.durationSec, step.coveragePct, step.status,
        workoutTargetText(step.target),
        actual.avgPower ?? '', actual.avgPaceSecPerKm ?? '', actual.avgHr ?? '',
        actual.avgCadence ?? '', actual.avgSpeedKmh ?? '',
        diff.powerW ?? '', diff.paceSecPerKm ?? '', diff.hrBpm ?? ''
      ].map(csvCell).join(','));
    }
  }
  lines.push(`# Unità cadenza: ${units.cadence || 'rpm'} · velocità: ${units.speed || 'km/h'}`);
  return lines.join('\n');
}
