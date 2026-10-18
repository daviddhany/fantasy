-- Support tables/columns for the application's data layer.
alter table profiles add column if not exists username text;
create unique index if not exists profiles_username_unique on profiles (lower(username)) where username is not null;

-- server-side saved, unconfirmed squad edits (private to the team's manager)
create table if not exists team_drafts (
  team_id uuid primary key references fantasy_teams on delete cascade,
  squad jsonb not null,
  updated_at timestamptz not null default now()
);
alter table team_drafts enable row level security;
create policy drafts_owner on team_drafts for all
  using (manages_team(team_id) or is_admin(league_of_team(team_id)))
  with check (manages_team(team_id) or is_admin(league_of_team(team_id)));

alter table participation_records add column if not exists voided_by uuid;
