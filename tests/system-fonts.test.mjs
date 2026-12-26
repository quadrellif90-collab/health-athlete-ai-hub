import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// P2-03: niente font esterni. Manrope e Barlow Condensed sono serviti da
// web/public/fonts (stessi font di Pedale Bellariese e Fuel Coach, licenza OFL).
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('nessuna richiesta a Google Fonts in HTML, CSS e CSP', () => {
  for (const rel of ['web/index.html', 'web/src/styles.css', 'server.mjs']) {
    const text = read(rel);
    assert.ok(!text.includes('fonts.googleapis.com'), rel);
    assert.ok(!text.includes('fonts.gstatic.com'), rel);
  }
});

test('font locali Manrope e Barlow Condensed definiti in CSS e presenti in public/fonts', () => {
  const css = read('web/src/styles.css');
  for (const file of ['manrope-latin-wght-normal.woff2', 'barlow-condensed-latin-600-normal.woff2', 'barlow-condensed-latin-700-normal.woff2', 'barlow-condensed-latin-800-normal.woff2']) {
    assert.ok(fs.existsSync(path.join(root, 'web/public/fonts', file)), `font locale presente: ${file}`);
    assert.ok(css.includes(`/fonts/${file}`), `font referenziato in CSS: ${file}`);
  }
  assert.match(css, /@font-face \{[^}]*font-family: Manrope/);
  assert.match(css, /@font-face \{[^}]*font-family: 'Barlow Condensed'/);
});

test('token display e testo usano i font locali', () => {
  const css = read('web/src/styles.css');
  assert.match(css, /--font-display:\s*'Barlow Condensed'/);
  assert.match(css, /--font-text:\s*Manrope/);
  assert.match(css, /body \{[^}]*font-family: var\(--font-text\)/);
  assert.match(css, /\.display \{[^}]*font-family: var\(--font-display\)[^}]*font-weight: 700/);
  assert.ok(!css.includes('Avenir Next'));
  assert.ok(!css.includes('Anybody'));
  assert.ok(!css.includes('Instrument Sans'));
});
