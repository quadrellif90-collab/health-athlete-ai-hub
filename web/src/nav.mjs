/**
 * Navigazione principale: barra in basso da app con cinque voci sempre visibili.
 * Coach, Integrazioni e Squadra vivono dentro Profilo come sezioni.
 */

export const NAV_ITEMS = [
  { id: 'today', label: 'Oggi' },
  { id: 'training', label: 'Allenamento' },
  { id: 'nutrition', label: 'Nutrizione' },
  { id: 'body', label: 'Corpo' },
  { id: 'profile', label: 'Profilo' },
];

export const PROFILE_SECTIONS = [
  { id: 'coach', label: 'Coach', hint: 'Solo, coach AI, coach umano o squadra, inviti e chat.' },
  { id: 'connect', label: 'Integrazioni', hint: 'Intervals.icu, server MCP, avvisi, token MCP e dati.' },
  { id: 'team', label: 'Squadra', hint: 'Inviti, roster e ruoli della squadra.' },
  { id: 'appearance', label: 'Aspetto', hint: 'Tema chiaro, scuro o automatico e densità dell’interfaccia.' },
];

/** Indice del prossimo tab con la tastiera (frecce, Home, End), o -1 se il tasto non sposta il focus. */
export function tabKeyTarget(key, current, count) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return -1;
  if (!Number.isInteger(count) || count <= 0 || current < 0 || current >= count) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return (current + (key === 'ArrowRight' ? 1 : -1) + count) % count;
}
