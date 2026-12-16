-- Siviglino Cycling — stato della plancia in un'unica riga JSONB.
-- Accesso con la publishable key + header x-workspace-key uguale all'id della riga.
-- La API key di Intervals.icu NON viene salvata qui: resta sul dispositivo.

create table if not exists public.sc_state (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.sc_state enable row level security;
grant select, insert, update, delete on table public.sc_state to anon, authenticated;

drop policy if exists "sc_state_select_workspace" on public.sc_state;
create policy "sc_state_select_workspace" on public.sc_state
for select to anon, authenticated
using (id = (nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-workspace-key'));

drop policy if exists "sc_state_insert_workspace" on public.sc_state;
create policy "sc_state_insert_workspace" on public.sc_state
for insert to anon, authenticated
with check (id = (nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-workspace-key'));

drop policy if exists "sc_state_update_workspace" on public.sc_state;
create policy "sc_state_update_workspace" on public.sc_state
for update to anon, authenticated
using (id = (nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-workspace-key'))
with check (id = (nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-workspace-key'));

drop policy if exists "sc_state_delete_workspace" on public.sc_state;
create policy "sc_state_delete_workspace" on public.sc_state
for delete to anon, authenticated
using (id = (nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-workspace-key'));

notify pgrst, 'reload schema';
