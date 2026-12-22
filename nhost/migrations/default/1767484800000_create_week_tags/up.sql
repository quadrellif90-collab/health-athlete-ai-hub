create table if not exists week_tags (
  user_id uuid not null references profiles(id) on delete cascade,
  period_start date not null,
  tag text not null check (tag in ('race', 'recovery')),
  primary key (user_id, period_start)
);
