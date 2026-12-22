import test from 'node:test';
import assert from 'node:assert/strict';
import { WEEK_TAGS, weekTag, weekTagLabel } from '../web/src/week-tags.mjs';
import { normalizeWeekTag } from '../server/week-tags.mjs';
import { deleteWeekTag, initStore, listWeekTags, saveWeekTag } from '../server/store.mjs';
import { setGraphQLAccessToken, withGraphQLContext } from '../server/nhost-graphql.mjs';

test('week tags accept only race and recovery labels', () => {
  assert.deepEqual(WEEK_TAGS, ['race', 'recovery']);
  assert.equal(normalizeWeekTag(' race '), 'race');
  assert.equal(normalizeWeekTag('recovery'), 'recovery');
  assert.equal(normalizeWeekTag('Race'), null);
  assert.equal(normalizeWeekTag('taper'), null);
  assert.equal(normalizeWeekTag(''), null);
  assert.equal(normalizeWeekTag(42), null);

  assert.equal(weekTag('race'), 'race');
  assert.equal(weekTag('  '), '');
  assert.equal(weekTag(null), '');
  assert.equal(weekTagLabel('race'), 'Gara');
  assert.equal(weekTagLabel('recovery'), 'Scarico');
  assert.equal(weekTagLabel('taper'), '');
});

test('week tags use account-scoped GraphQL reads, upserts, and deletes', async () => {
  const env = {};
  for (const name of ['NHOST_GRAPHQL_URL', 'NHOST_SUBDOMAIN', 'NHOST_REGION', 'NHOST_GRAPHQL_ADMIN_SECRET']) env[name] = process.env[name];
  const originalFetch = globalThis.fetch;
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  delete process.env.NHOST_GRAPHQL_ADMIN_SECRET;
  const requests = [];
  const tagRows = new Map([
    ['athlete-a\u00002026-05-04', { period_start: '2026-05-04', tag: 'race' }],
    ['athlete-a\u00002026-04-27', { period_start: '2026-04-27', tag: 'recovery' }],
    ['athlete-b\u00002026-05-04', { period_start: '2026-05-04', tag: 'recovery' }]
  ]);
  globalThis.fetch = async (_url, options) => {
    const request = { headers: options.headers, body: JSON.parse(options.body) };
    requests.push(request);
    const { query, variables } = request.body;
    const authenticatedUser = request.headers.Authorization === 'Bearer athlete-a-jwt' ? 'athlete-a' : 'athlete-b';
    let data = {};
    if (query.includes('delete_week_tags')) {
      const deleted = tagRows.delete(`${variables.userId}\u0000${variables.periodStart}`);
      data = { delete_week_tags: { affected_rows: deleted ? 1 : 0 } };
    } else if (query.includes('insert_week_tags_one')) {
      const object = variables.object;
      tagRows.set(`${authenticatedUser}\u0000${object.period_start}`, { period_start: object.period_start, tag: object.tag });
      data = { insert_week_tags_one: { period_start: object.period_start, tag: object.tag } };
    } else if (query.includes('week_tags(where:')) {
      const candidates = [...tagRows.entries()]
        .filter(([key]) => key.startsWith(`${variables.userId}\u0000`))
        .map(([, row]) => row);
      data = { week_tags: variables.periodStarts ? candidates.filter((row) => variables.periodStarts.includes(row.period_start)) : candidates };
    }
    return { ok: true, status: 200, json: async () => ({ data }) };
  };

  try {
    await initStore();
    const result = await withGraphQLContext(async () => {
      setGraphQLAccessToken('athlete-a-jwt');
      const tags = await listWeekTags('athlete-a', ['2026-05-04', '2026-04-27', '2026-05-04']);
      const saved = await saveWeekTag('athlete-a', '2026-05-04', 'recovery');
      await deleteWeekTag('athlete-a', '2026-04-27');
      const allTags = await listWeekTags('athlete-a');
      return { tags, saved, allTags };
    });
    const otherAccount = await withGraphQLContext(async () => {
      setGraphQLAccessToken('athlete-b-jwt');
      return listWeekTags('athlete-b', ['2026-05-04']);
    });
    assert.deepEqual(result.tags, { '2026-05-04': 'race', '2026-04-27': 'recovery' });
    assert.deepEqual(result.saved, { periodStart: '2026-05-04', tag: 'recovery' });
    assert.deepEqual(result.allTags, { '2026-05-04': 'recovery' });
    assert.deepEqual(otherAccount, { '2026-05-04': 'recovery' });
    assert.equal(requests.length, 5);
    const listRequest = requests.find((request) => request.body.query.includes('week_tags(where:') && request.body.variables.periodStarts);
    assert.deepEqual(listRequest.body.variables, { userId: 'athlete-a', periodStarts: ['2026-05-04', '2026-04-27'] });
    const saveRequest = requests.find((request) => request.body.query.includes('insert_week_tags_one'));
    assert.deepEqual(saveRequest.body.variables.object, { period_start: '2026-05-04', tag: 'recovery' });
    const deleteRequest = requests.find((request) => request.body.query.includes('delete_week_tags'));
    assert.deepEqual(deleteRequest.body.variables, { userId: 'athlete-a', periodStart: '2026-04-27' });
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(env)) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
});
