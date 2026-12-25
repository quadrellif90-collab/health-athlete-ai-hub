/**
 * Preferenze delle card di Oggi: ordine e visibilità salvati sul dispositivo
 * e, quando l’utente lo chiede, anche nello stato dell’account.
 * Modulo puro, testato in tests/today-cards.test.mjs.
 */

export const TODAY_CARDS_STORAGE_KEY = 'hah-today-cards';
export const TODAY_CARDS_PREF_KEY = 'todayCards';

export const TODAY_CARDS = Object.freeze([
  Object.freeze({ id: 'readiness', label: 'Readiness e forma', description: 'Punteggio di prontezza, sonno, HRV, fitness, fatica e peso.' }),
  Object.freeze({ id: 'weather', label: 'Meteo', description: 'Meteo, pioggia e vento di oggi.' }),
  Object.freeze({ id: 'events', label: 'Eventi di oggi', description: 'Sedute e impegni in programma oggi.' }),
  Object.freeze({ id: 'load', label: 'Carico 7 giorni', description: 'Carico e attività degli ultimi sette giorni.' }),
  Object.freeze({ id: 'nutrition', label: 'Bilancio nutrizionale', description: 'Calorie, macro e acqua rispetto ai target.' }),
  Object.freeze({ id: 'activities', label: 'Attività recenti', description: 'Le ultime attività sincronizzate.' })
]);

const DEFAULT_ORDER = Object.freeze(TODAY_CARDS.map((card) => card.id));
const CARD_IDS = new Set(DEFAULT_ORDER);

/** Configurazione predefinita: tutte le card visibili nell'ordine originale. */
export function defaultTodayCards() {
  return { order: [...DEFAULT_ORDER], hidden: [] };
}

/** Normalizza una configurazione salvata: id noti, senza duplicati, completando i mancanti. */
export function normalizeTodayCards(value) {
  const source = value && typeof value === 'object' ? value : {};
  const order = [];
  const seen = new Set();
  if (Array.isArray(source.order)) {
    for (const id of source.order) {
      if (typeof id === 'string' && CARD_IDS.has(id) && !seen.has(id)) {
        seen.add(id);
        order.push(id);
      }
    }
  }
  for (const id of DEFAULT_ORDER) {
    if (!seen.has(id)) order.push(id);
  }
  const hidden = [];
  const hiddenSeen = new Set();
  if (Array.isArray(source.hidden)) {
    for (const id of source.hidden) {
      if (typeof id === 'string' && CARD_IDS.has(id) && !hiddenSeen.has(id)) {
        hiddenSeen.add(id);
        hidden.push(id);
      }
    }
  }
  return { order, hidden };
}

export function parseTodayCards(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return defaultTodayCards();
  try { return normalizeTodayCards(JSON.parse(raw)); } catch { return defaultTodayCards(); }
}

export function serializeTodayCards(value) {
  return JSON.stringify(normalizeTodayCards(value));
}

/** Legge ordine e visibilità da localStorage; storage assente o corrotto = predefiniti. */
export function readTodayCards(storage) {
  try {
    const raw = storage && typeof storage.getItem === 'function' ? storage.getItem(TODAY_CARDS_STORAGE_KEY) : '';
    return parseTodayCards(raw);
  } catch { return defaultTodayCards(); }
}

export function writeTodayCards(storage, value) {
  try {
    if (!storage || typeof storage.setItem !== 'function') return false;
    storage.setItem(TODAY_CARDS_STORAGE_KEY, serializeTodayCards(value));
    return true;
  } catch { return false; }
}

/** Card visibili nell'ordine salvato. */
export function visibleTodayCards(value) {
  const clean = normalizeTodayCards(value);
  return clean.order.filter((id) => !clean.hidden.includes(id));
}

/** Mostra o nasconde una card, senza mutare la configurazione di partenza. */
export function toggleTodayCard(value, id) {
  if (!CARD_IDS.has(id)) return normalizeTodayCards(value);
  const clean = normalizeTodayCards(value);
  const hidden = clean.hidden.includes(id)
    ? clean.hidden.filter((item) => item !== id)
    : [...clean.hidden, id];
  return { order: clean.order, hidden };
}

/**
 * Sposta una card di una posizione nell'ordine completo (anche se nascosta).
 * direction: -1 (su) o 1 (giù). Ai bordi o con id sconosciuto resta com'è.
 */
export function moveTodayCard(value, id, direction) {
  const clean = normalizeTodayCards(value);
  const step = direction === -1 || direction === 'up' ? -1 : direction === 1 || direction === 'down' ? 1 : 0;
  const index = clean.order.indexOf(id);
  const target = index + step;
  if (index < 0 || !step || target < 0 || target >= clean.order.length) {
    return { order: [...clean.order], hidden: [...clean.hidden] };
  }
  const order = [...clean.order];
  [order[index], order[target]] = [order[target], order[index]];
  return { order, hidden: clean.hidden };
}

/** Disposizione salvata nello stato dell'account, oppure null se assente o non valida. */
export function accountTodayCards(state) {
  const raw = state && typeof state === 'object' ? state.preferences?.[TODAY_CARDS_PREF_KEY] : null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!Array.isArray(raw.order) && !Array.isArray(raw.hidden)) return null;
  return normalizeTodayCards(raw);
}

/** Copia dello stato con la sola disposizione delle card aggiornata in preferences. */
export function withAccountTodayCards(state, cards) {
  const base = state && typeof state === 'object' && !Array.isArray(state) ? state : {};
  const preferences = base.preferences && typeof base.preferences === 'object' && !Array.isArray(base.preferences)
    ? base.preferences
    : {};
  return {
    ...base,
    preferences: {
      ...preferences,
      [TODAY_CARDS_PREF_KEY]: normalizeTodayCards(cards)
    }
  };
}
