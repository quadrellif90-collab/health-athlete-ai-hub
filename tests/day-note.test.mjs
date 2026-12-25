import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DAY_NOTE_MAX_CHARS,
  dayNoteForDate,
  dayNoteSavedLabel,
  dayNoteTextError,
  isDayNoteDate,
  normalizeDayNoteText,
  withDayNote
} from '../web/src/day-note.mjs';
import { validateClientState } from '../server/state-schema.mjs';
import { validateBackupState } from '../web/src/backup.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const current = { intervals: { wellness: [], activities: [], events: [] }, trainingAlerts: {}, syncMeta: {}, preferences: {} };
const validEntry = { text: 'Giornata tranquilla', savedAt: '2026-12-25T10:00:00.000Z' };

test('nota giornaliera: data, testo e validazione italiana', () => {
  assert.equal(isDayNoteDate('2026-12-25'), true);
  assert.equal(isDayNoteDate('2024-02-29'), true);
  assert.equal(isDayNoteDate('2026-13-01'), false);
  assert.equal(isDayNoteDate('2026-02-29'), false);
  assert.equal(isDayNoteDate('2026-02-30'), false);
  assert.equal(isDayNoteDate('25-12-2026'), false);
  assert.equal(isDayNoteDate(null), false);
  assert.equal(normalizeDayNoteText('  Buona giornata  '), 'Buona giornata');
  assert.equal(normalizeDayNoteText(null), '');
  assert.match(dayNoteTextError(''), /non può essere vuota/);
  assert.match(dayNoteTextError('   '), /non può essere vuota/);
  assert.equal(dayNoteTextError('Nota breve'), '');
  assert.equal(dayNoteTextError('x'.repeat(DAY_NOTE_MAX_CHARS)), '');
  assert.match(dayNoteTextError('x'.repeat(DAY_NOTE_MAX_CHARS + 1)), /supera i 500 caratteri/);
});

test('lettura della nota di oggi: solo per la data esatta e con dati validi', () => {
  const state = { dayNotes: { '2026-12-25': validEntry, '2026-12-24': { text: 'Ieri', savedAt: '2026-12-24T10:00:00.000Z' } } };
  assert.deepEqual(dayNoteForDate(state, '2026-12-25'), { text: validEntry.text, savedAt: validEntry.savedAt });
  assert.equal(dayNoteForDate(state, '2026-12-26'), null);
  assert.equal(dayNoteForDate(state, '25-12-2026'), null);
  assert.equal(dayNoteForDate(null, '2026-12-25'), null);
  assert.equal(dayNoteForDate({ dayNotes: [] }, '2026-12-25'), null);
  assert.equal(dayNoteForDate({ dayNotes: { '2026-12-25': 'testo' } }, '2026-12-25'), null);
  assert.equal(dayNoteForDate({ dayNotes: { '2026-12-25': { text: '   ', savedAt: validEntry.savedAt } } }, '2026-12-25'), null);
  const noStamp = dayNoteForDate({ dayNotes: { '2026-12-25': { text: '  Solo testo  ' } } }, '2026-12-25');
  assert.deepEqual(noStamp, { text: 'Solo testo', savedAt: '' });
  assert.equal(dayNoteSavedLabel(validEntry.savedAt).length > 0, true);
  assert.equal(dayNoteSavedLabel('non-data'), '');
  assert.equal(dayNoteSavedLabel(''), '');
});

test('salvataggio nota: aggiorna solo dayNotes[data] e non muta né tocca il resto dello stato', () => {
  const state = {
    profile: { name: 'Atleta' },
    nutrition: { '2026-12-25': { meals: [] } },
    intervals: { activities: [{ id: 'a1' }] },
    preferences: { units: 'metric', weeklySessionGoal: 4 },
    dayNotes: { '2026-12-24': { text: 'Ieri', savedAt: '2026-12-24T10:00:00.000Z' } }
  };
  const snapshot = JSON.stringify(state);
  const next = withDayNote(state, '2026-12-25', '  Oggi va bene  ', '2026-12-25T11:00:00.000Z');
  assert.equal(JSON.stringify(state), snapshot);
  assert.notEqual(next, state);
  assert.notEqual(next.dayNotes, state.dayNotes);
  assert.deepEqual(next.profile, state.profile);
  assert.deepEqual(next.nutrition, state.nutrition);
  assert.deepEqual(next.intervals, state.intervals);
  assert.deepEqual(next.preferences, state.preferences);
  assert.deepEqual(next.dayNotes['2026-12-24'], state.dayNotes['2026-12-24']);
  assert.deepEqual(next.dayNotes['2026-12-25'], { text: 'Oggi va bene', savedAt: '2026-12-25T11:00:00.000Z' });
  const invalidDate = withDayNote(state, '25-12-2026', 'Testo', '2026-12-25T11:00:00.000Z');
  assert.deepEqual(invalidDate.dayNotes, state.dayNotes);
  const invalidText = withDayNote(state, '2026-12-25', 'x'.repeat(DAY_NOTE_MAX_CHARS + 1), '2026-12-25T11:00:00.000Z');
  assert.equal(invalidText.dayNotes['2026-12-25'], undefined);
  const invalidStamp = withDayNote(state, '2026-12-25', 'Testo', 'non-data');
  assert.equal(invalidStamp.dayNotes['2026-12-25'], undefined);
  assert.deepEqual(withDayNote(null, '2026-12-25', 'Testo', '2026-12-25T11:00:00.000Z'), { dayNotes: { '2026-12-25': { text: 'Testo', savedAt: '2026-12-25T11:00:00.000Z' } } });
});

