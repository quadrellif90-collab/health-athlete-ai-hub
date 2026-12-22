-- CAS sullo stato utente (P1-03): versione monotona per rilevare scritture
-- concorrenti multi-tab/multi-istanza invece di sovrascrivere in silenzio.
-- Additiva e reversibile: le righe esistenti partono da 1, il codice senza
-- CAS continua a funzionare (fallback finché migrazione e metadata non sono
-- applicati su Nhost reale).
alter table public.user_state
  add column if not exists version bigint not null default 1;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'user_state_version_positive'
      and conrelid = 'public.user_state'::regclass
  ) then
    alter table public.user_state
      add constraint user_state_version_positive check (version >= 1);
  end if;
end $$;
