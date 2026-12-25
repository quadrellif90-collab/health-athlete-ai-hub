/**
 * Rotte hash condivisibili: ogni scheda principale, le sezioni di Profilo e la
 * pagina Mese hanno un indirizzo proprio (#/allenamento/mese/2026-12), così
 * ricarica, Indietro/Avanti e copia del link riportano la stessa vista.
 * Modulo puro: nessuna dipendenza dal DOM.
 */

export const DEFAULT_TAB = 'today';
export const DEFAULT_HASH = '#/oggi';

const TAB_BY_SLUG = { oggi: 'today', allenamento: 'training', nutrizione: 'nutrition', corpo: 'body', profilo: 'profile' };
const SLUG_BY_TAB = { today: 'oggi', training: 'allenamento', nutrition: 'nutrizione', body: 'corpo', profile: 'profilo' };
const PROFILE_BY_SLUG = { coach: 'coach', integrazioni: 'connect', squadra: 'team', aspetto: 'appearance' };
const PROFILE_SLUG_BY_ID = { coach: 'coach', connect: 'integrazioni', team: 'squadra', appearance: 'aspetto' };
const TRAINING_SECTIONS = new Set(['revisione', 'mese']);
const MONTH_RE = /^(20\d{2}|21\d{2}|2200)-(0[1-9]|1[0-2])$/;

/** Mese AAAA-MM valido tra il 2000-01 e il 2200-12. */
export function isValidMonth(value) {
  return typeof value === 'string' && MONTH_RE.test(value);
}

function baseRoute(tab) {
  return { tab, profileSection: 'hub', trainingSection: '', month: '' };
}

/** Interpreta un hash (o un indirizzo completo) e restituisce la rotta; l'ignoto torna a Oggi. */
export function parseHash(hash) {
  const raw = typeof hash === 'string' ? hash : '';
  const hashIndex = raw.indexOf('#');
  const fragment = hashIndex >= 0 ? raw.slice(hashIndex + 1) : raw;
  let parts;
  try {
    parts = fragment.split('/').filter(Boolean).map((part) => decodeURIComponent(part).trim().toLowerCase());
  } catch {
    return baseRoute(DEFAULT_TAB);
  }
  const tab = parts[0] ? TAB_BY_SLUG[parts[0]] : undefined;
  if (!tab) return baseRoute(DEFAULT_TAB);
  if (tab === 'profile') {
    const profileSection = parts[1] ? PROFILE_BY_SLUG[parts[1]] : undefined;
    return { ...baseRoute(tab), profileSection: profileSection || 'hub' };
  }
  if (tab === 'training') {
    const trainingSection = parts[1] && TRAINING_SECTIONS.has(parts[1]) ? parts[1] : '';
    const month = trainingSection === 'mese' && isValidMonth(parts[2]) ? parts[2] : '';
    return { ...baseRoute(tab), trainingSection, month };
  }
  return baseRoute(tab);
}

/** Completa la rotta: mese mancante o non valido prende il mese di ripiego. */
export function normalizeRoute(route, fallbackMonth) {
  const source = route && typeof route === 'object' ? route : {};
  const tab = typeof source.tab === 'string' && SLUG_BY_TAB[source.tab] ? source.tab : DEFAULT_TAB;
  if (tab === 'profile') {
    const section = typeof source.profileSection === 'string' && PROFILE_SLUG_BY_ID[source.profileSection]
      ? source.profileSection
      : 'hub';
    return { tab, profileSection: section, trainingSection: '', month: '' };
  }
  if (tab === 'training') {
    const section = source.trainingSection === 'revisione' || source.trainingSection === 'mese' ? source.trainingSection : '';
    const month = section === 'mese'
      ? (isValidMonth(source.month) ? source.month : (isValidMonth(fallbackMonth) ? fallbackMonth : ''))
      : '';
    return { tab, profileSection: 'hub', trainingSection: section, month };
  }
  return baseRoute(tab);
}

/** Indirizzo hash canonico per la rotta indicata. */
export function routeToHash(route) {
  const source = route && typeof route === 'object' ? route : {};
  const tab = typeof source.tab === 'string' && SLUG_BY_TAB[source.tab] ? source.tab : DEFAULT_TAB;
  if (tab === 'profile') {
    const slug = typeof source.profileSection === 'string' ? PROFILE_SLUG_BY_ID[source.profileSection] : '';
    return slug ? `#/profilo/${slug}` : '#/profilo';
  }
  if (tab === 'training') {
    if (source.trainingSection === 'revisione') return '#/allenamento/revisione';
    if (source.trainingSection === 'mese') return isValidMonth(source.month) ? `#/allenamento/mese/${source.month}` : '#/allenamento/mese';
    return '#/allenamento';
  }
  return `#/${SLUG_BY_TAB[tab]}`;
}
