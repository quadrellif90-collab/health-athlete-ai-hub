import test from 'node:test';
import assert from 'node:assert/strict';
import {
  initStore, restoreBackupNotes,
  listAnalysisNotes, listWeekNotes, listWeekTags,
  saveAnalysisNote, saveWeekNote, saveWeekTag
} from '../server/store.mjs';
import { setGraphQLAccessToken, withGraphQLContext } from '../server/nhost-graphql.mjs';

const ENV_NAMES = ['NHOST_GRAPHQL_URL', 'NHOST_SUBDOMAIN', 'NHOST_REGION', 'NHOST_GRAPHQL_ADMIN_SECRET', 'NODE_ENV', 'DEMO_MODE'];

function saveEnv() {
  const env = {};
  for (const name of ENV_NAMES) env[name] = process.env[name];
  return env;
}
function restoreEnv(env) {
  for (const [name, value] of Object.entries(env)) value === undefined ? delete process.env[name] : process.env[name] = value;
}

test('ripristino note ed etichette in memoria: sostituisce solo le categorie richieste per l’utente', async () => {
  const env = saveEnv();
  for (const name of ['NHOST_GRAPHQL_URL', 'NHOST_SUBDOMAIN', 'NHOST_REGION', 'NHOST_GRAPHQL_ADMIN_SECRET']) delete process.env[name];
  process.env.NODE_ENV = 'development';
  process.env.DEMO_MODE = 'true';
  try {
    await initStore();
    await saveAnalysisNote('user-a', 'ride-old', 'Vecchia analisi');
    await saveAnalysisNote('user-b', 'ride-old', 'Analisi di B');
    await saveWeekNote('user-a', '2026-12-07', 'Vecchia settimana');
    await saveWeekNote('user-b', '2026-12-07', 'Settimana di B');
    await saveWeekTag('user-a', '2026-12-07', 'race');
    await saveWeekTag('user-b', '2026-12-07', 'race');

    const restored = await restoreBackupNotes('user-a', {
      analysisNotes: { 'ride-new': 'Nuova analisi' },
      weekNotes: { '2026-12-14': 'Nuova settimana' },
      weekTags: { '2026-12-14': 'recovery' }
    });
    assert.deepEqual(restored, { ok: true, counts: { analysisNotes: 1, weekNotes: 1, weekTags: 1 } });
    assert.deepEqual(await listAnalysisNotes('user-a'), { 'ride-new': 'Nuova analisi' });
    assert.deepEqual(await listWeekNotes('user-a'), { '2026-12-14': 'Nuova settimana' });
    assert.deepEqual(await listWeekTags('user-a'), { '2026-12-14': 'recovery' });
    assert.deepEqual(await listAnalysisNotes('user-b'), { 'ride-old': 'Analisi di B' });
    assert.deepEqual(await listWeekNotes('user-b'), { '2026-12-07': 'Settimana di B' });
    assert.deepEqual(await listWeekTags('user-b'), { '2026-12-07': 'race' });

    const tagsOnly = await restoreBackupNotes('user-a', { weekTags: { '2026-12-21': 'race' } });
    assert.deepEqual(tagsOnly, { ok: true, counts: { analysisNotes: 0, weekNotes: 0, weekTags: 1 } });
    assert.deepEqual(await listWeekTags('user-a'), { '2026-12-21': 'race' });
    assert.deepEqual(await listAnalysisNotes('user-a'), { 'ride-new': 'Nuova analisi' }, 'categorie non richieste restano');
    assert.deepEqual(await listWeekNotes('user-a'), { '2026-12-14': 'Nuova settimana' });

    const cleared = await restoreBackupNotes('user-a', { weekNotes: {}, weekTags: {} });
    assert.equal(cleared.ok, true);
    assert.deepEqual(await listWeekNotes('user-a'), {});
    assert.deepEqual(await listWeekTags('user-a'), {});
  } finally {
    restoreEnv(env);
  }
});

