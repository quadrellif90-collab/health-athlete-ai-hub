/**
 * CAS (compare-and-swap) sullo stato utente (P1-03).
 *
 * `user_state.version` (migrazione additiva
 * `nhost/migrations/default/1767571200000_user_state_version`) cresce a ogni
 * scrittura: chi salva dichiara la versione letta e la scrittura riesce solo
 * se nel DB c'è ancora quella versione. Un conflitto risponde 409 invece di
 * sovrascrivere in silenzio il lavoro di un'altra tab/dispositivo/istanza.
 *
 * Compatibilità: finché migrazione e metadata non sono applicati su Nhost
 * reale, le query che chiedono `version` falliscono con "field not found":
 * lo store lo riconosce qui sotto, ripiega sul percorso legacy (upsert senza
 * versione, comportamento attuale) e ricorda l'esito fino al riavvio. Dopo
 * l'applicazione su Nhost basta riavviare/redeployare per attivare il CAS;
 * un rollback della migrazione riattiva il fallback allo stesso modo.
 */

/** Versione valida: intero >= 0 (0 = riga assente); altrimenti null. */
export function normalizeStateVersion(value) {
  if (value === null || value === undefined) return null;
  const version = Number(value);
  return Number.isInteger(version) && version >= 0 ? version : null;
}

function graphqlMessages(error) {
  const messages = Array.isArray(error?.graphqlMessages) ? error.graphqlMessages : [];
  return messages.join(' ').toLowerCase();
}

/** Vero se l'errore GraphQL dice che `version` non esiste (ancora) su user_state. */
export function isMissingStateVersionColumn(error) {
  const text = graphqlMessages(error);
  return text.includes('version')
    && /(not found|does not exist|no such|unknown|not exist)/.test(text);
}

/** Vero se l'inserimento CAS (riga assente) ha perso la corsa con un'altra scrittura. */
export function isUniqueConstraintError(error) {
  return /(unique|constraint|duplicate)/.test(graphqlMessages(error));
}

/** Errore di conflitto CAS: 409 con messaggio italiano, nessuna scrittura applicata. */
export function stateConflictError() {
  const error = new Error('I dati sono cambiati in un’altra sessione: ricarica la pagina e riprova, così non perdi le modifiche più recenti.');
  error.status = 409;
  error.code = 'state_conflict';
  return error;
}
