-- Classes, dynamic player prices, team bank, super admin role, sheet sync.
alter type app_role add value if not exists 'superadmin';

create table classes (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues on delete cascade,
  name text not null,
  letter text not null check (char_length(letter) = 1),
  position int not null,
  unique (league_id, letter),
  unique (league_id, name)
);
alter table classes enable row level security;
create policy classes_read on classes for select using (is_member(league_id));
create policy classes_admin on classes for all using (is_admin(league_id)) with check (is_admin(league_id));

alter table children add column code text;
alter table children add column class_id uuid references classes on delete set null;
create unique index children_code_unique on children (league_id, code) where code is not null;

alter table seasons add column price_step int not null default 25 check (price_step >= 0);
alter table seasons add column max_price_bonus int not null default 3 check (max_price_bonus >= 0);
alter table seasons add column class_leagues boolean not null default true;
alter table seasons add column sheet_id text;
alter table seasons add column sheet_synced_at timestamptz;

alter table fantasy_teams add column bank int not null default 0;
alter table fantasy_teams add column temp_bank int;
alter table free_hit_backups add column bank int not null default 0;

-- super admins have every admin right (compare as text: a new enum value cannot be used in the same transaction)
create or replace function is_admin(p_league uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from league_memberships m where m.league_id = p_league and m.user_id = auth.uid() and not m.disabled and m.role::text in ('admin', 'superadmin'))
$$;
