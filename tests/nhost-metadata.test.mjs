import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const migrationDir = new URL('../nhost/migrations/default/', import.meta.url);
const metadataPath = new URL('../nhost/metadata/databases/default/tables.yaml', import.meta.url);
const migrationFolders = await fs.readdir(migrationDir, { withFileTypes: true });
const migration = (await Promise.all(migrationFolders
  .filter((entry) => entry.isDirectory())
  .map((entry) => fs.readFile(new URL(`${entry.name}/up.sql`, migrationDir), 'utf8')))).join('\n');
const metadata = await fs.readFile(metadataPath, 'utf8');
const tableSections = new Map(metadata.split(/(?=^- table:)/m).map((section) => [section.match(/name: ([a-z_]+)/)?.[1], section]));
const permissionBlock = (section, action) => section.match(new RegExp(`  ${action}_permissions:\\n([\\s\\S]*?)(?=\\n  (?:select|insert|update|delete)_permissions:|$)`))?.[1] || '';

test('tutte le tabelle applicative sono tracciate da Nhost GraphQL', () => {
  const tables = [...migration.matchAll(/create table if not exists ([a-z_]+)/gi)].map((match) => match[1]);
  assert.ok(tables.length > 0);
  for (const table of tables) assert.ok(tableSections.has(table), `metadata mancante per ${table}`);
});

test('le tabelle personali limitano la lettura al JWT utente', () => {
  for (const table of ['profiles', 'coaching_rules', 'integration_connections', 'activities', 'wellness', 'events', 'foods', 'meals', 'body_measurements', 'notes', 'analysis_notes', 'week_notes', 'week_tags', 'ai_providers', 'chat_threads', 'chat_messages', 'user_state']) {
    const section = tableSections.get(table);
    assert.ok(section, `metadata mancante per ${table}`);
    const select = permissionBlock(section, 'select');
    assert.match(select, /role: user/);
    assert.match(select, /_eq: X-Hasura-User-Id/);
  }
  assert.match(permissionBlock(tableSections.get('profiles'), 'select'), /id:\n\s+_eq: X-Hasura-User-Id/);
});

test('tutte le scritture dirette sono limitate al proprietario e il profilo non è cancellabile', () => {
  for (const [table, ownerField, actions] of [['profiles', 'id', ['insert', 'update']], ['coaching_rules', 'user_id', ['insert', 'update']], ['integration_connections', 'user_id', ['insert', 'update']], ['ai_providers', 'user_id', ['insert', 'update']], ['chat_threads', 'user_id', ['insert', 'update']], ['chat_messages', 'user_id', ['insert']], ['analysis_notes', 'user_id', ['insert', 'update']], ['week_notes', 'user_id', ['insert', 'update']], ['week_tags', 'user_id', ['insert', 'update']], ['user_state', 'user_id', ['insert', 'update']]]) {
    const section = tableSections.get(table);
    assert.ok(section, `metadata mancante per ${table}`);
    for (const action of actions) {
      const permission = permissionBlock(section, action);
      assert.ok(permission, `${table} deve avere ${action} per il flusso applicativo`);
      assert.match(permission, new RegExp(`${action === 'insert' ? 'check' : 'filter'}:[\\s\\S]*?${ownerField}:\\n\\s+_eq: X-Hasura-User-Id`), `${table} ${action} deve richiedere l'identità del proprietario`);
    }
    const insert = permissionBlock(section, 'insert');
    assert.match(insert, new RegExp(`set:[\\s\\S]*?${ownerField}: X-Hasura-User-Id`), `${table} insert deve assegnare l'identità dal JWT`);
    const deletion = permissionBlock(section, 'delete');
    if (table === 'profiles') assert.equal(deletion, '', 'eliminare il profilo causerebbe la cancellazione a cascata dei dati senza rimuovere l’identità Auth');
    else if (deletion) assert.match(deletion, new RegExp(`filter:[\\s\\S]*?${ownerField}:\\n\\s+_eq: X-Hasura-User-Id`), `${table} delete deve essere limitato al proprietario`);
  }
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



test('le note delle settimane sono indipendenti e vincolate a un account e a un periodo', () => {
  assert.match(migration, /create table if not exists week_notes/i);
  assert.match(migration, /primary key\s*\(user_id, period_start\)/i);
  assert.match(migration, /references profiles\(id\) on delete cascade/i);
  assert.match(migration, /period_start date not null/i);
  const section = tableSections.get('week_notes');
  assert.ok(section, 'week_notes deve essere tracciata da Nhost');
  assert.match(permissionBlock(section, 'select'), /user_id:\n\s+_eq: X-Hasura-User-Id/);
  assert.match(permissionBlock(section, 'update'), /columns: \[note\]/);
  assert.match(permissionBlock(section, 'delete'), /user_id:\n\s+_eq: X-Hasura-User-Id/);
});

test('le etichette delle settimane sono vincolate a un account, a un periodo e a due valori', () => {
  assert.match(migration, /create table if not exists week_tags/i);
  assert.match(migration, /primary key\s*\(user_id, period_start\)/i);
  assert.match(migration, /references profiles\(id\) on delete cascade/i);
  assert.match(migration, /tag in \('race', 'recovery'\)/i);
  const section = tableSections.get('week_tags');
  assert.ok(section, 'week_tags deve essere tracciata da Nhost');
  assert.match(permissionBlock(section, 'select'), /user_id:\n\s+_eq: X-Hasura-User-Id/);
  assert.match(permissionBlock(section, 'update'), /columns: \[tag\]/);
  assert.match(permissionBlock(section, 'delete'), /user_id:\n\s+_eq: X-Hasura-User-Id/);
});

test('le note delle analisi sono indipendenti e vincolate a un account e a un’attività', () => {
  assert.match(migration, /create table if not exists analysis_notes/i);
  assert.match(migration, /primary key\s*\(user_id, activity_id\)/i);
  assert.match(migration, /references profiles\(id\) on delete cascade/i);
  assert.match(migration, /char_length\(btrim\(note\)\) between 1 and 2000/i);
  const section = tableSections.get('analysis_notes');
  assert.ok(section, 'analysis_notes deve essere tracciata da Nhost');
  assert.match(permissionBlock(section, 'update'), /columns: \[note\]/);
  assert.match(permissionBlock(section, 'delete'), /user_id:\n\s+_eq: X-Hasura-User-Id/);
});
