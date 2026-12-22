import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWeekArchive, hasOlderWeekArchiveData, MAX_ARCHIVE_PAGE, weekArchivePeriodStarts } from '../server/week-archive.mjs';
import { summarizeWeek } from '../web/src/week-comparison.mjs';

test('week archive contains twelve chronological seven-day periods through the current period', () => {
  const weeks = buildWeekArchive({ currentFrom: '2026-05-04' });

  assert.equal(weeks.length, 12);
  assert.deepEqual([weeks[0].from, weeks[0].to], ['2026-02-16', '2026-02-22']);
  assert.deepEqual([weeks.at(-1).from, weeks.at(-1).to], ['2026-05-04', '2026-05-10']);
  assert.ok(weeks.every((week, index) => index === 0 || weeks[index - 1].to < week.from));
});

test('week archive pages return consecutive twelve-week ranges, newest page first', () => {
  const latest = weekArchivePeriodStarts('2026-05-04');
  const older = weekArchivePeriodStarts('2026-05-04', 1);
  const weeks = buildWeekArchive({ currentFrom: '2026-05-04', page: 1 });

  assert.equal(older.length, 12);
  assert.deepEqual([older[0], older.at(-1)], ['2025-11-24', '2026-02-09']);
  assert.equal(new Date(`${older.at(-1)}T00:00:00Z`).getTime() + 7 * 86400000, new Date(`${latest[0]}T00:00:00Z`).getTime());
  assert.deepEqual([weeks[0].from, weeks.at(-1).from], [older[0], older.at(-1)]);
  assert.equal(weeks.some((week) => week.current), false);
});

test('archive page validation enforces the configured maximum', () => {
  assert.equal(MAX_ARCHIVE_PAGE, 1000);
  assert.equal(weekArchivePeriodStarts('2026-05-04', MAX_ARCHIVE_PAGE).length, 12);
  for (const page of [-1, 1.5, MAX_ARCHIVE_PAGE + 1, '1']) {
    assert.throws(() => weekArchivePeriodStarts('2026-05-04', page), TypeError);
  }
});

test('hasOlderWeekArchiveData finds older events, activities, notes and tags', () => {
  const current = { currentFrom: '2026-05-04', page: 1 };
  const olderDate = '2025-11-23';
  const olderWeek = '2025-11-17';

  assert.equal(hasOlderWeekArchiveData({ ...current, events: [{ date: olderDate }] }), true);
  assert.equal(hasOlderWeekArchiveData({ ...current, activities: [{ date: olderDate }] }), true);
  assert.equal(hasOlderWeekArchiveData({ ...current, notes: { [olderWeek]: 'Nota storica' } }), true);
  assert.equal(hasOlderWeekArchiveData({ ...current, tags: { [olderWeek]: 'race' } }), true);
});

test('hasOlderWeekArchiveData ignores records in the page and empty or invalid saved values', () => {
  assert.equal(hasOlderWeekArchiveData({
    currentFrom: '2026-05-04',
    page: 1,
    events: [{ date: '2025-11-24' }, { date: 'not-a-date' }],
    activities: [{ date: '2026-02-09' }],
    notes: { '2025-11-17': '   ', 'bad-date': 'Nota' },
    tags: { '2025-11-17': 'unknown' }
  }), false);
});

test('week archive carries each period load, compliance, tag and note', () => {
  const weeks = buildWeekArchive({
    currentFrom: '2026-05-04',
    events: [{ id: 'plan-1', date: '2026-04-27', name: 'Soglia', movingMin: 60, load: 100 }],
    activities: [{ id: 'activity-1', date: '2026-04-27', name: 'Soglia', movingMin: 55, load: 80 }],
    notes: { '2026-04-27': 'Settimana solida.' },
    tags: { '2026-04-27': 'recovery' }
  });
  const week = weeks.find((period) => period.from === '2026-04-27');

  assert.equal(week.comparison.plannedLoad, 100);
  assert.equal(week.comparison.actualLoad, 80);
  assert.equal(week.comparison.compliance, 0.8);
  assert.equal(week.note, 'Settimana solida.');
  assert.equal(week.tag, 'recovery');
});

test('week archive preserves zero loads and leaves compliance unavailable without planned load', () => {
  const weeks = buildWeekArchive({ currentFrom: '2026-05-04' });
  const current = weeks.at(-1);

  assert.equal(current.comparison.plannedLoad, 0);
  assert.equal(current.comparison.actualLoad, 0);
  assert.equal(current.comparison.compliance, null);
});



test('archive comparisons provide planned and completed session counts for each period', () => {
  const weeks = buildWeekArchive({
    currentFrom: '2026-05-04',
    events: [{ id: 'plan-1', date: '2026-04-27', name: 'Soglia', movingMin: 60, load: 100 }],
    activities: [
      { id: 'activity-1', date: '2026-04-27', name: 'Soglia', movingMin: 55, load: 80 },
      { id: 'activity-2', date: '2026-04-28', name: 'Uscita libera', movingMin: 30, load: 40 }
    ]
  });
  const week = weeks.find((period) => period.from === '2026-04-27');
  const summary = summarizeWeek(week);

  assert.equal(summary.plannedSessions, 1);
  assert.equal(summary.completedSessions, 2);
});
