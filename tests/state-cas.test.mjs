import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { getStateWithVersion, initStore, saveState, withStateVersionContext } from '../server/store.mjs';
import { setGraphQLAccessToken, withGraphQLContext } from '../server/nhost-graphql.mjs';
import { isMissingStateVersionColumn, normalizeStateVersion } from '../server/state-cas.mjs';

const ENV_KEYS = ['NHOST_GRAPHQL_URL', 'NHOST_SUBDOMAIN', 'NHOST_REGION', 'NHOST_GRAPHQL_ADMIN_SECRET'];

/** Avvia lo store GraphQL con fetch mockata; handler(query, variables) -> {data} o {errors}. */
async function withMockGraphQL(handler, run) {
  const saved = {};
  for (const name of ENV_KEYS) saved[name] = process.env[name];
  const originalFetch = globalThis.fetch;
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  process.env.NHOST_GRAPHQL_ADMIN_SECRET = 'test-only-secret';
  const requests = [];
  globalThis.fetch = async (_url, options) => {
    const request = { headers: options.headers, body: JSON.parse(options.body) };
    requests.push(request);
    const payload = handler(request.body.query, request.body.variables, request);
    return { ok: !payload.errors, status: payload.errors ? 400 : 200, json: async () => payload };
  };
  try {
    await initStore();
    return await withGraphQLContext(() => withStateVersionContext(async () => {
      setGraphQLAccessToken('athlete-jwt');
      return run(requests);
    }));
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(saved)) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
}

test('CAS stato: helpers puri (versione, colonna mancante)', () => {
  assert.equal(normalizeStateVersion(3), 3);
  assert.equal(normalizeStateVersion(0), 0);
  assert.equal(normalizeStateVersion(null), null);
  assert.equal(normalizeStateVersion(-1), null);
  assert.equal(normalizeStateVersion(1.5), null);
  assert.equal(isMissingStateVersionColumn({ graphqlMessages: ["field 'version' not found in type: 'user_state'"] }), true);
  assert.equal(isMissingStateVersionColumn({ graphqlMessages: ['column version does not exist'] }), true);
  assert.equal(isMissingStateVersionColumn({ graphqlMessages: ['permission denied'] }), false);
  assert.equal(isMissingStateVersionColumn(new Error('boom')), false);
});

test('CAS stato: lettura con versione e scrittura condizionata', async () => {
  await withMockGraphQL((query) => {
    if (query.includes('user_state(where') && query.startsWith('query')) {
      return { data: { user_state: [{ data: { profile: { name: 'A' } }, version: 7 }] } };
    }
    if (query.includes('update_user_state')) return { data: { update_user_state: { affected_rows: 1 } } };
    throw new Error(`Query inattesa: ${query}`);
  }, async (requests) => {
    const { state, version } = await getStateWithVersion('athlete-1');
    assert.equal(version, 7);
    assert.equal(state.profile.name, 'A');
    const saved = await saveState('athlete-1', { profile: { name: 'B' } });
    assert.equal(saved, 8);
    const update = requests.find((r) => r.body.query.includes('update_user_state'));
    assert.match(update.body.query, /version: \{_eq: \$expected\}/);
    assert.equal(update.body.variables.expected, 7);
    assert.equal(update.body.variables.set.version, 8);
    assert.equal(update.body.variables.set.data.profile.name, 'B');
    assert.ok(update.body.variables.set.updated_at);
  });
});

test('CAS stato: conflitto 409, nessuna scrittura applicata', async () => {
  await withMockGraphQL((query) => {
    if (query.startsWith('query')) return { data: { user_state: [{ data: {}, version: 3 }] } };
    if (query.includes('update_user_state')) return { data: { update_user_state: { affected_rows: 0 } } };
    throw new Error(`Query inattesa: ${query}`);
  }, async () => {
    await getStateWithVersion('athlete-1');
    await assert.rejects(
      () => saveState('athlete-1', { profile: { name: 'B' } }),
      (err) => err.status === 409 && err.code === 'state_conflict' && /altra sessione/.test(err.message)
    );
    // Anche con atteso esplicito vecchio (client rimasto indietro).
    await assert.rejects(
      () => saveState('athlete-1', { profile: { name: 'C' } }, { expectedVersion: 2 }),
      (err) => err.status === 409
    );
  });
});

