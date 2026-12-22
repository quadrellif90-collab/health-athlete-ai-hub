import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  ACCOUNT_DELETION_CONFIRMATION,
  ACCOUNT_DELETION_TABLES,
  isValidAccountDeletionConfirmation
} from '../server/account-deletion.mjs';
import { deleteAccountData, initStore } from '../server/store.mjs';

test('cancellazione account: solo la frase esatta conferma', () => {
  assert.equal(ACCOUNT_DELETION_CONFIRMATION, 'ELIMINA IL MIO ACCOUNT');
  assert.equal(isValidAccountDeletionConfirmation({ confirmation: 'ELIMINA IL MIO ACCOUNT' }), true);
  for (const body of [
    null, undefined, {}, [], 'ELIMINA IL MIO ACCOUNT',
    { confirmation: 'elimina il mio account' },
    { confirmation: ' ELIMINA IL MIO ACCOUNT' },
    { confirmation: 'ELIMINA IL MIO ACCOUNT ' },
    { confirmation: 'ELIMINA' },
    { confirmation: true }
  ]) assert.equal(isValidAccountDeletionConfirmation(body), false, JSON.stringify(body));
});

test('cancellazione account: perimetro allineato a tutte le tabelle dei metadata', async () => {
  const metadata = await fs.readFile(new URL('../nhost/metadata/databases/default/tables.yaml', import.meta.url), 'utf8');
  const tables = [...metadata.matchAll(/^- table:\n\s+name: ([a-z_]+)/gm)].map((match) => match[1]);
  assert.ok(tables.length > 0);
  assert.deepEqual([...ACCOUNT_DELETION_TABLES].sort(), [...tables].sort());
});

test('cancellazione account GraphQL: una mutation admin con delete su ogni tabella utente', async () => {
  const saved = {};
  for (const name of ['NHOST_GRAPHQL_URL', 'NHOST_SUBDOMAIN', 'NHOST_REGION', 'NHOST_GRAPHQL_ADMIN_SECRET']) saved[name] = process.env[name];
  const originalFetch = globalThis.fetch;
  process.env.NHOST_GRAPHQL_URL = 'https://example.test/v1/graphql';
  process.env.NHOST_GRAPHQL_ADMIN_SECRET = 'test-only-secret';
  const requests = [];
  globalThis.fetch = async (_url, options) => {
    const request = { headers: options.headers, body: JSON.parse(options.body) };
    requests.push(request);
    let data;
    if (request.body.query.startsWith('query')) {
      data = {
        coach_athlete_links: [{ id: 'link-1' }],
        foods: [{ id: 'food-1' }],
        teams: [{ id: 'team-1' }]
      };
    } else {
      data = Object.fromEntries(ACCOUNT_DELETION_TABLES.map((table) => [table, { affected_rows: 1 }]));
      data.meals_food_refs = { affected_rows: 0 };
    }
    return { ok: true, status: 200, json: async () => ({ data }) };
  };
  try {
    await initStore();
    const result = await deleteAccountData('athlete-1');
    assert.equal(result.mode, 'graphql');
    assert.deepEqual(Object.keys(result.deleted).sort(), [...ACCOUNT_DELETION_TABLES].sort());
    assert.equal(requests.length, 2);
    for (const request of requests) {
      assert.equal(request.headers['x-hasura-admin-secret'], 'test-only-secret');
      assert.equal(request.headers.Authorization, undefined);
      assert.equal(request.body.variables.userId, 'athlete-1');
    }
    const mutation = requests[1].body.query;
    for (const table of ACCOUNT_DELETION_TABLES) {
      assert.match(mutation, new RegExp(`delete_${table}\\(`), `delete mancante per ${table}`);
    }
    assert.deepEqual(requests[1].body.variables.linkIds, ['link-1']);
    assert.deepEqual(requests[1].body.variables.foodIds, ['food-1']);
    assert.deepEqual(requests[1].body.variables.teamIds, ['team-1']);
    // Ordine FK: consensi prima dei link, pasti prima dei cibi, profilo ultimo.
    assert.ok(mutation.indexOf('delete_consents') < mutation.indexOf('delete_coach_athlete_links'));
    assert.ok(mutation.indexOf('delete_meals') < mutation.indexOf('delete_foods'));
    assert.ok(mutation.indexOf('delete_teams') < mutation.indexOf('delete_profiles'));
    assert.ok(mutation.indexOf('delete_user_state') < mutation.indexOf('delete_profiles'));
  } finally {
    globalThis.fetch = originalFetch;
    for (const [name, value] of Object.entries(saved)) value === undefined ? delete process.env[name] : process.env[name] = value;
  }
});
