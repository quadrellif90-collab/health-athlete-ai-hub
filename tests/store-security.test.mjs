import test from 'node:test';
import assert from 'node:assert/strict';
import { getAiProvider, getConnection, initStore, joinTeam, listAiProviders, saveAiProvider, saveConnection, saveState } from '../server/store.mjs';
import { setGraphQLAccessToken, withGraphQLAdmin, withGraphQLContext } from '../server/nhost-graphql.mjs';
import { encryptSecret } from '../server/security.mjs';
import { serializeTokenBlob } from '../server/mcp-oauth.mjs';

const saved = {};
for (const name of ['NHOST_GRAPHQL_URL', 'NHOST_SUBDOMAIN', 'NHOST_REGION', 'NHOST_GRAPHQL_ADMIN_SECRET']) saved[name] = process.env[name];
const originalFetch = globalThis.fetch;

test('encrypted provider secrets use scoped server-admin reads and writes', async () => {
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  process.env.NHOST_GRAPHQL_ADMIN_SECRET = 'test-only-secret';
  const requests = [];
  // Blob OAuth cifrato come in produzione: la lista lo riconosce senza
  // restituire al browser né la chiave né il token.
  const oauthCipher = encryptSecret(serializeTokenBlob({ accessToken: 'sk-ant-oat01-test', refreshToken: 'sk-ant-ort01-test', expiresAt: Date.now() + 3600_000 }));
  globalThis.fetch = async (_url, options) => {
    const request = { headers: options.headers, body: JSON.parse(options.body) };
    requests.push(request);
    const query = request.body.query;
    let data = {};
    if (query.includes('insert_integration_connections_one')) {
      data = { insert_integration_connections_one: { id: 'connection-1' } };
    } else if (query.includes('integration_connections(')) {
      data = { integration_connections: [{ id: 'connection-1', user_id: 'athlete-1', provider: 'intervals', category: 'training', auth_type: 'api_key', scopes: [], status: 'connected', encrypted_secret: 'ciphertext' }] };
    } else if (query.includes('insert_ai_providers_one')) {
      const object = request.body.variables.object;
      data = { insert_ai_providers_one: { id: 'provider-2', name: object.name, kind: object.kind, base_url: object.base_url, model: object.model, encrypted_api_key: object.encrypted_api_key } };
    } else if (query.includes('ai_providers(')) {
      data = { ai_providers: [
        { id: 'provider-1', user_id: 'athlete-1', name: 'private', kind: 'openai', base_url: null, model: null, encrypted_api_key: 'ciphertext' },
        { id: 'provider-oauth', user_id: 'athlete-1', name: 'Claude OAuth', kind: 'anthropic', base_url: null, model: null, encrypted_api_key: oauthCipher }
      ] };
    }
    return { ok: true, status: 200, json: async () => ({ data }) };
  };

  try {
    await initStore();
    const results = await withGraphQLContext(async () => {
      setGraphQLAccessToken('athlete-jwt');
      return {
        connection: await getConnection('athlete-1', 'intervals'),
        provider: await getAiProvider('athlete-1', 'provider-1'),
        providers: await listAiProviders('athlete-1'),
        savedConnection: await saveConnection('athlete-1', 'intervals', { encryptedSecret: 'new-ciphertext' }),
        savedProvider: await saveAiProvider('athlete-1', { name: 'private', kind: 'openai', encryptedApiKey: 'new-api-ciphertext' })
      };
    });

    assert.equal(results.connection.encryptedSecret, 'ciphertext');
    assert.equal(results.provider.encryptedApiKey, 'ciphertext');
    assert.deepEqual(results.providers, [
      { id: 'provider-1', name: 'private', kind: 'openai', baseUrl: null, model: null, hasKey: true, oauth: false },
      { id: 'provider-oauth', name: 'Claude OAuth', kind: 'anthropic', baseUrl: null, model: null, hasKey: true, oauth: true }
    ]);
    assert.ok(!JSON.stringify(results.providers).includes('sk-ant-oat01-test'), 'il token OAuth non esce dal server');
    assert.equal(results.savedConnection.encryptedSecret, undefined);
    assert.equal(results.savedProvider.hasKey, true);
    const adminRequests = requests.filter((request) => request.headers['x-hasura-admin-secret']);
    assert.equal(adminRequests.length, 7);
    assert.equal(requests.length, 8);
    for (const request of adminRequests) {
      assert.equal(request.headers['x-hasura-admin-secret'], 'test-only-secret');
      assert.equal(request.headers.Authorization, undefined);
      if (request.body.query.includes('insert_')) {
        assert.equal(request.body.variables.object.user_id, 'athlete-1');
      } else {
        assert.match(request.body.query, /user_id: \{_eq: \$userId\}/);
        assert.equal(request.body.variables.userId, 'athlete-1');
      }
    }
    const publicListRequest = requests.find((request) => !request.headers['x-hasura-admin-secret']);
    assert.equal(publicListRequest.headers.Authorization, 'Bearer athlete-jwt');
    assert.doesNotMatch(publicListRequest.body.query, /encrypted_(?:secret|token|refresh|api_key)/);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(saved)) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
});



