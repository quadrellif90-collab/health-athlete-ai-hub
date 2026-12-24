// Esporta il riepilogo mensile già mostrato nella pagina Mese: stessi valori,
// con escaping CSV e protezione dalle formule come gli altri report.

const SUMMARY_COLUMNS = [
  'record_type', 'month', 'period_start', 'period_end', 'planned_load', 'actual_load',
  'load_compliance_percent', 'planned_sessions', 'completed_sessions', 'sleep_hours', 'sleep_days',
  'hrv_ms', 'hrv_days', 'weight_kg', 'weight_date', 'weight_average_kg', 'weight_days',
  'nutrition_logged_days', 'nutrition_days', 'avg_kcal', 'protein_target_g', 'protein_target_days', 'avg_water_ml'
];
const WEEK_COLUMNS = ['record_type', 'week_start', 'week_end', 'planned_load', 'actual_load', 'load_compliance_percent', 'planned_sessions', 'completed_sessions'];
const SESSION_COLUMNS = ['record_type', 'date', 'name', 'sport', 'load', 'duration_min'];
const NOTE_COLUMNS = ['record_type', 'date', 'kind', 'label', 'note'];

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

function percentOrNull(value) {
  const amount = numberOrNull(value);
  return amount == null ? null : amount * 100;
}

export function monthReportCsv(data) {
  const summary = data?.summary || {};
  const recovery = data?.recovery || {};
  const sleep = recovery.sleepHours || {};
  const hrv = recovery.hrv || {};
  const weight = data?.weight || {};
  const latest = weight.latest || {};
  const nutrition = data?.nutrition || {};
  const lines = [SUMMARY_COLUMNS.join(',')];

  lines.push(csvRow([
    'riepilogo',
    data?.month ?? '',
    data?.from ?? '',
    data?.to ?? '',
    numberOrNull(summary.plannedLoad),
    numberOrNull(summary.actualLoad),
    percentOrNull(summary.compliance),
    numberOrNull(summary.plannedSessions),
    numberOrNull(summary.completedSessions),
    numberOrNull(sleep.average),
    numberOrNull(sleep.days),
    numberOrNull(hrv.average),
    numberOrNull(hrv.days),
    numberOrNull(latest.kg),
    latest.date ?? '',
    numberOrNull(weight.averageKg),
    numberOrNull(weight.days),
    numberOrNull(nutrition.loggedDays),
    numberOrNull(nutrition.of),
    numberOrNull(nutrition.avgKcal),
    numberOrNull(nutrition.proteinTarget),
    numberOrNull(nutrition.proteinDaysHit),
    numberOrNull(nutrition.avgWaterMl)
  ]));

  const weeks = Array.isArray(data?.weeks) ? data.weeks : [];
  if (weeks.length) {
    lines.push('', WEEK_COLUMNS.join(','));
    for (const week of weeks) {
      lines.push(csvRow([
        'settimana', week?.from ?? '', week?.to ?? '',
        numberOrNull(week?.plannedLoad), numberOrNull(week?.actualLoad), percentOrNull(week?.compliance),
        numberOrNull(week?.plannedSessions), numberOrNull(week?.completedSessions)
      ]));
    }
  }

  const hardest = Array.isArray(data?.hardest) ? data.hardest : [];
  if (hardest.length) {
    lines.push('', SESSION_COLUMNS.join(','));
    for (const session of hardest) {
      lines.push(csvRow([
        'seduta', session?.date ?? '', session?.name ?? '', session?.sport ?? '',
        numberOrNull(session?.load), numberOrNull(session?.movingMin)
      ]));
    }
  }

  const monthNote = data?.monthNote && typeof data.monthNote.text === 'string' && data.monthNote.text.trim()
    ? data.monthNote
    : null;
  const notes = Array.isArray(data?.notes) ? data.notes : [];
  if (monthNote || notes.length) {
    lines.push('', NOTE_COLUMNS.join(','));
    if (monthNote) {
      const savedDate = typeof monthNote.savedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(monthNote.savedAt)
        ? monthNote.savedAt.slice(0, 10)
        : '';
      lines.push(csvRow(['nota', savedDate, 'mese', '', monthNote.text.trim()]));
    }
    for (const note of notes) {
      const kind = note?.kind === 'week' ? 'settimana' : 'analisi';
      const label = note?.kind === 'week' ? '' : (note?.name ?? '');
      lines.push(csvRow(['nota', note?.date ?? '', kind, label, note?.text ?? '']));
    }
  }

  return lines.join('\n');
}
