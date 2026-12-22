import { weekTagLabel } from './week-tags.mjs';

const COLUMNS = [
  'record_type',
  'period_start',
  'period_end',
  'session_date',
  'planned_name',
  'actual_name',
  'status',
  'planned_duration_min',
  'actual_duration_min',
  'planned_load',
  'actual_load',
  'load_compliance_percent'
];

const STATUS_LABELS = { done: 'fatto', partial: 'parziale', missed: 'mancato', longer: 'oltre' };

const TREND_COLUMNS = ['record_type', 'period_start', 'period_end', 'planned_load', 'actual_load'];
const AVERAGE_COLUMNS = [
  'record_type',
  'period_start',
  'period_end',
  'periods_compared',
  'planned_load_average',
  'actual_load_average',
  'planned_load_delta',
  'planned_load_percent',
  'actual_load_delta',
  'actual_load_percent'
];

function numberOrNull(value) {
  return value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value);
}

function csvCell(value) {
  if (value == null) return '""';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '""';
  const text = String(value);
  const safe = /^[\s]*[=+@-]/u.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

function csvRow(values) {
  return values.map(csvCell).join(',');
}

/** Carico dei quattro periodi del riepilogo settimanale, con il confronto con la media. */
function trendSection(trend) {
  const periods = Array.isArray(trend?.periods) ? trend.periods : [];
  if (!trend?.hasData || !periods.length) return [];
  const selected = periods[periods.length - 1];
  const average = trend.average || {};
  const lines = ['', TREND_COLUMNS.join(',')];

  for (const period of periods) {
    lines.push(csvRow([
      period.selected ? 'selezionato' : 'periodo',
      period.from ?? '',
      period.to ?? '',
      numberOrNull(period.plannedLoad),
      numberOrNull(period.actualLoad)
    ]));
  }

  if (average.available) {
    lines.push('', AVERAGE_COLUMNS.join(','));
    lines.push(csvRow([
      'confronto media',
      selected?.from ?? '',
      selected?.to ?? '',
      numberOrNull(average.periods),
      numberOrNull(average.plannedLoad),
      numberOrNull(average.actualLoad),
      numberOrNull(average.plannedDelta),
      numberOrNull(average.plannedPercent),
      numberOrNull(average.actualDelta),
      numberOrNull(average.actualPercent)
    ]));
  }

  return lines;
}

/** Esporta il periodo selezionato; la settimana precedente entra solo nella sezione del carico. */
export function weeklyReportCsv(week, trend, metadata = {}) {
  const comparison = week?.comparison || {};
  const rows = Array.isArray(comparison.rows) ? comparison.rows : [];
  const unplanned = Array.isArray(comparison.unplanned) ? comparison.unplanned : [];
  const compliance = numberOrNull(comparison.compliance);
  const compliancePercent = compliance == null ? null : compliance * 100;
  const periodStart = week?.from ?? '';
  const periodEnd = week?.to ?? '';
  const lines = [COLUMNS.join(',')];

  lines.push(csvRow([
    'riepilogo', periodStart, periodEnd, '', 'Totale periodo', '', '', '', '',
    numberOrNull(comparison.plannedLoad), numberOrNull(comparison.actualLoad), compliancePercent
  ]));

  for (const row of rows) {
    if (!row?.planned) continue;
    const planned = row.planned;
    const actual = row.actual || null;
    lines.push(csvRow([
      'pianificata', periodStart, periodEnd, row.date ?? '', planned.name ?? '', actual?.name ?? '',
      STATUS_LABELS[row.status] || row.status || (actual ? 'fatto' : 'mancato'),
      numberOrNull(planned.minutes), numberOrNull(actual?.minutes ?? actual?.movingMin),
      numberOrNull(planned.load), numberOrNull(actual?.load), compliancePercent
    ]));
  }

  for (const activity of unplanned) {
    lines.push(csvRow([
      'non pianificata', periodStart, periodEnd, activity?.date ?? '', '', activity?.name ?? '',
      'non pianificata', null, numberOrNull(activity?.movingMin ?? activity?.minutes),
      null, numberOrNull(activity?.load), compliancePercent
    ]));
  }

  const tag = weekTagLabel(metadata.tag);
  const note = typeof metadata.note === 'string' ? metadata.note : '';
  const metadataLines = [];
  if (tag || note.trim()) {
    metadataLines.push('', 'record_type,period_start,period_end,value');
    if (tag) metadataLines.push(csvRow(['etichetta settimana', periodStart, periodEnd, tag]));
    if (note.trim()) metadataLines.push(csvRow(['nota settimana', periodStart, periodEnd, note]));
  }

  return [...lines, ...metadataLines, ...trendSection(trend)].join('\n');
}



/** Esporta tutti i periodi dell'archivio senza includere il contenuto delle note. */
export function weekArchiveCsv(weeks) {
  const lines = ['period_start,period_end,planned_load,actual_load,load_compliance_percent,tag,saved_note'];
  const periods = Array.isArray(weeks) ? weeks : [];

  for (const week of periods) {
    const comparison = week?.comparison || {};
    const compliance = numberOrNull(comparison.compliance);
    lines.push(csvRow([
      week?.from ?? '',
      week?.to ?? '',
      numberOrNull(comparison.plannedLoad),
      numberOrNull(comparison.actualLoad),
      compliance == null ? null : compliance * 100,
      weekTagLabel(week?.tag),
      typeof week?.note === 'string' && week.note.trim() ? 'yes' : 'no'
    ]));
  }

  return lines.join('\n');
}



const WEEK_COMPARISON_COLUMNS = [
  'period',
  'period_start',
  'period_end',
  'planned_sessions',
  'completed_sessions',
  'planned_load',
  'actual_load',
  'load_compliance_percent',
  'saved_note'
];

/** Esporta i dati già mostrati nel confronto tra due periodi, note incluse. */
export function weekComparisonCsv(periods) {
  const rows = Array.isArray(periods) ? periods : [];
  const lines = [WEEK_COMPARISON_COLUMNS.join(',')];

  for (const period of rows) {
    const data = period?.data || {};
    const summary = period?.summary || {};
    const compliance = numberOrNull(summary.compliance);
    lines.push(csvRow([
      period?.title ?? '',
      data.from ?? '',
      data.to ?? '',
      numberOrNull(summary.plannedSessions),
      numberOrNull(summary.completedSessions),
      numberOrNull(summary.plannedLoad),
      numberOrNull(summary.actualLoad),
      compliance == null ? null : compliance * 100,
      typeof data.note === 'string' && data.note.trim() ? data.note : ''
    ]));
  }

  return lines.join('\n');
}



/** Esporta date, etichette e note di tutti i periodi caricati nell'archivio. */
export function weekArchiveNotesCsv(weeks) {
  const periods = Array.isArray(weeks) ? weeks : [];
  const lines = ['period_start,period_end,tag,note'];

  for (const week of periods) {
    const note = typeof week?.note === 'string' && week.note.trim() ? week.note : '';
    lines.push(csvRow([
      week?.from ?? '',
      week?.to ?? '',
      weekTagLabel(week?.tag),
      note
    ]));
  }

  return lines.join('\n');
}