test('ripristino note in GraphQL: se le tabelle mancano non scrive nulla e lo segnala', async () => {
  const env = saveEnv();
  const originalFetch = globalThis.fetch;
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  delete process.env.NHOST_GRAPHQL_ADMIN_SECRET;
  const queries = [];
  globalThis.fetch = async (_url, options) => {
    queries.push(JSON.parse(options.body).query);
    return { ok: false, status: 400, json: async () => ({ errors: [{ message: 'field "week_notes" not found in type: query_root' }] }) };
  };
  try {
    await initStore();
    const result = await withGraphQLContext(async () => {
      setGraphQLAccessToken('athlete-a-jwt');
      return restoreBackupNotes('athlete-a', { weekNotes: { '2026-12-14': 'Settimana' } });
    });
    assert.equal(result.ok, false);
    assert.equal(result.unavailable, true);
    assert.equal(queries.length, 1, 'solo la verifica preliminare, nessuna mutazione');
    assert.match(queries[0], /week_notes\(where: \{user_id: \{_eq: \$userId\}\}/);
    assert.doesNotMatch(queries[0], /delete_|insert_/);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(env);
  }
});

test('ripristino note in GraphQL: sostituisce le categorie con mutazioni dell’utente', async () => {
  const env = saveEnv();
  const originalFetch = globalThis.fetch;
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  delete process.env.NHOST_GRAPHQL_ADMIN_SECRET;
  const requests = [];
  globalThis.fetch = async (_url, options) => {
    const request = { headers: options.headers, body: JSON.parse(options.body) };
    requests.push(request);
    const { query, variables } = request.body;
    let data = {};
    if (query.includes('delete_analysis_notes')) data = { delete_analysis_notes: { affected_rows: 1 } };
    else if (query.includes('insert_analysis_notes')) data = { insert_analysis_notes: { affected_rows: variables.objects.length } };
    else if (query.includes('delete_week_notes')) data = { delete_week_notes: { affected_rows: 1 } };
    else if (query.includes('insert_week_notes')) data = { insert_week_notes: { affected_rows: variables.objects.length } };
    else if (query.includes('delete_week_tags')) data = { delete_week_tags: { affected_rows: 1 } };
    else if (query.includes('insert_week_tags')) data = { insert_week_tags: { affected_rows: variables.objects.length } };
    else data = { analysis_notes: [], week_notes: [], week_tags: [] };
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  try {
    await initStore();
    const result = await withGraphQLContext(async () => {
      setGraphQLAccessToken('athlete-a-jwt');
      return restoreBackupNotes('athlete-a', {
        analysisNotes: { 'ride-1': 'Nota analisi' },
        weekNotes: { '2026-12-14': 'Nota settimana' },
        weekTags: { '2026-12-14': 'race' }
      });
    });
    assert.equal(result.ok, true);
    assert.deepEqual(result.counts, { analysisNotes: 1, weekNotes: 1, weekTags: 1 });
    const queries = requests.map((request) => request.body.query);
    assert.match(queries[0], /analysis_notes\(where: \{user_id: \{_eq: \$userId\}\}/);
    assert.match(queries[0], /week_notes\(where: \{user_id: \{_eq: \$userId\}\}/);
    assert.match(queries[0], /week_tags\(where: \{user_id: \{_eq: \$userId\}\}/);
    for (const table of ['analysis_notes', 'week_notes', 'week_tags']) {
      assert.ok(queries.some((query) => query.includes(`delete_${table}(where: {user_id: {_eq: $userId}})`)), `delete ${table}`);
      assert.ok(queries.some((query) => query.includes(`insert_${table}(objects: $objects)`)), `insert ${table}`);
    }
    assert.deepEqual(requests.find((request) => request.body.query.includes('insert_analysis_notes')).body.variables.objects, [{ activity_id: 'ride-1', note: 'Nota analisi' }]);
    assert.deepEqual(requests.find((request) => request.body.query.includes('insert_week_notes')).body.variables.objects, [{ period_start: '2026-12-14', note: 'Nota settimana' }]);
    assert.deepEqual(requests.find((request) => request.body.query.includes('insert_week_tags')).body.variables.objects, [{ period_start: '2026-12-14', tag: 'race' }]);
    for (const request of requests) {
      assert.equal(request.headers['x-hasura-admin-secret'], undefined);
      assert.match(request.headers.Authorization, /^Bearer athlete-a-jwt$/);
    }
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv(env);
  }
});
