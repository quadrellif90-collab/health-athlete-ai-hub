create table if not exists analysis_notes (
  user_id uuid not null references profiles(id) on delete cascade,
  activity_id text not null,
  note text not null check (char_length(btrim(note)) between 1 and 2000),
  primary key (user_id, activity_id)
);
