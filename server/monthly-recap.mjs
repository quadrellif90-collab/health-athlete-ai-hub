// Recap mensile via email e push: riusa il riepilogo del mese (carico,
// sessioni, aderenza, sonno/HRV, note) e dichiara «non disponibile» dove un
// dato manca. Nessun I/O, testato in tests/monthly-recap.test.mjs.

import { buildMonthSummary } from './month-summary.mjs';

const NOT_AVAILABLE = 'non disponibile';

function formatNumber(value, digits = 0) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  const factor = 10 ** digits;
  const rounded = Math.round(number * factor) / factor;
  return digits > 0 ? rounded.toFixed(digits).replace('.', ',') : String(Math.round(rounded));
}

function numberOrMissing(value, digits = 0) {
  return formatNumber(value, digits) ?? NOT_AVAILABLE;
}

export function monthLabel(month) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(month || ''));
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  try {
    const label = new Intl.DateTimeFormat('it-IT', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
    return label || month;
  } catch {
    return month;
  }
}

/**
 * Contenuto del recap del mese richiesto: oggetto e testo pronto per
 * sendRecapEmail e payload breve per sendPushToUser. null se il mese non è
 * valido (AAAA-MM).
 */
export function monthlyRecapContent({ state, name, month, today, weekNotes = {}, analysisNotes = {} } = {}) {
  const label = monthLabel(month);
  const summary = buildMonthSummary({ state, month, today, weekNotes, analysisNotes });
  if (!label || !summary) return null;

  const { summary: totals, recovery, notes, monthNote } = summary;
  const sleep = recovery?.sleepHours || {};
  const hrv = recovery?.hrv || {};
  const compliancePct = totals.compliance == null ? null : Number(totals.compliance) * 100;
  const sleepText = sleep.average == null
    ? NOT_AVAILABLE
    : `${numberOrMissing(sleep.average, 1)} h${Number(sleep.days) > 0 ? ` (${numberOrMissing(sleep.days)} ${Number(sleep.days) === 1 ? 'giorno' : 'giorni'} registrati)` : ''}`;
  const hrvText = hrv.average == null
    ? NOT_AVAILABLE
    : `${numberOrMissing(hrv.average, 1)} ms${Number(hrv.days) > 0 ? ` (${numberOrMissing(hrv.days)} ${Number(hrv.days) === 1 ? 'giorno' : 'giorni'} registrati)` : ''}`;
  const noteParts = [];
  if (monthNote?.text) noteParts.push(`«${String(monthNote.text).replace(/\s+/g, ' ').trim()}»`);
  const notesCount = Array.isArray(notes) ? notes.length : 0;
  if (notesCount > 0) noteParts.push(`${notesCount} ${notesCount === 1 ? 'nota' : 'note'} di settimana o analisi`);
  const noteText = noteParts.length ? noteParts.join(' · ') : NOT_AVAILABLE;

  const text = [
    `Ciao ${name || 'Atleta'},`,
    '',
    `Riepilogo di ${label} (${summary.from} → ${summary.to}):`,
    `- Carico: svolto ${numberOrMissing(totals.actualLoad)}, pianificato ${numberOrMissing(totals.plannedLoad)}`,
    `- Sessioni: ${numberOrMissing(totals.completedSessions)} completate, ${numberOrMissing(totals.plannedSessions)} pianificate`,
    `- Aderenza: ${compliancePct == null ? NOT_AVAILABLE : `${numberOrMissing(compliancePct)}%`}`,
    `- Sonno medio: ${sleepText}`,
    `- HRV media: ${hrvText}`,
    `- Note: ${noteText}`,
    '',
    'Apri Health Athlete AI Hub per il dettaglio. I numeri Intervals restano Intervals; le stime sono marcate come tali.'
  ].join('\n');

  const noteShort = monthNote?.text ? 'nota del mese' : notesCount > 0 ? `${notesCount} ${notesCount === 1 ? 'nota' : 'note'}` : NOT_AVAILABLE;
  const pushText = [
    `Riepilogo ${label}`,
    `carico ${numberOrMissing(totals.actualLoad)}`,
    `sessioni ${numberOrMissing(totals.completedSessions)}`,
    `aderenza ${compliancePct == null ? NOT_AVAILABLE : `${numberOrMissing(compliancePct)}%`}`,
    `sonno ${sleep.average == null ? NOT_AVAILABLE : `${numberOrMissing(sleep.average, 1)} h`}`,
    `HRV ${hrv.average == null ? NOT_AVAILABLE : `${numberOrMissing(hrv.average, 1)} ms`}`,
    `note ${noteShort}`
  ].join(' · ');

  return {
    month: summary.month,
    label,
    subject: `Health Athlete AI Hub — recap mensile · ${label}`,
    text,
    push: { kind: 'monthly-recap', title: 'Recap mensile', text: pushText, url: '/' }
  };
}
