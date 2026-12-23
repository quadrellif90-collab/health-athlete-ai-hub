/**
 * Guscio app a schermo fisso (iPhone 390–430 px): la pagina non scorre mai,
 * header e barra in basso restano fissi e ogni vista scorre solo dentro la
 * propria area (.main). L'altezza del guscio segue il visual viewport, così la
 * tastiera aperta non copre i campi.
 */

/** Altezza del guscio in pixel dal visual viewport (o dal fallback), o null. */
export function viewportAppHeight(viewport, fallbackHeight) {
  const height = Number(viewport && viewport.height);
  if (Number.isFinite(height) && height > 0) return Math.round(height);
  const fallback = Number(fallbackHeight);
  return Number.isFinite(fallback) && fallback > 0 ? Math.round(fallback) : null;
}

/** Porta in cima l'area scorrevole del guscio; la pagina resta ferma. */
export function scrollShellToTop(doc, win) {
  const main = doc && typeof doc.querySelector === 'function' ? doc.querySelector('.main') : null;
  if (main && typeof main.scrollTop === 'number' && main.scrollTop !== 0) main.scrollTop = 0;
  const y = win && typeof win.scrollY === 'number' ? win.scrollY : 0;
  if (win && typeof win.scrollTo === 'function' && y !== 0) win.scrollTo({ top: 0 });
  return !!main;
}
