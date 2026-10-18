-- Row Level Security. Server-side checks in the app mirror these rules; RLS is the last line of defence.
-- Principles:
--   * Only league members can read anything.
--   * Managers reach only the child profile(s) linked to their account (guardian_child_links).
--   * Participation / attendance rows are admin-only. Children read only aggregate results.
--   * Other managers' unsaved or pending squads are never readable; squads become readable after lock.
--   * Managers write squads/chips ONLY through SECURITY DEFINER functions that enforce deadlines.

create or replace function is_service() returns boolean language sql stable as $$
  select coalesce(current_setting('request.jwt.claim.role', true), '') = 'service_role'
$$;

create or replace function is_member(p_league uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from league_memberships m where m.league_id = p_league and m.user_id = auth.uid() and not m.disabled)
$$;

create or replace function is_admin(p_league uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from league_memberships m where m.league_id = p_league and m.user_id = auth.uid() and not m.disabled and m.role = 'admin')
$$;

create or replace function league_of_season(p_season uuid) returns uuid language sql stable security definer set search_path = public as $$
  select league_id from seasons where id = p_season
$$;
create or replace function league_of_child(p_child uuid) returns uuid language sql stable security definer set search_path = public as $$
  select league_id from children where id = p_child
$$;
create or replace function league_of_team(p_team uuid) returns uuid language sql stable security definer set search_path = public as $$
  select s.league_id from fantasy_teams t join seasons s on s.id = t.season_id where t.id = p_team
$$;
create or replace function league_of_round(p_round uuid) returns uuid language sql stable security definer set search_path = public as $$
  select s.league_id from rounds r join seasons s on s.id = r.season_id where r.id = p_round
$$;

create or replace function manages_child(p_child uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from guardian_child_links l
    join children c on c.id = l.child_id
    join league_memberships m on m.league_id = c.league_id and m.user_id = l.user_id and not m.disabled
    where l.user_id = auth.uid() and l.child_id = p_child
  )
$$;

create or replace function manages_team(p_team uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from fantasy_teams t where t.id = p_team and manages_child(t.manager_child_id))
$$;

create or replace function round_is_published(p_round uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from rounds r where r.id = p_round and r.status in ('locked', 'finalized'))
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'leagues','profiles','league_memberships','seasons','season_card_templates','children','guardian_child_links',
    'child_invites','season_players','player_photo_uploads','fantasy_teams','team_squad_members','rounds',
    'round_squad_snapshots','round_squad_snapshot_members','transfers','activity_definitions','activity_versions',
    'activity_occurrences','participation_records','score_adjustments','chip_allocations','chip_activations',
    'free_hit_backups','player_round_results','player_round_flags','team_round_results','audit_logs','idempotency_keys'
  ] loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- leagues / profiles / memberships
create policy leagues_read on leagues for select using (is_member(id));
create policy leagues_admin on leagues for all using (is_admin(id)) with check (is_admin(id));

create policy profiles_self on profiles for select using (id = auth.uid());
create policy profiles_admin_read on profiles for select using (
  exists (select 1 from league_memberships m where m.user_id = profiles.id and is_admin(m.league_id)));

create policy memberships_self on league_memberships for select using (user_id = auth.uid());
create policy memberships_admin on league_memberships for all using (is_admin(league_id)) with check (is_admin(league_id));

-- season & shared card template (members read, admins write)
create policy seasons_read on seasons for select using (is_member(league_id));
create policy seasons_admin on seasons for all using (is_admin(league_id)) with check (is_admin(league_id));
create policy templates_read on season_card_templates for select using (is_member(league_of_season(season_id)));
create policy templates_admin on season_card_templates for all
  using (is_admin(league_of_season(season_id))) with check (is_admin(league_of_season(season_id)));
create policy season_players_read on season_players for select using (is_member(league_of_season(season_id)));
create policy season_players_admin on season_players for all
  using (is_admin(league_of_season(season_id))) with check (is_admin(league_of_season(season_id)));

-- children
create policy children_read on children for select using (is_member(league_id) and (not archived or is_admin(league_id)));
create policy children_admin on children for all using (is_admin(league_id)) with check (is_admin(league_id));
create policy links_self on guardian_child_links for select using (user_id = auth.uid());
create policy links_admin on guardian_child_links for all
  using (is_admin(league_of_child(child_id))) with check (is_admin(league_of_child(child_id)));
create policy invites_admin on child_invites for all
  using (is_admin(league_of_child(child_id))) with check (is_admin(league_of_child(child_id)));

-- photos: pending uploads are visible to the uploader's child manager and admins only
create policy photos_read on player_photo_uploads for select using (manages_child(child_id) or is_admin(league_of_child(child_id)));
create policy photos_insert on player_photo_uploads for insert
  with check (manages_child(child_id) or is_admin(league_of_child(child_id)));
