import test from 'node:test';
import assert from 'node:assert/strict';
import { intervalsActivityStreams, mergeIntervals, syncIntervals } from '../server/providers.mjs';

const originalFetch = globalThis.fetch;

function emptyState() {
  return { intervals: { fetchedAt: null, wellness: [], activities: [], events: [] } };
}

function fixture(overrides = {}) {
  return {
    fetchedAt: '2026-01-10T06:00:00.000Z',
    wellness: [{ date: '2026-01-09', sleepHours: 7.5, hrv: 62, source: 'intervals' }],
    activities: [
      { id: 'int-1', date: '2026-01-09', time: '07:30', name: 'Ride', source: 'intervals', sourceId: '1' }
    ],
    events: [{ id: 'int-e1', date: '2026-01-12', startTime: '18:00', name: 'Soglia', source: 'intervals', sourceId: 'e1' }],
    ...overrides
  };
}

test('il merge conta le novità e non duplica applicando lo stesso payload due volte', async () => {
  const state = emptyState();
  const first = await mergeIntervals(state, fixture());
  assert.equal(first.counts.wellness.added, 1);
  assert.equal(first.counts.activities.added, 1);
  assert.equal(first.counts.events.added, 1);
  assert.equal(first.counts.activities.updated, 0);
  assert.equal(state.intervals.activities.length, 1);

  const second = await mergeIntervals(state, fixture());
  assert.equal(second.counts.wellness.added, 0);
  assert.equal(second.counts.activities.added, 0);
  assert.equal(second.counts.events.added, 0);
  assert.equal(second.counts.activities.updated, 1);
  assert.equal(state.intervals.activities.length, 1, 'nessun duplicato sullo stesso identificativo');
  assert.equal(state.intervals.wellness.length, 1);
});

test('il merge aggiorna la riga esistente invece di accodarne una nuova', async () => {
  const state = emptyState();
  await mergeIntervals(state, fixture());
  const updated = fixture({
    activities: [{ id: 'int-1', date: '2026-01-09', time: '07:30', name: 'Ride aggiornata', load: 88, source: 'intervals', sourceId: '1' }]
  });
  const result = await mergeIntervals(state, updated);
  assert.equal(result.counts.activities.added, 0);
  assert.equal(result.counts.activities.updated, 1);
  assert.equal(state.intervals.activities.length, 1);
  assert.equal(state.intervals.activities[0].name, 'Ride aggiornata');
  assert.equal(state.intervals.activities[0].load, 88);
});

test('il merge conserva le righe fuori dall intervallo scaricato', async () => {
  const state = emptyState();
  await mergeIntervals(state, fixture());
  const later = await mergeIntervals(state, fixture({
    wellness: [{ date: '2026-01-10', sleepHours: 8, source: 'intervals' }],
    activities: [],
    events: []
  }));
  assert.equal(later.counts.wellness.added, 1);
  assert.equal(state.intervals.wellness.length, 2, 'la riga precedente resta');
  assert.equal(state.intervals.activities.length, 1, 'le attività non vengono cancellate da un altra risorsa');
});

test('il sync incrementale riporta range, risorse ed errori per risorsa', async () => {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('/wellness')) return new Response(JSON.stringify([{ id: '2026-01-09', hrv: 60 }]), { status: 200 });
    if (String(url).includes('/activities')) return new Response('errore provider', { status: 500 });
    return new Response(JSON.stringify([]), { status: 200 });
  };
  try {
    const data = await syncIntervals('i123', 'key', { oldest: '2026-01-01' });
    assert.equal(data.incremental, true);
    assert.equal(data.range.wellness.oldest, '2026-01-01');
    assert.equal(data.resources.wellness.ok, true);
    assert.equal(data.resources.wellness.imported, 1);
    assert.equal(data.resources.activities.ok, false);
    assert.ok(data.resources.activities.error, 'l errore per risorsa è valorizzato');
    assert.ok(data.errors.some((e) => e.startsWith('activities:')), 'gli errori riportano la risorsa');
    assert.equal(data.wellness.length, 1);
    assert.equal(data.activities.length, 0);
    assert.ok(calls.some((u) => u.includes('oldest=2026-01-01')), 'il range richiesto arriva al provider');
  } finally { globalThis.fetch = originalFetch; }
});

test('il sync fallisce solo quando tutte le risorse falliscono', async () => {
  globalThis.fetch = async () => new Response('ko', { status: 503 });
  try {
    await assert.rejects(() => syncIntervals('i123', 'key', { oldest: '2026-01-01' }), /wellness|activities|events/);
  } finally { globalThis.fetch = originalFetch; }
});

test('gli stream usano /activity/{id}/streams.json con Basic API_KEY', async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), auth: init?.headers?.Authorization });
    return new Response(JSON.stringify([{ type: 'watts', data: [100, 200] }, { type: 'heartrate', data: [120, 130] }]), { status: 200 });
  };
  try {
    const streams = await intervalsActivityStreams('key-123', 'i226854030');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://intervals.icu/api/v1/activity/i226854030/streams.json');
    assert.equal(calls[0].auth, `Basic ${Buffer.from('API_KEY:key-123', 'utf8').toString('base64')}`);
    assert.equal(streams.length, 2);
    assert.equal(streams[0].type, 'watts');
  } finally { globalThis.fetch = originalFetch; }
});

test('gli stream tolgono il prefisso int- e non ritentano un 404', async () => {
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response('non trovato', { status: 404 });
  };
  try {
    await assert.rejects(() => intervalsActivityStreams('key-123', 'int-i226854030'), (err) => err.status === 404);
    assert.deepEqual(calls, ['https://intervals.icu/api/v1/activity/i226854030/streams.json']);
  } finally { globalThis.fetch = originalFetch; }
});
