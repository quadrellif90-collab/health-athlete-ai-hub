import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// P2-03: niente font esterni. La resa visiva reale resta da verificare
// su dispositivo da Filippo; qui si blocca solo la regressione di rete/CSP.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('nessuna richiesta a Google Fonts in HTML, CSS e CSP', () => {
  for (const rel of ['web/index.html', 'web/src/styles.css', 'server.mjs']) {
    const text = read(rel);
    assert.ok(!text.includes('fonts.googleapis.com'), rel);
    assert.ok(!text.includes('fonts.gstatic.com'), rel);
  }
});

test('stack di sistema Pulse definito e usato per display e testo', () => {
  const css = read('web/src/styles.css');
  assert.match(css, /--font-display:/);
  assert.match(css, /--font-text:/);
  assert.match(css, /body \{[^}]*font-family: var\(--font-text\)/);
  assert.match(css, /\.display \{[^}]*font-family: var\(--font-display\)[^}]*font-weight: 700/);
  assert.ok(!css.includes('Avenir Next'));
  assert.ok(!css.includes('Anybody'));
  assert.ok(!css.includes('Instrument Sans'));
});