test('CAS stato: riga assente = versione 0, insert a 1, race = 409', async () => {
  let insertAttempts = 0;
  await withMockGraphQL((query) => {
    if (query.startsWith('query')) return { data: { user_state: [] } };
    if (query.includes('insert_user_state_one')) {
      insertAttempts += 1;
      if (insertAttempts === 1) return { data: { insert_user_state_one: { user_id: 'athlete-1', version: 1 } } };
      return { errors: [{ message: 'Uniqueness violation. duplicate key value violates unique constraint "user_state_pkey"' }] };
    }
    throw new Error(`Query inattesa: ${query}`);
  }, async (requests) => {
    const { version } = await getStateWithVersion('athlete-1');
    assert.equal(version, 0);
    assert.equal(await saveState('athlete-1', {}), 1);
    const insert = requests.find((r) => r.body.query.includes('insert_user_state_one'));
    assert.equal(insert.body.variables.object.version, 1);
    assert.equal(insert.body.variables.object.user_id, undefined, 'contesto utente: preset Hasura');
    await assert.rejects(
      () => saveState('athlete-1', {}, { expectedVersion: 0 }),
      (err) => err.status === 409 && err.code === 'state_conflict'
    );
  });
});

test('CAS stato: senza atteso noto bump atomico con _inc', async () => {
  await withMockGraphQL((query) => {
    if (query.includes('update_user_state')) {
      return { data: { update_user_state: { affected_rows: 1, returning: [{ version: 12 }] } } };
    }
    throw new Error(`Query inattesa: ${query}`);
  }, async (requests) => {
    assert.equal(await saveState('athlete-1', { profile: { name: 'B' } }), 12);
    assert.match(requests[0].body.query, /_inc: \{version: 1\}/);
  });
});

test('CAS stato: fallback legacy finché migrazione/metadata non applicati', async () => {
  await withMockGraphQL((query) => {
    if (query.startsWith('query') && query.includes('data version')) {
      return { errors: [{ message: "field 'version' not found in type: 'user_state'" }] };
    }
    if (query.startsWith('query')) return { data: { user_state: [{ data: { profile: { name: 'A' } } }] } };
    if (query.includes('insert_user_state_one')) return { data: { insert_user_state_one: { user_id: 'athlete-1' } } };
    throw new Error(`Query inattesa: ${query}`);
  }, async (requests) => {
    const first = await getStateWithVersion('athlete-1');
    assert.equal(first.version, null, 'legacy dichiarato, nessun controllo inventato');
    assert.equal(first.state.profile.name, 'A');
    assert.equal(await saveState('athlete-1', { profile: { name: 'B' } }), null);
    const upsert = requests.find((r) => r.body.query.includes('insert_user_state_one'));
    assert.match(upsert.body.query, /on_conflict/);
    assert.equal(upsert.body.variables.object.version, undefined);
    // Esito ricordato: la seconda lettura non riprova la query con version.
    const before = requests.length;
    await getStateWithVersion('athlete-1');
    assert.equal(requests.length, before + 1);
    assert.doesNotMatch(requests[requests.length - 1].body.query, /data version/);
  });
});

test('CAS stato: migrazione additiva reversibile e metadata allineati', async () => {
  const up = await fs.readFile(new URL('../nhost/migrations/default/1767571200000_user_state_version/up.sql', import.meta.url), 'utf8');
  const down = await fs.readFile(new URL('../nhost/migrations/default/1767571200000_user_state_version/down.sql', import.meta.url), 'utf8');
  assert.match(up, /add column if not exists version bigint not null default 1/i);
  assert.match(up, /check \(version >= 1\)/i);
  assert.match(down, /drop column if exists version/i);
  const metadata = await fs.readFile(new URL('../nhost/metadata/databases/default/tables.yaml', import.meta.url), 'utf8');
  const section = metadata.split(/(?=^- table:)/m).find((s) => /name: user_state/.test(s));
  assert.ok(section, 'metadata user_state presente');
  assert.match(section, /columns: \[user_id, data, updated_at, version\]/);
  assert.match(section, /columns: \[data, version\]/);
  assert.match(section, /columns: \[data, version, updated_at\]/);
});

test('CAS stato: fallback totale anche con messaggio GraphQL generico (bug settimana 502)', async () => {
  await withMockGraphQL((query) => {
    if (query.startsWith('query') && query.includes('data version')) {
      return { errors: [{ message: 'permission denied: field not accessible for role user' }] };
    }
    if (query.startsWith('query')) return { data: { user_state: [{ data: { profile: { name: 'A' } } }] } };
    if (query.includes('update_user_state')) return { errors: [{ message: 'field not accessible' }] };
    if (query.includes('insert_user_state_one')) return { data: { insert_user_state_one: { user_id: 'athlete-1' } } };
    throw new Error(`Query inattesa: ${query}`);
  }, async () => {
    const { state, version } = await getStateWithVersion('athlete-1');
    assert.equal(version, null);
    assert.equal(state.profile.name, 'A');
    assert.equal(await saveState('athlete-1', { profile: { name: 'B' } }, { expectedVersion: 5 }), null);
  });
});
