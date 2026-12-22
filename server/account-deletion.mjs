/**
 * Cancellazione account (P0-01): conferma forte e perimetro dati.
 *
 * La cancellazione richiede la frase esatta qui sotto nel corpo JSON di
 * `DELETE /api/account`: un click accidentale o una richiesta senza corpo
 * non cancellano nulla. Le tabelle elencate sono tutte quelle applicative
 * note dai metadata Hasura (`nhost/metadata/.../tables.yaml`): lo store le
 * cancella esplicitamente via GraphQL admin, senza affidarsi solo alle
 * cascade, così anche `teams` (owner senza cascade) e `audit_log`
 * (nessuna FK) vengono ripulite. Un test verifica che l'elenco resti
 * allineato ai metadata.
 *
 * Residuo dichiarato: nel repository non è documentato alcun endpoint
 * Nhost Auth per eliminare l'identità (Google/Nhost) né per revocare le
 * sessioni: qui si cancellano i dati applicativi e si chiude la sessione
 * corrente. Se l'utente accede di nuovo, viene creato un profilo vuoto.
 */

export const ACCOUNT_DELETION_CONFIRMATION = 'ELIMINA IL MIO ACCOUNT';

/** Tutte le tabelle applicative con dati dell'utente (metadata Hasura). */
export const ACCOUNT_DELETION_TABLES = [
  'profiles',
  'athlete_profiles',
  'coach_profiles',
  'coaching_rules',
  'teams',
  'team_members',
  'coach_athlete_links',
  'consents',
  'integration_connections',
  'sync_runs',
  'activities',
  'wellness',
  'events',
  'foods',
  'meals',
  'body_measurements',
  'notes',
  'ai_providers',
  'chat_threads',
  'chat_messages',
  'audit_log',
  'user_state',
  'analysis_notes',
  'week_notes',
  'week_tags'
];

/** Vero solo con la frase esatta (maiuscole incluse) nel campo `confirmation`. */
export function isValidAccountDeletionConfirmation(body) {
  return !!body && typeof body === 'object' && !Array.isArray(body)
    && body.confirmation === ACCOUNT_DELETION_CONFIRMATION;
}
