// Ripristino note ed etichette dal backup: validazione e normalizzazione del
// payload inviato con il PUT dello stato, con le stesse regole del client
// (web/src/backup.mjs, test di parità in tests/backup.test.mjs).

import { normalizeAnalysisActivityId, normalizeAnalysisNote } from './analysis-notes.mjs';
import { normalizeWeekPeriodStart, normalizeWeekNote } from './week-notes.mjs';
import { normalizeWeekTag } from './week-tags.mjs';

export const MAX_BACKUP_NOTE_ENTRIES = 1000;

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function fail(error) {
  return { ok: false, error };
}

function normalizeMap(value, rules) {
  if (!isPlainObject(value)) return fail(`Backup non valido: ${rules.field} deve essere un oggetto.`);
  const entries = Object.entries(value);
  if (entries.length > MAX_BACKUP_NOTE_ENTRIES) {
    return fail(`Backup non valido: troppe voci in ${rules.field} (massimo ${MAX_BACKUP_NOTE_ENTRIES}).`);
  }
  const out = {};
  for (const [key, raw] of entries) {
    const normalizedKey = rules.key(key);
    if (!normalizedKey) return fail(rules.keyError);
    const normalizedValue = rules.value(raw);
    if (!normalizedValue) return fail(rules.valueError);
    out[normalizedKey] = normalizedValue;
  }
  return { ok: true, entries: Object.entries(out) };
}

/**
 * Payload `{ analysisNotes?, weekNotes?, weekTags? }` → payload normalizzato
 * (solo categorie con voci) e conteggi; errori in italiano.
 */
export function normalizeBackupNotesPayload(input) {
  if (!isPlainObject(input)) return fail('Backup non valido: note ed etichette devono essere in un oggetto.');
  const payload = {};
  const counts = { analysisNotes: 0, weekNotes: 0, weekTags: 0, total: 0 };
  if ('analysisNotes' in input) {
    const parsed = normalizeMap(input.analysisNotes, {
      field: 'analysisNotes',
      key: normalizeAnalysisActivityId,
      keyError: 'Backup non valido: identificativo attività della nota non valido.',
      value: normalizeAnalysisNote,
      valueError: 'Backup non valido: la nota di analisi deve contenere da 1 a 2000 caratteri.'
    });
    if (!parsed.ok) return parsed;
    counts.analysisNotes = parsed.entries.length;
    payload.analysisNotes = Object.fromEntries(parsed.entries);
  }
  if ('weekNotes' in input) {
    const parsed = normalizeMap(input.weekNotes, {
      field: 'weekNotes',
      key: normalizeWeekPeriodStart,
      keyError: 'Backup non valido: data della nota settimanale non valida (AAAA-MM-GG).',
      value: normalizeWeekNote,
      valueError: 'Backup non valido: la nota settimanale deve contenere da 1 a 2000 caratteri.'
    });
    if (!parsed.ok) return parsed;
    counts.weekNotes = parsed.entries.length;
    payload.weekNotes = Object.fromEntries(parsed.entries);
  }
  if ('weekTags' in input) {
    const parsed = normalizeMap(input.weekTags, {
      field: 'weekTags',
      key: normalizeWeekPeriodStart,
      keyError: 'Backup non valido: data dell’etichetta settimanale non valida (AAAA-MM-GG).',
      value: normalizeWeekTag,
      valueError: 'Backup non valido: etichetta settimanale non valida (usa gara o scarico).'
    });
    if (!parsed.ok) return parsed;
    counts.weekTags = parsed.entries.length;
    payload.weekTags = Object.fromEntries(parsed.entries);
  }
  counts.total = counts.analysisNotes + counts.weekNotes + counts.weekTags;
  return { ok: true, payload, counts };
}
