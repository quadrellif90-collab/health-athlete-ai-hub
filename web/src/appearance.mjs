// Preferenze di aspetto (Profilo → Aspetto): tema e densità restano sul
// dispositivo e non toccano lo stato dell'account. Logica pura testata in
// tests/appearance.test.mjs.

export const APPEARANCE_STORAGE_KEY = 'hah-appearance';

export const THEME_CHOICES = [
  { value: 'auto', label: 'Automatico' },
  { value: 'light', label: 'Chiaro' },
  { value: 'dark', label: 'Scuro' }
];

export const DENSITY_CHOICES = [
  { value: 'comfortable', label: 'Comoda' },
  { value: 'compact', label: 'Compatta' }
];

export const DEFAULT_APPEARANCE = Object.freeze({ theme: 'auto', density: 'comfortable' });

const THEME_VALUES = new Set(THEME_CHOICES.map((choice) => choice.value));
const DENSITY_VALUES = new Set(DENSITY_CHOICES.map((choice) => choice.value));
const THEME_COLORS = Object.freeze({ light: '#eef3f5', dark: '#001319' });

/** Normalizza tema e densità, scartando valori sconosciuti. */
export function normalizeAppearance(value) {
  const theme = value && typeof value === 'object' && THEME_VALUES.has(value.theme) ? value.theme : DEFAULT_APPEARANCE.theme;
  const density = value && typeof value === 'object' && DENSITY_VALUES.has(value.density) ? value.density : DEFAULT_APPEARANCE.density;
  return { theme, density };
}

/** Legge il JSON salvato e restituisce sempre una preferenza valida. */
export function parseAppearance(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return { ...DEFAULT_APPEARANCE };
  try { return normalizeAppearance(JSON.parse(raw)); } catch { return { ...DEFAULT_APPEARANCE }; }
}

export function serializeAppearance(value) {
  return JSON.stringify(normalizeAppearance(value));
}

/** Preferenza salvata sul dispositivo (localStorage), con fallback ai default. */
export function readAppearance(storage) {
  try {
    return parseAppearance(storage && typeof storage.getItem === 'function' ? storage.getItem(APPEARANCE_STORAGE_KEY) : '');
  } catch { return { ...DEFAULT_APPEARANCE }; }
}

export function writeAppearance(storage, value) {
  const clean = normalizeAppearance(value);
  try {
    if (!storage || typeof storage.setItem !== 'function') return false;
    storage.setItem(APPEARANCE_STORAGE_KEY, serializeAppearance(clean));
    return true;
  } catch { return false; }
}

/** Tema effettivo: 'auto' segue prefers-color-scheme del dispositivo. */
export function resolveTheme(theme, prefersDark = false) {
  const clean = normalizeAppearance({ theme }).theme;
  if (clean === 'dark') return 'dark';
  if (clean === 'light') return 'light';
  return prefersDark ? 'dark' : 'light';
}

/** Colore della barra del browser/PWA per il tema effettivo. */
export function themeColor(theme, prefersDark = false) {
  return THEME_COLORS[resolveTheme(theme, prefersDark)];
}
