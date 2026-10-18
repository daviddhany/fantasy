-- Champions League (دوري الأبطال) - core schema.
-- Everything is scoped by league_id / season_id. Shared card stats live ONCE in season_card_templates.
-- Private attendance data (participation_records, score_adjustments, player_round_flags) is kept in
-- separate tables from the child-readable aggregates (player_round_results, team_round_results).


create type app_role as enum ('admin', 'guardian');
create type round_status as enum ('upcoming', 'open', 'locked', 'finalized');
create type chip_type as enum ('FH', 'WC', 'TC', 'BB');
create type activity_status as enum ('active', 'disabled', 'archived');
create type recurrence_kind as enum ('weekly', 'fortnightly', 'monthly', 'custom');
create type squad_scope as enum ('permanent', 'freehit');
create type squad_slot as enum ('starter', 'sub');
create type photo_status as enum ('pending', 'approved', 'rejected', 'replaced');

create table leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

-- One row per authenticated user (guardian or servant). Children never need their own email.
create table profiles (
  id uuid primary key,                       -- = auth.users.id
  display_name text not null,
  created_at timestamptz not null default now()
);

create table league_memberships (
  league_id uuid not null references leagues on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  role app_role not null,
  disabled boolean not null default false,
  primary key (league_id, user_id)
);

create table seasons (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues on delete cascade,
  name text not null,
  starts_on date not null,
  ends_on date not null,
  budget int not null check (budget >= 0),
  player_price int not null check (player_price >= 1),
  squad_size int not null check (squad_size >= 2),
  starters int not null check (starters >= 2),
  subs int not null check (subs >= 0),
  allow_self_select boolean not null default true,
  free_transfers_per_round int not null default 1 check (free_transfers_per_round >= 0),
  extra_transfer_penalty int not null default 4 check (extra_transfer_penalty >= 0),
  max_banked_transfers int not null default 2 check (max_banked_transfers >= 0),
  chip_rules jsonb not null default
    '{"FH":{"enabled":true,"usesPerSeason":1},"WC":{"enabled":true,"usesPerSeason":1},"TC":{"enabled":true,"usesPerSeason":1},"BB":{"enabled":true,"usesPerSeason":1}}',
  late_registration boolean not null default true,
  photo_approval boolean not null default false,
  max_upload_mb int not null default 5 check (max_upload_mb between 1 and 10),
  card_template_version int not null default 1,
  created_at timestamptz not null default now(),
  check (starters + subs = squad_size),
  check (budget >= squad_size * player_price),   -- the budget must afford a full squad
  check (ends_on >= starts_on)
);

-- Shared decorative stats: ONE template per season (versioned), never per child.
create table season_card_templates (
  season_id uuid not null references seasons on delete cascade,
  version int not null,
  overall int not null check (overall between 1 and 99),
  pac int not null check (pac between 1 and 99),
  sho int not null check (sho between 1 and 99),
  pas int not null check (pas between 1 and 99),
  dri int not null check (dri between 1 and 99),
  def int not null check (def between 1 and 99),
  phy int not null check (phy between 1 and 99),
  frame text not null default 'gold',
  created_at timestamptz not null default now(),
  primary key (season_id, version)
);

-- Child profile. Deliberately has NO stat / rating / price columns.
create table children (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 24),
  avatar_preset int not null default 0 check (avatar_preset between 0 and 11),
  approved_photo_path text,
  photo_rev int not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

-- The ONLY mapping from an account to the child profiles it may manage.
create table guardian_child_links (
  user_id uuid not null references profiles on delete cascade,
  child_id uuid not null references children on delete cascade,
  primary key (user_id, child_id)
);

create table child_invites (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references children on delete cascade,
  code_hash text not null unique,             -- sha256 of the one-time code; the code itself is never stored
  expires_at timestamptz not null,
  used_at timestamptz,
  created_by uuid references profiles,
  created_at timestamptz not null default now()
);

create table season_players (
  season_id uuid not null references seasons on delete cascade,
  child_id uuid not null references children on delete cascade,
  available boolean not null default true,    -- false => cannot be newly bought
  primary key (season_id, child_id)
);

create table player_photo_uploads (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references children on delete cascade,
  storage_path text not null unique,
  status photo_status not null default 'pending',
  uploaded_by uuid references profiles,
  created_at timestamptz not null default now()
);
create unique index one_pending_photo_per_child on player_photo_uploads (child_id) where status = 'pending';

create table fantasy_teams (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons on delete cascade,
  manager_child_id uuid not null references children,
  name text not null check (char_length(name) between 2 and 24),
  badge text not null,
  allowance int not null default 1 check (allowance >= 0),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (season_id, manager_child_id)
);
create unique index fantasy_team_name_unique on fantasy_teams (season_id, lower(name)) where not archived;

create table team_squad_members (
  team_id uuid not null references fantasy_teams on delete cascade,
  scope squad_scope not null default 'permanent',
  child_id uuid not null references children,
  slot squad_slot not null,
  position int not null,
  is_captain boolean not null default false,
  is_vice boolean not null default false,
  primary key (team_id, scope, child_id),
  check (not (is_captain and is_vice)),
  check (slot = 'starter' or not (is_captain or is_vice))   -- C and VC must be starters
);
create unique index one_captain on team_squad_members (team_id, scope) where is_captain;
create unique index one_vice on team_squad_members (team_id, scope) where is_vice;

