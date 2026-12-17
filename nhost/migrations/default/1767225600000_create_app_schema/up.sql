create table if not exists profiles (
  id uuid primary key,
  email text,
  display_name text,
  mode text not null default 'solo',
  locale text not null default 'it',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists athlete_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  sex text not null default 'M',
  birth_year int,
  height_cm numeric,
  weight_kg numeric,
  hr_max int,
  ftp int
);

create table if not exists coach_profiles (
  user_id uuid primary key references profiles(id) on delete cascade,
  bio text,
  sports text,
  public_slug text unique,
  public_enabled boolean not null default false
);

create table if not exists coaching_rules (
  user_id uuid primary key references profiles(id) on delete cascade,
  rules text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references profiles(id),
  invite_code text unique not null,
  created_at timestamptz not null default now()
);

create table if not exists team_members (
  team_id uuid not null references teams(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null default 'athlete',
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);

create table if not exists coach_athlete_links (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid references profiles(id) on delete cascade,
  athlete_id uuid not null references profiles(id) on delete cascade,
  status text not null default 'pending',
  invite_code text unique,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  revoked_at timestamptz,
  unique (coach_id, athlete_id)
);

create table if not exists consents (
  link_id uuid primary key references coach_athlete_links(id) on delete cascade,
  scopes text[] not null default array[]::text[],
  updated_at timestamptz not null default now()
);

create table if not exists integration_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  provider text not null,
  category text not null default 'training',
  auth_type text not null default 'api_key',
  athlete_ref text,
  encrypted_secret text,
  encrypted_token text,
  encrypted_refresh text,
  scopes text[] not null default array[]::text[],
  status text not null default 'connected',
  last_sync_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create table if not exists sync_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  provider text not null,
  status text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  error text,
  counts jsonb
);

create table if not exists activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  date date not null,
  start_time text,
  type text,
  sport_group text,
  name text,
  distance_km numeric,
  moving_min numeric,
  elevation_m numeric,
  avg_hr numeric,
  avg_power numeric,
  load numeric,
  description text,
  source text not null default 'intervals',
  source_id text,
  created_at timestamptz not null default now(),
  unique (user_id, source, source_id)
);

create table if not exists wellness (
  user_id uuid not null references profiles(id) on delete cascade,
  date date not null,
  sleep_hours numeric,
  sleep_quality int,
  hrv numeric,
  resting_hr numeric,
  weight_kg numeric,
  steps int,
  ctl numeric,
  atl numeric,
  readiness numeric,
  fatigue int,
  soreness int,
  stress int,
  mood int,
  notes text,
  source text,
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);

create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  date date not null,
  start_time text,
  name text not null,
  category text not null default 'WORKOUT',
  type text,
  load numeric,
  moving_min numeric,
  description text,
  source text not null default 'intervals',
  source_id text,
  created_at timestamptz not null default now(),
  unique (user_id, source, source_id)
);

create table if not exists foods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references profiles(id) on delete cascade,
  name text not null,
  brand text,
  barcode text,
  kcal numeric,
  protein numeric,
  carbs numeric,
  fat numeric,
  fiber numeric,
  sugar numeric,
  sodium numeric,
  saturated_fat numeric,
  caffeine numeric,
  per text default '100g',
  source text default 'custom',
  created_at timestamptz not null default now()
);

create table if not exists meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  date date not null,
  meal text not null default 'snack',
  name text not null,
  kcal numeric not null default 0,
  protein numeric not null default 0,
  carbs numeric not null default 0,
  fat numeric not null default 0,
  fiber numeric,
  sugar numeric,
  sodium numeric,
  food_id uuid references foods(id),
  created_at timestamptz not null default now()
);

create table if not exists body_measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  date date not null,
  weight_kg numeric,
  waist_cm numeric,
  chest_cm numeric,
  hips_cm numeric,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  date date not null default current_date,
  text text not null,
  created_at timestamptz not null default now()
);

create table if not exists ai_providers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  name text not null,
  kind text not null default 'openai',
  base_url text,
  model text,
  encrypted_api_key text,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table if not exists chat_threads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  title text not null default 'Coach',
  provider_id uuid references ai_providers(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists chat_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references chat_threads(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  role text not null,
  content text not null,
  created_at timestamptz not null default now()
);

create table if not exists audit_log (
  id bigserial primary key,
  user_id uuid,
  actor_id uuid,
  action text not null,
  resource text,
  resource_id text,
  meta jsonb,
  created_at timestamptz not null default now()
);

create index if not exists activities_user_date_idx on activities (user_id, date desc);
create index if not exists wellness_user_date_idx on wellness (user_id, date desc);
create index if not exists events_user_date_idx on events (user_id, date);
create index if not exists meals_user_date_idx on meals (user_id, date);
create index if not exists chat_messages_thread_idx on chat_messages (thread_id, created_at);
create index if not exists team_members_user_idx on team_members (user_id);
create index if not exists coach_links_coach_idx on coach_athlete_links (coach_id, status);
create index if not exists coach_links_athlete_idx on coach_athlete_links (athlete_id, status);
create index if not exists integration_user_idx on integration_connections (user_id);



create table if not exists user_state (
  user_id uuid primary key references profiles(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
