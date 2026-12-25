/**
 * Stato di rete e gesto di aggiornamento: funzioni pure per l'indicatore
 * nell'intestazione, l'etichetta dell'ultimo aggiornamento e il trascinamento
 * verso il basso (pull-to-refresh). Modulo puro, testato in tests/network.test.mjs.
 */

export const PULL_REFRESH_THRESHOLD = 64;
export const PULL_REFRESH_MAX = 110;
export const PULL_REFRESH_MAX_WIDTH = 700;

/** Il browser dichiara assenza di rete (navigator.onLine === false). */
export function isOffline(nav) {
  return !!nav && nav.onLine === false;
}

/** Vero quando una richiesta è fallita per rete o timeout. */
export function isNetworkError(error) {
  return !!error && typeof error === 'object' && error.network === true;
}

/** Ora locale in formato HH:MM, oppure stringa vuota se il valore non è valido. */
export function formatUpdateTime(timestamp) {
  const value = Number(timestamp);
  if (!Number.isFinite(value) || value <= 0) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** Testo mostrato nell'indicatore: ora dell'ultimo aggiornamento riuscito. */
export function lastUpdateLabel(timestamp) {
  const time = formatUpdateTime(timestamp);
  return time ? `Ultimo aggiornamento ${time}` : 'Ultimo aggiornamento non disponibile';
}

/**
 * Avviso discreto di intestazione: null quando la rete è disponibile e nessuna
 * richiesta è fallita; altrimenti stato, titolo e ora dell'ultimo successo.
 */
export function networkNotice({ online, failed, lastUpdateAt } = {}) {
  const isOnline = online !== false;
  const hasFailed = failed === true;
  if (isOnline && !hasFailed) return null;
  return {
    status: isOnline ? 'error' : 'offline',
    title: isOnline ? 'Rete non disponibile' : 'Offline',
    detail: lastUpdateLabel(lastUpdateAt)
  };
}

/** Il gesto pull-to-refresh vale solo sul guscio mobile (fino a 700 px). */
export function isPullViewport(width, maxWidth = PULL_REFRESH_MAX_WIDTH) {
  const value = Number(width);
  return Number.isFinite(value) && value > 0 && value <= maxWidth;
}

/**
 * Distanza del trascinamento verso il basso, solo se il tocco è partito in cima
 * all'area scorrevole e il movimento è verso il basso; limitata al massimo.
 */
export function pullDistance({ startY, currentY, startScrollTop = 0, max = PULL_REFRESH_MAX } = {}) {
  const scrollTop = Number(startScrollTop) || 0;
  if (scrollTop > 0) return 0;
  const start = Number(startY);
  const current = Number(currentY);
  if (!Number.isFinite(start) || !Number.isFinite(current)) return 0;
  const raw = current - start;
  if (!(raw > 0)) return 0;
  const ceiling = Number.isFinite(Number(max)) && Number(max) > 0 ? Number(max) : PULL_REFRESH_MAX;
  return Math.min(ceiling, raw);
}

/** Soglia oltre la quale il rilascio avvia l'aggiornamento. */
export function shouldPullRefresh(distance, threshold = PULL_REFRESH_THRESHOLD) {
  const value = Number(distance);
  const limit = Number(threshold);
  return Number.isFinite(value) && Number.isFinite(limit) && value >= limit && value > 0;
}

/** Fase del gesto: fermo, trascinamento o pronto per il rilascio. */
export function pullPhase(distance, threshold = PULL_REFRESH_THRESHOLD) {
  const value = Number(distance);
  if (!Number.isFinite(value) || value <= 0) return 'idle';
  return shouldPullRefresh(value, threshold) ? 'ready' : 'pulling';
}

/** Testo dell'indicatore di aggiornamento (rispetta lo stato occupato). */
export function pullMessage(phase, refreshing = false) {
  if (refreshing) return 'Aggiorno…';
  if (phase === 'ready') return 'Rilascia per aggiornare';
  if (phase === 'pulling') return 'Trascina per aggiornare';
  return '';
}
