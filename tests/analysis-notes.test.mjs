import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_ANALYSIS_NOTE_LENGTH, normalizeAnalysisActivityId, normalizeAnalysisNote, hasAnalyzedActivity } from '../server/analysis-notes.mjs';
import { deleteAnalysisNote, initStore, listAnalysisNotes, saveAnalysisNote } from '../server/store.mjs';
import { setGraphQLAccessToken, withGraphQLContext } from '../server/nhost-graphql.mjs';

test('analysis note inputs are normalized and bounded', () => {
  assert.equal(normalizeAnalysisActivityId('  ride-1  '), 'ride-1');
  assert.equal(normalizeAnalysisActivityId(''), null);
  assert.equal(normalizeAnalysisActivityId(`x${'a'.repeat(120)}`), null);
  assert.equal(normalizeAnalysisActivityId('ride\u0000-1'), null);
  assert.equal(normalizeAnalysisActivityId(123), null);

  assert.equal(normalizeAnalysisNote('  Legs felt good.  '), 'Legs felt good.');
  assert.equal(normalizeAnalysisNote('  '), null);
  assert.equal(normalizeAnalysisNote(123), null);
  assert.equal(normalizeAnalysisNote('x'.repeat(MAX_ANALYSIS_NOTE_LENGTH)), 'x'.repeat(MAX_ANALYSIS_NOTE_LENGTH));
  assert.equal(normalizeAnalysisNote('x'.repeat(MAX_ANALYSIS_NOTE_LENGTH + 1)), null);
});

test('a personal note can only target an activity in the user analysis list', () => {
  const analyses = [{ activityId: 'ride-1' }, { activityId: 'ride-2' }];
  assert.equal(hasAnalyzedActivity(analyses, 'ride-1'), true);
  assert.equal(hasAnalyzedActivity(analyses, 'ride-3'), false);
  assert.equal(hasAnalyzedActivity([], 'ride-1'), false);
  assert.equal(hasAnalyzedActivity(null, 'ride-1'), false);
});

test('analysis notes use account-scoped GraphQL reads, upserts, and deletes', async () => {
  const env = {};
  for (const name of ['NHOST_GRAPHQL_URL', 'NHOST_SUBDOMAIN', 'NHOST_REGION', 'NHOST_GRAPHQL_ADMIN_SECRET']) env[name] = process.env[name];
  const originalFetch = globalThis.fetch;
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  delete process.env.NHOST_GRAPHQL_ADMIN_SECRET;
  const requests = [];
  const noteRows = new Map([
    ['athlete-a\u0000ride-a', { activity_id: 'ride-a', note: 'Race pacing plan' }],
    ['athlete-a\u0000ride-b', { activity_id: 'ride-b', note: 'Cadence focus' }],
    ['athlete-b\u0000ride-a', { activity_id: 'ride-a', note: 'Different athlete note' }]
  ]);
  globalThis.fetch = async (_url, options) => {
    const request = { headers: options.headers, body: JSON.parse(options.body) };
    requests.push(request);
    const { query, variables } = request.body;
    const authenticatedUser = request.headers.Authorization === 'Bearer athlete-a-jwt' ? 'athlete-a' : 'athlete-b';
    let data = {};
    if (query.includes('delete_analysis_notes')) {
      const deleted = noteRows.delete(`${variables.userId}\u0000${variables.activityId}`);
      data = { delete_analysis_notes: { affected_rows: deleted ? 1 : 0 } };
    } else if (query.includes('insert_analysis_notes_one')) {
      const object = variables.object;
      noteRows.set(`${authenticatedUser}\u0000${object.activity_id}`, { activity_id: object.activity_id, note: object.note });
      data = { insert_analysis_notes_one: { activity_id: object.activity_id, note: object.note } };
    } else if (query.includes('analysis_notes(where:')) {
      const candidates = [...noteRows.entries()]
        .filter(([key]) => key.startsWith(`${variables.userId}\u0000`))
        .map(([, row]) => row);
      data = { analysis_notes: variables.activityIds ? candidates.filter((row) => variables.activityIds.includes(row.activity_id)) : candidates };
    }
    return { ok: true, status: 200, json: async () => ({ data }) };
  };

  try {
    await initStore();
    const result = await withGraphQLContext(async () => {
      setGraphQLAccessToken('athlete-a-jwt');
      const notes = await listAnalysisNotes('athlete-a', ['ride-a', 'ride-b']);
      const saved = await saveAnalysisNote('athlete-a', 'ride-a', 'Updated pacing plan');
      await deleteAnalysisNote('athlete-a', 'ride-b');
      const allNotes = await listAnalysisNotes('athlete-a');
      return { notes, saved, allNotes };
    });
    const otherAccount = await withGraphQLContext(async () => {
      setGraphQLAccessToken('athlete-b-jwt');
      return listAnalysisNotes('athlete-b', ['ride-a']);
    });
    assert.deepEqual(result.notes, { 'ride-a': 'Race pacing plan', 'ride-b': 'Cadence focus' });
    assert.deepEqual(result.saved, { activityId: 'ride-a', note: 'Updated pacing plan' });
    assert.deepEqual(result.allNotes, { 'ride-a': 'Updated pacing plan' });
    assert.deepEqual(otherAccount, { 'ride-a': 'Different athlete note' });
    assert.equal(requests.length, 5);
    for (const request of requests) {
      assert.equal(request.headers['x-hasura-admin-secret'], undefined);
      assert.match(request.headers.Authorization, /^Bearer athlete-[ab]-jwt$/);
    }
    assert.ok(requests.filter((request) => request.body.query.includes('analysis_notes(where:')).every((request) => /user_id: \{_eq: \$userId\}/.test(request.body.query)));
    const listRequest = requests.find((request) => request.body.query.includes('analysis_notes(where:') && request.body.variables.activityIds);
    assert.deepEqual(listRequest.body.variables, { userId: 'athlete-a', activityIds: ['ride-a', 'ride-b'] });
    const saveRequest = requests.find((request) => request.body.query.includes('insert_analysis_notes_one'));
    assert.deepEqual(saveRequest.body.variables.object, { activity_id: 'ride-a', note: 'Updated pacing plan' });
    assert.doesNotMatch(saveRequest.body.query, /user_state/);
    const deleteRequest = requests.find((request) => request.body.query.includes('delete_analysis_notes'));
    assert.deepEqual(deleteRequest.body.variables, { userId: 'athlete-a', activityId: 'ride-b' });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(env)) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
});

test('analysis list loads without notes when the analysis_notes table is not applied', async () => {
  const env = {};
  for (const name of ['NHOST_GRAPHQL_URL', 'NHOST_SUBDOMAIN', 'NHOST_REGION', 'NHOST_GRAPHQL_ADMIN_SECRET']) env[name] = process.env[name];
  const originalFetch = globalThis.fetch;
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  delete process.env.NHOST_GRAPHQL_ADMIN_SECRET;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return { ok: false, status: 400, json: async () => ({ errors: [{ message: 'field "analysis_notes" not found in type: query_root' }] }) };
  };
  try {
    await initStore();
    const notes = await withGraphQLContext(async () => {
      setGraphQLAccessToken('athlete-a-jwt');
      return listAnalysisNotes('athlete-a', ['ride-a']);
    });
    assert.deepEqual(notes, {});
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(env)) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
});