test('validazione server e backup allineate per dayNotes', () => {
  const many = {};
  for (let i = 0; i < 1001; i++) {
    const d = new Date(Date.UTC(2024, 0, 1 + i));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
    many[key] = validEntry;
  }
  const cases = [
    { dayNotes: { '2026-12-25': validEntry } },
    { dayNotes: {} },
    { dayNotes: [] },
    { dayNotes: 'x' },
    { dayNotes: { '25-12-2026': validEntry } },
    { dayNotes: { '2026-13-01': validEntry } },
    { dayNotes: { '2026-02-30': validEntry } },
    { dayNotes: { '2026-12-25': 'nota' } },
    { dayNotes: { '2026-12-25': { text: '   ', savedAt: validEntry.savedAt } } },
    { dayNotes: { '2026-12-25': { text: 'x'.repeat(DAY_NOTE_MAX_CHARS + 1), savedAt: validEntry.savedAt } } },
    { dayNotes: { '2026-12-25': { text: 'Nota', savedAt: 'non-data' } } },
    { dayNotes: many },
    { dayNotes: { '2026-12-25': validEntry }, profile: { name: 'Atleta' }, preferences: { weeklySessionGoal: 5 } }
  ];
  for (const input of cases) {
    const server = validateClientState(input, current);
    const backup = validateBackupState(input, current);
    assert.equal(backup.ok, server.ok, JSON.stringify(input).slice(0, 100));
    if (!backup.ok) assert.equal(backup.error, server.error);
    else assert.deepEqual(backup.state, server.state);
  }
  const saved = withDayNote({ profile: { name: 'Atleta' }, preferences: { units: 'metric' } }, '2026-12-25', 'Nota di prova', '2026-12-25T11:00:00.000Z');
  const server = validateClientState(saved, current);
  const backup = validateBackupState(saved, current);
  assert.equal(server.ok, true);
  assert.equal(backup.ok, true);
  assert.deepEqual(server.state.dayNotes, { '2026-12-25': { text: 'Nota di prova', savedAt: '2026-12-25T11:00:00.000Z' } });
  assert.equal(server.state.preferences.units, 'metric');
});

test('Oggi: nota giornaliera con salvataggio esplicito, stato occupato, errore e indicazione assenza', () => {
  const app = read('web/src/App.tsx');
  const css = read('web/src/styles.css');
  assert.match(app, /import \{ DAY_NOTE_MAX_CHARS, dayNoteForDate, dayNoteSavedLabel, dayNoteTextError, normalizeDayNoteText, withDayNote \} from '\.\/day-note\.mjs'/);
  assert.match(app, /function DayNoteCard\(/);
  assert.match(app, /const savedNote = dayNoteForDate\(state, date\);/);
  assert.match(app, /dayNoteTextError\(draft\)/);
  assert.match(app, /await save\(withDayNote\(state, date, text, savedAt\)\)/);
  assert.match(app, /toast\('Nota di oggi salvata'\)/);
  assert.match(app, /Nota di oggi non salvata: riprova\./);
  assert.match(app, /Nota di oggi/);
  assert.match(app, /Nessuna nota per oggi\./);
  assert.match(app, /Salva nota/);
  assert.match(app, /Salvo…/);
  assert.match(app, /role="alert"/);
  assert.match(app, /maxLength=\{DAY_NOTE_MAX_CHARS\}/);
  assert.match(app, /aria-busy=\{busy\}/);
  assert.match(app, /disabled=\{busy \|\| !draft\.trim\(\) \|\| draft\.trim\(\) === savedText\}/);
  assert.equal((app.match(/<DayNoteCard state=\{state\} save=\{save\} toast=\{toast\} date=\{todayStr\(\)\} \/>/g) || []).length, 1);
  assert.match(css, /\.day-note-card \{ margin-bottom: 18px; \}/);
  assert.match(css, /\.day-note-form textarea \{ min-height: 76px; resize: vertical; \}/);
  assert.match(css, /\.day-note-error \{ margin-top: 0; color: var\(--danger\); \}/);
});
