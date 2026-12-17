import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const migrationPath = new URL('../nhost/migrations/default/1767225600000_create_app_schema/up.sql', import.meta.url);
const metadataPath = new URL('../nhost/metadata/databases/default/tables.yaml', import.meta.url);
const [migration, metadata] = await Promise.all([fs.readFile(migrationPath, 'utf8'), fs.readFile(metadataPath, 'utf8')]);
const tableSections = new Map(metadata.split(/(?=^- table:)/m).map((section) => [section.match(/name: ([a-z_]+)/)?.[1], section]));

test('tutte le tabelle applicative sono tracciate da Nhost GraphQL', () => {
  const tables = [...migration.matchAll(/create table if not exists ([a-z_]+)/gi)].map((match) => match[1]);
  assert.ok(tables.length > 0);
  for (const table of tables) assert.ok(tableSections.has(table), `metadata mancante per ${table}`);
});

test('le tabelle personali limitano la lettura al JWT utente', () => {
  for (const table of ['profiles', 'coaching_rules', 'integration_connections', 'activities', 'wellness', 'events', 'foods', 'meals', 'body_measurements', 'notes', 'ai_providers', 'chat_threads', 'chat_messages', 'user_state']) {
    const section = tableSections.get(table);
    assert.ok(section, `metadata mancante per ${table}`);
    assert.match(section, /role: user/);
    assert.match(section, /_eq: X-Hasura-User-Id/);
  }
  assert.match(tableSections.get('profiles'), /id:\n\s+_eq: X-Hasura-User-Id/);
});

test('le tabelle cross-account non concedono accesso diretto al ruolo user', () => {
  for (const table of ['teams', 'team_members', 'coach_athlete_links', 'consents', 'sync_runs', 'audit_log']) {
    const section = tableSections.get(table);
    assert.ok(section, `metadata mancante per ${table}`);
    assert.doesNotMatch(section, /permissions:/);
  }
});

test('i permessi user non espongono né consentono di scrivere credenziali cifrate', () => {
  for (const [table, secretColumns] of [
    ['integration_connections', ['encrypted_secret', 'encrypted_token', 'encrypted_refresh']],
    ['ai_providers', ['encrypted_api_key']]
  ]) {
    const section = tableSections.get(table);
    for (const column of secretColumns) assert.doesNotMatch(section, new RegExp(`\\\\b${column}\\\\b`));
  }
});
