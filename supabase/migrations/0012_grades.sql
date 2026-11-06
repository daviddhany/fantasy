-- School years: grade 5 and grade 6 play in separate leagues (market, standings, squads). A class belongs to one grade.
create table grades (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues on delete cascade,
  name text not null,
  level int not null check (level between 1 and 12),
  position int not null,
  unique (league_id, name),
  unique (league_id, level)
);
alter table grades enable row level security;
create policy grades_read on grades for select using (is_member(league_id));
create policy grades_admin on grades for all using (is_admin(league_id)) with check (is_admin(league_id));

insert into grades (league_id, name, level, position)
select id, 'سنة خامسة', 5, 1 from leagues
union all
select id, 'سنة سادسة', 6, 2 from leagues;

alter table classes add column grade_id uuid references grades;
update classes c set grade_id = (select g.id from grades g where g.league_id = c.league_id and g.level = 5);
alter table classes alter column grade_id set not null;
