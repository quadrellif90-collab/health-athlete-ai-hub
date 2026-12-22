-- Rollback CAS stato (P1-03): il codice ripiega sul percorso legacy senza
-- versione al primo errore "field version not found" (o al riavvio).
alter table public.user_state
  drop constraint if exists user_state_version_positive;

alter table public.user_state
  drop column if exists version;