create table rounds (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references seasons on delete cascade,
  number int not null,
  name text not null,
  starts_at timestamptz not null,             -- stored in UTC, displayed in Africa/Cairo
  ends_at timestamptz not null,
  deadline_at timestamptz not null,
  status round_status not null default 'upcoming',
  locked_at timestamptz,
  finalized_at timestamptz,
  card_template_version int,                  -- frozen at lock: the context the round was played in
  player_price int,
  unique (season_id, number),
  check (ends_at >= starts_at),
  check (deadline_at <= ends_at)
);
create unique index one_open_round on rounds (season_id) where status = 'open';

create table round_squad_snapshots (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds on delete cascade,
  team_id uuid not null references fantasy_teams on delete cascade,
  eligible boolean not null,
  ineligible_reason text,
  chip chip_type,
  free_available int not null default 0,
  transfers_counted int not null default 0,
  deduction int not null default 0,
  player_price int not null,
  card_template_version int not null,
  locked_at timestamptz not null default now(),
  unique (round_id, team_id)
);

create table round_squad_snapshot_members (
  snapshot_id uuid not null references round_squad_snapshots on delete cascade,
  child_id uuid not null references children,
  slot squad_slot not null,
  position int not null,
  is_captain boolean not null default false,
  is_vice boolean not null default false,
  primary key (snapshot_id, child_id)
);

-- Snapshots are immutable once written.
create function forbid_snapshot_change() returns trigger language plpgsql as $$
begin
  raise exception 'round snapshots are immutable';
end $$;
create trigger snapshots_immutable before update or delete on round_squad_snapshots
  for each row execute function forbid_snapshot_change();
create trigger snapshot_members_immutable before update or delete on round_squad_snapshot_members
  for each row execute function forbid_snapshot_change();

create table transfers (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references fantasy_teams on delete cascade,
  round_id uuid not null references rounds,
  out_child_id uuid not null references children,
  in_child_id uuid not null references children,
  scope squad_scope not null default 'permanent',
  status text not null default 'confirmed' check (status in ('confirmed', 'voided')),
  idem_key text not null,
  created_at timestamptz not null default now()
);
create index transfers_team_round on transfers (team_id, round_id);

create table activity_definitions (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references leagues on delete cascade,
  name text not null,
  points int not null check (points between 0 and 100),
  recurrence recurrence_kind not null default 'weekly',
  counts_as_participation boolean not null default true,
  child_visible boolean not null default false,
  status activity_status not null default 'active',
  version int not null default 1
);

create table activity_versions (
  activity_id uuid not null references activity_definitions,
  version int not null,
  name text not null,
  points int not null,
  counts_as_participation boolean not null,
  created_at timestamptz not null default now(),
  primary key (activity_id, version)
);

create table activity_occurrences (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references activity_definitions,
  round_id uuid not null references rounds,    -- exactly one round
  occurs_on date not null,
  title text not null,
  instructions text not null default '',
  published boolean not null default false,
  points_override int,
  unique (activity_id, round_id, occurs_on)
);

-- PRIVATE. Admin-only (see RLS). Participation is stored separately from points.
create table participation_records (
  id uuid primary key default gen_random_uuid(),
  occurrence_id uuid not null references activity_occurrences,
  child_id uuid not null references children,
  points int not null check (points between 0 and 100),
  activity_version int not null,
  counts_as_participation boolean not null,
  created_by uuid references profiles,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_reason text,
  unique (occurrence_id, child_id)             -- no duplicates per player+occurrence
);

create table score_adjustments (               -- PRIVATE; never counts as participation
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds,
  child_id uuid not null references children,
  points int not null,
  reason text not null check (char_length(reason) >= 3),
  created_by uuid references profiles,
  created_at timestamptz not null default now(),
  voided boolean not null default false
);

create table chip_allocations (
  team_id uuid not null references fantasy_teams on delete cascade,
  chip chip_type not null,
  uses_allowed int not null default 1,
  primary key (team_id, chip)
);

create table chip_activations (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references fantasy_teams on delete cascade,
  round_id uuid not null references rounds,
  chip chip_type not null,
  status text not null default 'active' check (status in ('active', 'cancelled', 'consumed')),
  created_at timestamptz not null default now()
);
create unique index one_active_chip on chip_activations (team_id, round_id) where status = 'active';

create table free_hit_backups (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references fantasy_teams on delete cascade,
  round_id uuid not null references rounds,
  allowance int not null,
  squad jsonb not null,
  status text not null default 'held' check (status in ('held', 'restored'))
);

-- Child-readable aggregates.
create table player_round_results (
  round_id uuid not null references rounds on delete cascade,
  child_id uuid not null references children,
  points int not null default 0,
  primary key (round_id, child_id)
);

-- PRIVATE flag (admin-only): whether a player counted as participating.
create table player_round_flags (
  round_id uuid not null references rounds on delete cascade,
  child_id uuid not null references children,
  participated boolean not null default false,
  primary key (round_id, child_id)
);

create table team_round_results (
  round_id uuid not null references rounds on delete cascade,
  team_id uuid not null references fantasy_teams on delete cascade,
  eligible boolean not null,
  starter_points int not null default 0,
  captain_bonus int not null default 0,
  bench_points int not null default 0,
  deduction int not null default 0,
  total int not null default 0,
  multiplier int not null default 1,
  recipient_id uuid references children,
  recipient_role text check (recipient_role in ('captain', 'vice')),
  chip chip_type,
  primary key (round_id, team_id)
);

create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  league_id uuid references leagues on delete cascade,
  at timestamptz not null default now(),
  actor uuid,
  action text not null,
  entity text not null,
  entity_id text,
  reason text,
  details jsonb not null default '{}'
);
create index audit_logs_league_at on audit_logs (league_id, at desc);

create table idempotency_keys (
  key text primary key,
  result jsonb not null,
  created_at timestamptz not null default now()
);
