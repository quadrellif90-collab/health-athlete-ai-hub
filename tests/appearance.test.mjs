import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  APPEARANCE_STORAGE_KEY, DENSITY_CHOICES, THEME_CHOICES,
  normalizeAppearance, parseAppearance, readAppearance, resolveTheme, serializeAppearance, themeColor, writeAppearance
} from '../web/src/appearance.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(root, 'web/src/styles.css'), 'utf8');
const html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'web/src/main.tsx'), 'utf8');

test('aspetto: default, normalizzazione e scelta di tema e densità', () => {
  assert.deepEqual(normalizeAppearance(null), { theme: 'auto', density: 'comfortable' });
  assert.deepEqual(normalizeAppearance({ theme: 'dark', density: 'compact' }), { theme: 'dark', density: 'compact' });
  assert.deepEqual(normalizeAppearance({ theme: 'blu', density: 'enorme' }), { theme: 'auto', density: 'comfortable' });
  assert.deepEqual(THEME_CHOICES.map((c) => c.value), ['auto', 'light', 'dark']);
  assert.deepEqual(DENSITY_CHOICES.map((c) => c.value), ['comfortable', 'compact']);
});

test('aspetto: salvataggio e ripristino dal dispositivo', () => {
  const store = new Map();
  const storage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, value); }
  };
  assert.deepEqual(readAppearance(storage), { theme: 'auto', density: 'comfortable' });
  assert.equal(writeAppearance(storage, { theme: 'light', density: 'compact' }), true);
  assert.equal(store.get(APPEARANCE_STORAGE_KEY), '{"theme":"light","density":"compact"}');
  assert.deepEqual(readAppearance(storage), { theme: 'light', density: 'compact' });
  assert.deepEqual(parseAppearance('{rotto'), { theme: 'auto', density: 'comfortable' });
  assert.deepEqual(parseAppearance(serializeAppearance({ theme: 'dark', density: 'compact' })), { theme: 'dark', density: 'compact' });
  assert.deepEqual(readAppearance({ getItem: () => { throw new Error('bloccato'); } }), { theme: 'auto', density: 'comfortable' });
  assert.equal(writeAppearance({ setItem: () => { throw new Error('pieno'); } }, { theme: 'dark' }), false);
  assert.equal(writeAppearance(null, { theme: 'dark' }), false);
});

test('aspetto: tema automatico segue il sistema, esplicito lo forza e aggiorna il meta theme-color', () => {
  assert.equal(resolveTheme('auto', false), 'light');
  assert.equal(resolveTheme('auto', true), 'dark');
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(themeColor('auto', false), '#eef3f5');
  assert.equal(themeColor('auto', true), '#001319');
  assert.equal(themeColor('light', true), '#eef3f5');
  assert.equal(themeColor('dark', false), '#001319');
});

test('aspetto: CSS e avvio espongono temi espliciti, densità compatta e meta theme-color', () => {
  assert.match(css, /:root\[data-theme="light"\]\s*\{/);
  assert.match(css, /:root\[data-theme="dark"\]\s*\{/);
  assert.match(css, /:root\[data-density="compact"\]\s*\{/);
  assert.match(css, /:root\[data-density="compact"\] \.card\b/);
  assert.match(css, /:root\[data-density="compact"\] \.bottom-nav button\b/);
  assert.match(css, /:root\[data-density="compact"\] table\.data td\b/);
  assert.match(css, /:root\[data-density="compact"\] \.form input\b/);
  assert.match(html, /<meta name="theme-color"/);
  assert.match(main, /initAppearance\(\)/);
});
