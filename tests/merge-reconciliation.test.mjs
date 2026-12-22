import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeIntervals, addTombstone, sourcePriority } from '../server/providers.mjs';
import { wellnessRow } from '../server/mcp-sources.mjs';

const empty = () => ({ intervals: { fetchedAt: null, wellness: [], activities: [], events: [] } });
const authoritative = (overrides = {}) => ({
  source: 'intervals',
  fetchedAt: '2026-01-10T06:00:00.000Z',
  range: {
    wellness: { oldest: '2026-01-01', newest: '2026-01-10' },
    activities: { oldest: '2026-01-01', newest: '2026-01-10' },
    events: { oldest: '2026-01-03', newest: '2026-01-31' }
  },
  resources: {
    wellness: { ok: true, skipped: 0 },
    activities: { ok: true, skipped: 0 },
    events: { ok: true, skipped: 0 }
  },
  wellness: [], activities: [], events: [],
  ...overrides
});
const act = (id, date) => ({ id: `int-${id}`, date, name: `A${id}`, source: 'intervals', sourceId: String(id) });

test('priorità fonte dichiarata: intervals > mcp > sconosciuta', () => {
  assert.ok(sourcePriority('intervals') > sourcePriority('mcp:garmin'));
  assert.ok(sourcePriority('mcp:garmin') > sourcePriority('altro'));
});

test('cancellazione attività in finestra propagata, fuori finestra e altre fonti restano', async () => {
  const state = empty();
  await mergeIntervals(state, authoritative({
    activities: [act(1, '2026-01-05'), act(2, '2025-12-01'), { id: 'x-9', date: '2026-01-05', source: 'manuale', sourceId: '9' }]
  }));
  const result = await mergeIntervals(state, authoritative({
    fetchedAt: '2026-01-11T06:00:00.000Z',
    range: { wellness: { oldest: '2026-01-01', newest: '2026-01-11' }, activities: { oldest: '2026-01-01', newest: '2026-01-11' }, events: { oldest: '2026-01-03', newest: '2026-01-31' } },
    activities: []
  }));
  assert.equal(result.counts.activities.removed, 1);
  assert.deepEqual(state.intervals.activities.map((a) => a.id).sort(), ['int-2', 'x-9']);
  assert.equal(state.intervals.tombstones.length, 1);
});

test('risorsa fallita o con skipped: nessuna cancellazione', async () => {
  const state = empty();
  await mergeIntervals(state, authoritative({ activities: [act(1, '2026-01-05')] }));
  const failed = authoritative({ fetchedAt: '2026-01-11T06:00:00.000Z' });
  failed.resources.activities = { ok: false, skipped: 0 };
  await mergeIntervals(state, failed);
  assert.equal(state.intervals.activities.length, 1);
  const skipped = authoritative({ fetchedAt: '2026-01-12T06:00:00.000Z' });
  skipped.resources.activities = { ok: true, skipped: 1 };
  await mergeIntervals(state, skipped);
  assert.equal(state.intervals.activities.length, 1);
});

test('payload MCP senza metadati resta additivo', async () => {
  const state = empty();
  await mergeIntervals(state, authoritative({ activities: [act(1, '2026-01-05')] }));
  await mergeIntervals(state, { fetchedAt: '2026-01-11T06:00:00.000Z', wellness: [], activities: [], events: [] });
  assert.equal(state.intervals.activities.length, 1);
});

test('freno anti-svuotamento: payload vuoto anomalo non cancella', async () => {
  const state = empty();
  const many = Array.from({ length: 30 }, (_, i) => act(i + 1, '2026-01-05'));
  await mergeIntervals(state, authoritative({ activities: many }));
  const result = await mergeIntervals(state, authoritative({ fetchedAt: '2026-01-11T06:00:00.000Z', activities: [] }));
  assert.equal(result.counts.activities.removed, 0);
  assert.equal(result.counts.activities.blockedDeletions, 30);
  assert.equal(state.intervals.activities.length, 30);
});

