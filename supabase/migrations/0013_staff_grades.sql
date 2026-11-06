-- Servants (admins) and servant groups can be responsible for a whole school year: they see the children of that grade only.
create table staff_team_grades (
  team_id uuid not null references staff_teams on delete cascade,
  grade_id uuid not null references grades on delete cascade,
  primary key (team_id, grade_id)
);
create table membership_grades (
  league_id uuid not null,
  user_id uuid not null,
  grade_id uuid not null references grades on delete cascade,
  primary key (league_id, user_id, grade_id),
  foreign key (league_id, user_id) references league_memberships (league_id, user_id) on delete cascade
);
alter table staff_team_grades enable row level security;
alter table membership_grades enable row level security;
create policy staff_team_grades_admin on staff_team_grades for all
  using (exists (select 1 from staff_teams t where t.id = team_id and is_admin(t.league_id)))
  with check (exists (select 1 from staff_teams t where t.id = team_id and is_admin(t.league_id)));
create policy membership_grades_admin on membership_grades for all using (is_admin(league_id)) with check (is_admin(league_id));
