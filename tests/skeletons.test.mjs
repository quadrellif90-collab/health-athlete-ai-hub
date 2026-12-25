import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('scheletri accessibili: role=status, testo per screen reader e forme decorative', () => {
  const skeletons = read('web/src/skeletons.tsx');
  assert.match(skeletons, /role="status"/);
  assert.match(skeletons, /aria-live="polite"/);
  assert.match(skeletons, /className="sr-only"/);
  assert.match(skeletons, /aria-hidden="true"/);
  assert.match(skeletons, /export function MonthContentSkeleton/);
  assert.match(skeletons, /export function AnalysisSkeleton/);
  assert.match(skeletons, /export function PlanMealsSkeleton/);
  assert.match(skeletons, /export function ViewSkeleton/);
  assert.match(skeletons, /week-page month-page skeleton-view/);
  assert.match(skeletons, /month-kpi-grid/);
  assert.match(skeletons, /grid two/);
});

test('viste pesanti senza testi «Carico…» nei caricamenti', () => {
  const app = read('web/src/App.tsx');
  const views = read('web/src/views-extra.tsx');
  const recipes = read('web/src/recipes.tsx');
  const combined = `${app}\n${views}\n${recipes}`;
  for (const text of [
    'Carico la sezione…',
    'Carico la cronologia…',
    'Carico le sorgenti…',
    'Carico la settimana…',
    'Carico le sessioni…',
    'Carico il periodo…',
    'Carico le settimane precedenti…',
    'Carico le sessioni delle settimane…',
    'Carico il riepilogo per sport…',
    'Carico il riepilogo del mese…',
    'Carico le analisi…',
    'Carico il piano…'
  ]) {
    assert.ok(!combined.includes(text), `testo di caricamento ancora presente: ${text}`);
  }
  assert.ok(!recipes.includes('>Carico…<'));
  for (const component of ['SkeletonRows', 'SkeletonChart', 'SkeletonKeyValue', 'SkeletonInline']) {
    assert.ok(views.includes(component), component);
  }
  assert.ok(app.includes('SkeletonRows') && app.includes('ViewSkeleton'));
});

test('precaricamento dei blocchi lazy da puntatore, tocco e focus delle tab', () => {
  const app = read('web/src/App.tsx');
  const nav = read('web/src/nav-bar.tsx');
  assert.match(app, /const preloadExtra = preloadChunk\(loadExtra\)/);
  assert.match(app, /const preloadRecipes = preloadChunk\(loadRecipes\)/);
  assert.match(app, /const preloadRecovery = preloadChunk\(loadRecovery\)/);
  assert.match(app, /function preloadTab\(/);
  assert.match(app, /preloadTab\(id\)/);
  assert.match(app, /<BottomNav[^>]*onPreload=\{preloadTab\}/);
  assert.match(nav, /onPreload\?:/);
  assert.match(nav, /onPointerEnter=\{prime\}/);
  assert.match(nav, /onPointerDown=\{prime\}/);
  assert.match(nav, /onTouchStart=\{prime\}/);
  assert.match(nav, /onFocus=\{prime\}/);
  assert.match(app, /preloadNutritionSubtab\(id\)/);
});

test('scheletri rispettano prefers-reduced-motion e non usano animazioni obbligatorie', () => {
  const css = read('web/src/styles.css');
  assert.match(css, /\.skeleton-block \{[^}]*animation: shimmer/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.skeleton-block \{ animation: none !important; \}/);
  assert.match(css, /\.sr-only \{/);
  assert.match(css, /\.skeleton-chart \{[^}]*display: flex/);
  assert.match(css, /\.skeleton-line-item \{[^}]*min-height: 58px/);
});