create policy photos_delete on player_photo_uploads for delete
  using (manages_child(child_id) or is_admin(league_of_child(child_id)));
create policy photos_admin on player_photo_uploads for update
  using (is_admin(league_of_child(child_id))) with check (is_admin(league_of_child(child_id)));

-- teams: names visible to members; the live squad only to its manager and admins
create policy teams_read on fantasy_teams for select using (is_member(league_of_season(season_id)));
create policy teams_admin on fantasy_teams for all
  using (is_admin(league_of_season(season_id))) with check (is_admin(league_of_season(season_id)));
create policy squad_read on team_squad_members for select using (manages_team(team_id) or is_admin(league_of_team(team_id)));
create policy squad_admin on team_squad_members for all
  using (is_admin(league_of_team(team_id))) with check (is_admin(league_of_team(team_id)));

-- rounds
create policy rounds_read on rounds for select using (is_member(league_of_season(season_id)));
create policy rounds_admin on rounds for all
  using (is_admin(league_of_season(season_id))) with check (is_admin(league_of_season(season_id)));

-- snapshots: published squads (locked/finalized rounds) are readable by members
create policy snapshots_read on round_squad_snapshots for select using (
  manages_team(team_id) or is_admin(league_of_team(team_id))
  or (is_member(league_of_team(team_id)) and round_is_published(round_id)));
create policy snapshot_members_read on round_squad_snapshot_members for select using (
  exists (select 1 from round_squad_snapshots s where s.id = snapshot_id and (
    manages_team(s.team_id) or is_admin(league_of_team(s.team_id))
    or (is_member(league_of_team(s.team_id)) and round_is_published(s.round_id)))));

create policy transfers_read on transfers for select using (manages_team(team_id) or is_admin(league_of_team(team_id)));
create policy chips_read on chip_activations for select using (manages_team(team_id) or is_admin(league_of_team(team_id)));
create policy chip_alloc_read on chip_allocations for select using (manages_team(team_id) or is_admin(league_of_team(team_id)));
create policy fh_read on free_hit_backups for select using (manages_team(team_id) or is_admin(league_of_team(team_id)));
create policy chips_admin on chip_activations for all
  using (is_admin(league_of_team(team_id))) with check (is_admin(league_of_team(team_id)));

-- activities: members only see the published, child-visible challenge; everything else is admin-only
create policy activities_admin on activity_definitions for all using (is_admin(league_id)) with check (is_admin(league_id));
create policy activities_child_visible on activity_definitions for select
  using (is_member(league_id) and child_visible and status = 'active');
create policy activity_versions_admin on activity_versions for all
  using (exists (select 1 from activity_definitions a where a.id = activity_id and is_admin(a.league_id)))
  with check (exists (select 1 from activity_definitions a where a.id = activity_id and is_admin(a.league_id)));
create policy occurrences_admin on activity_occurrences for all
  using (exists (select 1 from activity_definitions a where a.id = activity_id and is_admin(a.league_id)))
  with check (exists (select 1 from activity_definitions a where a.id = activity_id and is_admin(a.league_id)));
create policy occurrences_published on activity_occurrences for select using (
  published and exists (select 1 from activity_definitions a
    where a.id = activity_id and a.child_visible and a.status = 'active' and is_member(a.league_id)));

-- PRIVATE attendance data: admin only, no member policy at all
create policy participation_admin on participation_records for all
  using (exists (select 1 from activity_occurrences o join activity_definitions a on a.id = o.activity_id
                 where o.id = occurrence_id and is_admin(a.league_id)))
  with check (exists (select 1 from activity_occurrences o join activity_definitions a on a.id = o.activity_id
                 where o.id = occurrence_id and is_admin(a.league_id)));
create policy adjustments_admin on score_adjustments for all
  using (is_admin(league_of_round(round_id))) with check (is_admin(league_of_round(round_id)));
create policy flags_admin on player_round_flags for all
  using (is_admin(league_of_round(round_id))) with check (is_admin(league_of_round(round_id)));

-- aggregate, child-readable results
create policy player_results_read on player_round_results for select
  using (is_member(league_of_round(round_id)) and round_is_published(round_id));
create policy player_results_admin on player_round_results for all
  using (is_admin(league_of_round(round_id))) with check (is_admin(league_of_round(round_id)));
create policy team_results_read on team_round_results for select
  using (is_member(league_of_round(round_id)) and round_is_published(round_id));
create policy team_results_admin on team_round_results for all
  using (is_admin(league_of_round(round_id))) with check (is_admin(league_of_round(round_id)));

create policy audit_admin_read on audit_logs for select using (is_admin(league_id));
-- idempotency_keys: no policies => only SECURITY DEFINER functions touch it
