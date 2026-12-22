import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_VERSION } from '../server/version.mjs';

// Allineamento versione: fonte unica server/version.mjs (health, MCP,
// Sentry) e package/lockfile root+web devono coincidere.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = (rel) => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

test('versione 1.1.0 allineata in package e lockfile root+web', () => {
  assert.equal(APP_VERSION, '1.1.0');
  for (const rel of ['package.json', 'web/package.json']) {
    assert.equal(json(rel).version, APP_VERSION, rel);
  }
  for (const rel of ['package-lock.json', 'web/package-lock.json']) {
    const lock = json(rel);
    assert.equal(lock.version, APP_VERSION, rel);
    assert.equal(lock.packages[''].version, APP_VERSION, rel);
  }
});

test('nessuna versione applicativa hardcoded fuori da server/version.mjs', () => {
  for (const rel of ['server.mjs', 'server/mcp-sources.mjs', 'server/mcp-oauth.mjs']) {
    const text = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(text.includes('APP_VERSION'), rel);
    assert.ok(!/version: '\d+\.\d+\.\d+'/.test(text), rel);
    assert.ok(!/APP_VERSION = '/.test(text), rel);
  }
});
