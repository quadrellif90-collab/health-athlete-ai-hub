import { normalizeAppearance, readAppearance, themeColor } from './appearance.mjs';

function prefersDarkScheme(): boolean {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch { return false; }
}

export function storedAppearance() {
  try { return readAppearance(window.localStorage); } catch { return readAppearance(null); }
}

/** Applica subito tema, densità e meta theme-color alla pagina. */
export function applyAppearanceToDocument(appearance: any) {
  const clean = normalizeAppearance(appearance);
  const root = document.documentElement;
  root.setAttribute('data-theme', clean.theme);
  root.setAttribute('data-density', clean.density);
  const color = themeColor(clean.theme, prefersDarkScheme());
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute('content', color));
}

/** Ripristina all'avvio la preferenza salvata prima del primo render. */
export function initAppearance() {
  const prefs = storedAppearance();
  applyAppearanceToDocument(prefs);
  return prefs;
}
