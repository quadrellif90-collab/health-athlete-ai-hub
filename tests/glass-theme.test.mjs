import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(root, 'web/src/styles.css'), 'utf8');

function tokens(block) {
  const out = {};
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\b/g)) out[m[1]] = m[2];
  return out;
}
function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const darkStart = css.indexOf('@media (prefers-color-scheme: dark) {');
const light = tokens(css.slice(0, darkStart));
const darkRoot = css.indexOf(':root {', darkStart);
const darkEnd = css.indexOf('\n  }\n}', darkRoot);
const dark = { ...light, ...tokens(css.slice(darkRoot, darkEnd)) };

test('tema Vetro: superfici traslucide con blur, fallback e trasparenza ridotta', () => {
  assert.match(css, /--glass:\s*rgba\(/);
  assert.match(css, /--glass-strong:\s*rgba\(/);
  assert.match(css, /--glass-blur:\s*blur\(/);
  assert.match(css, /backdrop-filter:\s*var\(--glass-blur\)/);
  assert.match(css, /-webkit-backdrop-filter:\s*var\(--glass-blur\)/);
  assert.match(css, /\.shell-top \{[^}]*backdrop-filter/);
  assert.match(css, /\.bottom-nav \{[^}]*backdrop-filter/);
  assert.match(css, /\.card \{[^}]*backdrop-filter/);
  assert.match(css, /\.login-card \{[^}]*backdrop-filter/);
  assert.match(css, /@supports not \(\(backdrop-filter: blur\(1px\)\)/);
  assert.match(css, /prefers-reduced-transparency: reduce/);
});

test('tema Vetro: pulsanti e messaggi usano i token di contrasto', () => {
  assert.match(css, /\.btn\.primary \{[^}]*background: var\(--moss\)[^}]*color: var\(--on-accent\)/);
  assert.match(css, /\.btn\.danger \{[^}]*background: var\(--danger\)[^}]*color: var\(--chalk\)/);
  assert.match(css, /\.msg\.user \{[^}]*background: var\(--moss\)[^}]*color: var\(--on-accent\)/);
});

test('palette Vetro: contrasti WCAG AA (>= 4.5) in chiaro e scuro', () => {
  const pairs = [
    ['ink', 'chalk'], ['muted', 'chalk'], ['moss', 'chalk'], ['gold-text', 'chalk'],
    ['azure', 'chalk'], ['danger', 'chalk'], ['on-accent', 'moss'], ['chalk', 'danger'],
    ['hero-ink', 'hero-bg'], ['hero-muted', 'hero-bg'], ['hero-accent', 'hero-bg']
  ];
  for (const [theme, list] of [['chiaro', light], ['scuro', dark]]) {
    for (const [fg, bg] of pairs) {
      assert.ok(list[fg] && list[bg], `${theme}: token ${fg}/${bg} presenti`);
      const ratio = contrast(list[fg], list[bg]);
      assert.ok(ratio >= 4.5, `${theme}: ${fg} su ${bg} = ${ratio.toFixed(2)}:1 (min 4.5)`);
    }
  }
});