test('tombstone: payload stale non resuscita, payload nuovo ripristina plannedSteps', async () => {
  const state = empty();
  const event = { id: 'int-e1', date: '2026-01-12', name: 'Soglia', source: 'intervals', sourceId: 'e1', plannedSteps: [{ minutes: 10 }] };
  await mergeIntervals(state, authoritative({ events: [event] }));
  state.intervals.events = [];
  addTombstone(state.intervals, { kind: 'events', key: 'intervals:e1', date: '2026-01-12', plannedSteps: event.plannedSteps, deletedAt: '2026-01-10T12:00:00.000Z' });
  await mergeIntervals(state, authoritative({ fetchedAt: '2026-01-10T06:00:00.000Z', events: [{ ...event, plannedSteps: undefined }] }));
  assert.equal(state.intervals.events.length, 0, 'stale non resuscita');
  await mergeIntervals(state, authoritative({ fetchedAt: '2026-01-12T06:00:00.000Z', events: [{ ...event, plannedSteps: undefined }] }));
  assert.equal(state.intervals.events.length, 1, 'ricreato a monte torna');
  assert.deepEqual(state.intervals.events[0].plannedSteps, [{ minutes: 10 }]);
  assert.equal(state.intervals.tombstones.length, 0);
});

test('MCP per primo, Intervals sovrascrive per priorità; null autoritativo azzera solo campi propri', async () => {
  const state = empty();
  await mergeIntervals(state, {
    fetchedAt: '2026-01-10T05:00:00.000Z',
    wellness: [{ date: '2026-01-09', sleepHours: 6, hrv: 70, readiness: 82, source: 'mcp:garmin' }],
    activities: [], events: []
  });
  await mergeIntervals(state, authoritative({
    wellness: [{ date: '2026-01-09', sleepHours: 7.5, hrv: null, readiness: null, source: 'intervals' }]
  }));
  const row = state.intervals.wellness[0];
  assert.equal(row.sleepHours, 7.5, 'Intervals vince su MCP');
  assert.equal(row.hrv, 70, 'null Intervals non azzera campo MCP');
  assert.equal(row.readiness, 82);
  assert.equal(row.fieldsSource.sleepHours, 'intervals');

  await mergeIntervals(state, authoritative({
    fetchedAt: '2026-01-11T06:00:00.000Z',
    range: { wellness: { oldest: '2026-01-01', newest: '2026-01-11' }, activities: { oldest: '2026-01-01', newest: '2026-01-11' }, events: { oldest: '2026-01-03', newest: '2026-01-31' } },
    wellness: [{ date: '2026-01-09', sleepHours: null, source: 'intervals' }]
  }));
  assert.equal(state.intervals.wellness[0].sleepHours, null, 'campo proprio azzerato a monte');
  assert.equal(state.intervals.wellness[0].hrv, 70, 'campi MCP restano');
});

test('giorno wellness assente: via i campi Intervals, restano quelli MCP', async () => {
  const state = empty();
  await mergeIntervals(state, authoritative({
    wellness: [{ date: '2026-01-09', sleepHours: 7.5, ctl: 50, source: 'intervals' }]
  }));
  await mergeIntervals(state, {
    fetchedAt: '2026-01-10T07:00:00.000Z',
    wellness: [{ date: '2026-01-09', readiness: 82, source: 'mcp:garmin' }],
    activities: [], events: []
  });
  const result = await mergeIntervals(state, authoritative({
    fetchedAt: '2026-01-11T06:00:00.000Z',
    range: { wellness: { oldest: '2026-01-01', newest: '2026-01-11' }, activities: { oldest: '2026-01-01', newest: '2026-01-11' }, events: { oldest: '2026-01-03', newest: '2026-01-31' } },
    wellness: []
  }));
  assert.equal(result.counts.wellness.removed, 1);
  const row = state.intervals.wellness[0];
  assert.equal(row.sleepHours, null);
  assert.equal(row.readiness, 82);
  assert.equal(row.source, 'mcp:garmin');
});

test('sleepScore MCP separato da sleepQuality 1-4', () => {
  const row = wellnessRow({ date: '2026-01-09', sleepScore: 82, sleepHours: 7 }, 'mcp:garmin');
  assert.equal(row.sleepScore, 82);
  assert.equal(row.sleepQuality, null);
  const quality = wellnessRow({ date: '2026-01-09', sleepQuality: 2, sleepHours: 7 }, 'mcp:garmin');
  assert.equal(quality.sleepQuality, 2);
});
