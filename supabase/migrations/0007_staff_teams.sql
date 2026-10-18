-- Servant groups (فريق الخدام) and class-scoped admins.
create table staff_teams (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues on delete cascade,
  name text not null check (char_length(name) between 2 and 40),
  unique (league_id, name)
);
create table staff_team_classes (
  team_id uuid not null references staff_teams on delete cascade,
  class_id uuid not null references classes on delete cascade,
  primary key (team_id, class_id)
);
alter table league_memberships add column staff_team_id uuid references staff_teams on delete set null;
create table membership_classes (
  league_id uuid not null,
  user_id uuid not null,
  class_id uuid not null references classes on delete cascade,
  primary key (league_id, user_id, class_id),
  foreign key (league_id, user_id) references league_memberships (league_id, user_id) on delete cascade
);
alter table staff_teams enable row level security;
alter table staff_team_classes enable row level security;
alter table membership_classes enable row level security;
create policy staff_teams_admin on staff_teams for all using (is_admin(league_id)) with check (is_admin(league_id));
create policy staff_team_classes_admin on staff_team_classes for all
  using (exists (select 1 from staff_teams t where t.id = team_id and is_admin(t.league_id)))
  with check (exists (select 1 from staff_teams t where t.id = team_id and is_admin(t.league_id)));
create policy membership_classes_admin on membership_classes for all using (is_admin(league_id)) with check (is_admin(league_id));
