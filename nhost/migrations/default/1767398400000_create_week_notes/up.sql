create table if not exists week_notes (
  user_id uuid not null references profiles(id) on delete cascade,
  period_start date not null,
  note text not null check (char_length(btrim(note)) between 1 and 2000),
  primary key (user_id, period_start)
);
