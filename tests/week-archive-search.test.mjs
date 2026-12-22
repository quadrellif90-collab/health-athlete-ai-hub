import test from 'node:test';
import assert from 'node:assert/strict';
import { filterWeekArchive, retainVisibleArchiveSelections } from '../web/src/week-archive-search.mjs';

const weeks = [
  { from: '2026-05-04', tag: 'race', note: 'Una settimana di GARA.' },
  { from: '2026-04-27', tag: 'recovery', note: 'Un buon periodo di recupero.' },
  { from: '2026-04-20', tag: 'race', note: '' },
  { from: '2025-11-24', tag: 'recovery', note: 'Nota storica: più riposo.' }
];

test('archive note search trims the query and matches saved note text case-insensitively', () => {
  assert.deepEqual(
    filterWeekArchive(weeks, 'all', 'all', '  gara ' ).map((week) => week.from),
    ['2026-05-04']
  );
  assert.deepEqual(filterWeekArchive(weeks, 'all', 'all', '2026-05-04'), []);
});

test('archive note search combines with tag and saved-note filters', () => {
  assert.deepEqual(
    filterWeekArchive(weeks, 'race', 'withNotes', 'settimana').map((week) => week.from),
    ['2026-05-04']
  );
  assert.deepEqual(
    filterWeekArchive(weeks, 'recovery', 'all', 'riposo').map((week) => week.from),
    ['2025-11-24']
  );
});

test('an empty archive query restores results allowed by the other filters, including loaded older weeks', () => {
  assert.deepEqual(
    filterWeekArchive(weeks, 'recovery', 'withNotes', '').map((week) => week.from),
    ['2026-04-27', '2025-11-24']
  );
  assert.deepEqual(
    filterWeekArchive(weeks, 'race', 'all', '   ').map((week) => week.from),
    ['2026-05-04', '2026-04-20']
  );
});



test('archive date filters include periods overlapping the inclusive range', () => {
  const rangedWeeks = [
    { from: '2026-05-04', to: '2026-05-10', tag: 'race', note: 'Gara' },
    { from: '2026-04-27', to: '2026-05-03', tag: 'recovery', note: 'Recupero' },
    { from: '2026-04-20', to: '2026-04-26', tag: 'race', note: '' },
    { from: '2025-11-24', to: '2025-11-30', tag: 'recovery', note: 'Riposo' }
  ];

  assert.deepEqual(
    filterWeekArchive(rangedWeeks, 'all', 'all', '', '2026-05-01', '2026-05-06').map((week) => week.from),
    ['2026-05-04', '2026-04-27']
  );
  assert.deepEqual(
    filterWeekArchive(rangedWeeks, 'all', 'all', '', '2026-04-30', '').map((week) => week.from),
    ['2026-05-04', '2026-04-27']
  );
  assert.deepEqual(
    filterWeekArchive(rangedWeeks, 'all', 'all', '', '', '2026-05-03').map((week) => week.from),
    ['2026-04-27', '2026-04-20', '2025-11-24']
  );
});

test('archive date filters combine with tag, saved-note, and note-search filters', () => {
  const rangedWeeks = [
    { from: '2026-05-04', to: '2026-05-10', tag: 'race', note: 'Gara' },
    { from: '2026-04-27', to: '2026-05-03', tag: 'recovery', note: 'Un buon periodo di recupero.' },
    { from: '2026-04-20', to: '2026-04-26', tag: 'recovery', note: '' },
    { from: '2025-11-24', to: '2025-11-30', tag: 'recovery', note: 'Nota storica: più riposo.' }
  ];

  assert.deepEqual(
    filterWeekArchive(rangedWeeks, 'recovery', 'withNotes', 'recupero', '2026-04-30', '2026-05-05').map((week) => week.from),
    ['2026-04-27']
  );
});

test('archive date filters return no periods when the range is reversed', () => {
  const rangedWeeks = [
    { from: '2026-05-04', to: '2026-05-10' },
    { from: '2026-04-27', to: '2026-05-03' }
  ];

  assert.deepEqual(filterWeekArchive(rangedWeeks, 'all', 'all', '', '2026-05-08', '2026-05-02'), []);
});

test('archive comparison selection retains only periods still present after filtering', () => {
  const filteredWeeks = [{ from: '2026-05-04' }, { from: '2026-04-27' }];

  assert.deepEqual(
    retainVisibleArchiveSelections(['2026-05-04', '2026-04-20'], filteredWeeks),
    ['2026-05-04']
  );
  const selected = ['2026-05-04'];
  assert.equal(retainVisibleArchiveSelections(selected, filteredWeeks), selected);
});