test('team join does not disclose the reusable invite code', async () => {
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  process.env.NHOST_GRAPHQL_ADMIN_SECRET = 'test-only-secret';
  const requests = [];
  globalThis.fetch = async (_url, options) => {
    const request = { headers: options.headers, body: JSON.parse(options.body) };
    requests.push(request);
    const query = request.body.query;
    let data;
    if (query.includes('teams(where: {invite_code:')) {
      assert.doesNotMatch(query, /owner_id invite_code created_at/);
      data = { teams: [{ id: 'team-1', name: 'Riso', owner_id: 'owner-1', invite_code: 'reusable-secret', created_at: '2026-01-01T00:00:00Z' }] };
    } else if (query.includes('team_members(where:')) {
      data = { team_members: [] };
    } else if (query.includes('insert_team_members_one')) {
      data = { insert_team_members_one: { team_id: 'team-1' } };
    } else {
      assert.fail(`Query GraphQL inattesa: ${query}`);
    }
    return { ok: true, status: 200, json: async () => ({ data }) };
  };

  try {
    await initStore();
    const joined = await joinTeam('member-1', 'JOIN-CODE');
    assert.deepEqual(joined, { id: 'team-1', name: 'Riso', ownerId: 'owner-1', createdAt: '2026-01-01T00:00:00Z' });
    assert.equal(JSON.stringify(joined).includes('reusable-secret'), false);
    assert.equal(requests.length, 3);
    assert.equal(requests[1].body.variables.userId, 'member-1');
    assert.equal(requests[2].body.variables.object.user_id, 'member-1');
    for (const request of requests) {
      assert.equal(request.headers['x-hasura-admin-secret'], 'test-only-secret');
      assert.equal(request.headers.Authorization, undefined);
    }
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(saved)) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
});


test('saveState senza atteso: bump CAS con _inc, admin e utente scoped', async () => {
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  process.env.NHOST_GRAPHQL_ADMIN_SECRET = 'test-only-secret';
  const requests = [];
  globalThis.fetch = async (_url, options) => {
    requests.push({ headers: options.headers, body: JSON.parse(options.body) });
    return { ok: true, status: 200, json: async () => ({ data: { update_user_state: { affected_rows: 1, returning: [{ version: 5 }] } } }) };
  };
  try {
    await initStore();
    assert.equal(await withGraphQLAdmin(() => saveState('athlete-1', { profile: { name: 'A' } })), 5);
    await withGraphQLContext(async () => {
      setGraphQLAccessToken('athlete-jwt');
      assert.equal(await saveState('athlete-1', { profile: { name: 'A' } }), 5);
    });
    assert.equal(requests.length, 2);
    assert.equal(requests[0].headers['x-hasura-admin-secret'], 'test-only-secret');
    assert.equal(requests[1].headers.Authorization, 'Bearer athlete-jwt');
    assert.equal(requests[1].headers['x-hasura-admin-secret'], undefined);
    for (const request of requests) {
      assert.match(request.body.query, /update_user_state\(where: \{user_id: \{_eq: \$userId\}\}/);
      assert.match(request.body.query, /_inc: \{version: 1\}/);
      assert.equal(request.body.variables.userId, 'athlete-1');
      assert.ok(request.body.variables.set.data);
    }
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(saved)) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
});
