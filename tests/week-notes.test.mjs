import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_WEEK_NOTE_LENGTH, normalizeWeekPeriodStart, normalizeWeekNote } from '../server/week-notes.mjs';
import { deleteWeekNote, initStore, listWeekNotes, saveWeekNote } from '../server/store.mjs';
import { setGraphQLAccessToken, withGraphQLContext } from '../server/nhost-graphql.mjs';

test('week note inputs accept only a real calendar date and a bounded note', () => {
  assert.equal(normalizeWeekPeriodStart(' 2026-05-04 '), '2026-05-04');
  assert.equal(normalizeWeekPeriodStart('2026-02-31'), null);
  assert.equal(normalizeWeekPeriodStart('2026-5-4'), null);
  assert.equal(normalizeWeekPeriodStart(''), null);
  assert.equal(normalizeWeekPeriodStart(20260504), null);

  assert.equal(normalizeWeekNote('  Week felt heavy.  '), 'Week felt heavy.');
  assert.equal(normalizeWeekNote('   '), null);
  assert.equal(normalizeWeekNote(42), null);
  assert.equal(normalizeWeekNote('x'.repeat(MAX_WEEK_NOTE_LENGTH)), 'x'.repeat(MAX_WEEK_NOTE_LENGTH));
  assert.equal(normalizeWeekNote('x'.repeat(MAX_WEEK_NOTE_LENGTH + 1)), null);
});

test('week notes use account-scoped GraphQL reads, upserts, and deletes', async () => {
  const env = {};
  for (const name of ['NHOST_GRAPHQL_URL', 'NHOST_SUBDOMAIN', 'NHOST_REGION', 'NHOST_GRAPHQL_ADMIN_SECRET']) env[name] = process.env[name];
  const originalFetch = globalThis.fetch;
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  delete process.env.NHOST_GRAPHQL_ADMIN_SECRET;
  const requests = [];
  const noteRows = new Map([
    ['athlete-a\u00002026-05-04', { period_start: '2026-05-04', note: 'Block of threshold work' }],
    ['athlete-a\u00002026-04-27', { period_start: '2026-04-27', note: 'Recovery week' }],
    ['athlete-b\u00002026-05-04', { period_start: '2026-05-04', note: 'Different athlete note' }]
  ]);
  globalThis.fetch = async (_url, options) => {
    const request = { headers: options.headers, body: JSON.parse(options.body) };
    requests.push(request);
    const { query, variables } = request.body;
    const authenticatedUser = request.headers.Authorization === 'Bearer athlete-a-jwt' ? 'athlete-a' : 'athlete-b';
    let data = {};
    if (query.includes('delete_week_notes')) {
      const deleted = noteRows.delete(`${variables.userId}\u0000${variables.periodStart}`);
      data = { delete_week_notes: { affected_rows: deleted ? 1 : 0 } };
    } else if (query.includes('insert_week_notes_one')) {
      const object = variables.object;
      noteRows.set(`${authenticatedUser}\u0000${object.period_start}`, { period_start: object.period_start, note: object.note });
      data = { insert_week_notes_one: { period_start: object.period_start, note: object.note } };
    } else if (query.includes('week_notes(where:')) {
      const candidates = [...noteRows.entries()]
        .filter(([key]) => key.startsWith(`${variables.userId}\u0000`))
        .map(([, row]) => row);
      data = { week_notes: variables.periodStarts ? candidates.filter((row) => variables.periodStarts.includes(row.period_start)) : candidates };
    }
    return { ok: true, status: 200, json: async () => ({ data }) };
  };

  try {
    await initStore();
    const result = await withGraphQLContext(async () => {
      setGraphQLAccessToken('athlete-a-jwt');
      const notes = await listWeekNotes('athlete-a', ['2026-05-04', '2026-04-27', '2026-05-04']);
      const saved = await saveWeekNote('athlete-a', '2026-05-04', 'Threshold block, legs good');
      await deleteWeekNote('athlete-a', '2026-04-27');
      const allNotes = await listWeekNotes('athlete-a');
      return { notes, saved, allNotes };
    });
    const otherAccount = await withGraphQLContext(async () => {
      setGraphQLAccessToken('athlete-b-jwt');
      return listWeekNotes('athlete-b', ['2026-05-04']);
    });
    assert.deepEqual(result.notes, { '2026-05-04': 'Block of threshold work', '2026-04-27': 'Recovery week' });
    assert.deepEqual(result.saved, { periodStart: '2026-05-04', note: 'Threshold block, legs good' });
    assert.deepEqual(result.allNotes, { '2026-05-04': 'Threshold block, legs good' });
    assert.deepEqual(otherAccount, { '2026-05-04': 'Different athlete note' });
    assert.equal(requests.length, 5);
    for (const request of requests) {
      assert.equal(request.headers['x-hasura-admin-secret'], undefined);
      assert.match(request.headers.Authorization, /^Bearer athlete-[ab]-jwt$/);
    }
    assert.ok(requests.filter((request) => request.body.query.includes('week_notes(where:')).every((request) => /user_id: \{_eq: \$userId\}/.test(request.body.query)));
    const listRequest = requests.find((request) => request.body.query.includes('week_notes(where:') && request.body.variables.periodStarts);
    assert.deepEqual(listRequest.body.variables, { userId: 'athlete-a', periodStarts: ['2026-05-04', '2026-04-27'] });
    const saveRequest = requests.find((request) => request.body.query.includes('insert_week_notes_one'));
    assert.deepEqual(saveRequest.body.variables.object, { period_start: '2026-05-04', note: 'Threshold block, legs good' });
    assert.doesNotMatch(saveRequest.body.query, /user_state/);
    const deleteRequest = requests.find((request) => request.body.query.includes('delete_week_notes'));
    assert.deepEqual(deleteRequest.body.variables, { userId: 'athlete-a', periodStart: '2026-04-27' });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(env)) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
});
