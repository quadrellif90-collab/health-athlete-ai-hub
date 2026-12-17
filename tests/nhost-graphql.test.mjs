import test from 'node:test';
import assert from 'node:assert/strict';
import { graphQLRequest, setGraphQLAccessToken, withGraphQLAdmin, withGraphQLContext } from '../server/nhost-graphql.mjs';

const saved = {};
for (const name of ['NHOST_GRAPHQL_URL', 'NHOST_SUBDOMAIN', 'NHOST_REGION', 'NHOST_GRAPHQL_ADMIN_SECRET']) saved[name] = process.env[name];
const originalFetch = globalThis.fetch;

test('GraphQL uses the access token isolated to each concurrent request', async () => {
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  delete process.env.NHOST_GRAPHQL_ADMIN_SECRET;
  const headers = [];
  globalThis.fetch = async (_url, options) => {
    headers.push(options.headers);
    await new Promise((resolve) => setTimeout(resolve, options.headers.Authorization.endsWith('alpha') ? 5 : 0));
    return { ok: true, status: 200, json: async () => ({ data: { ok: true } }) };
  };
  try {
    await Promise.all(['alpha', 'beta'].map((token) => withGraphQLContext(async () => {
      setGraphQLAccessToken(token);
      await graphQLRequest('query { __typename }');
    })));
    assert.deepEqual(headers.map((entry) => entry.Authorization).sort(), ['Bearer alpha', 'Bearer beta']);
    assert.ok(headers.every((entry) => !entry['x-hasura-admin-secret']));
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(saved)) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
});

test('GraphQL rejects an unauthenticated user request without making a network call', async () => {
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('fetch should not run'); };
  try {
    await assert.rejects(withGraphQLContext(() => graphQLRequest('query { __typename }')), /Sessione GraphQL utente mancante/);
  } finally {
    globalThis.fetch = previousFetch;
    for (const [name, value] of Object.entries(saved)) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
});

test('GraphQL admin secret is only attached inside an explicit admin context', async () => {
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  process.env.NHOST_GRAPHQL_ADMIN_SECRET = 'test-only-secret';
  const headers = [];
  globalThis.fetch = async (_url, options) => {
    headers.push(options.headers);
    return { ok: true, status: 200, json: async () => ({ data: { ok: true } }) };
  };
  try {
    await withGraphQLAdmin(() => graphQLRequest('query { __typename }'));
    assert.equal(headers[0]['x-hasura-admin-secret'], 'test-only-secret');
    assert.equal(headers[0].Authorization, undefined);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(saved)) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
});
