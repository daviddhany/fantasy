-- Transactional game logic as SECURITY DEFINER functions. Each function:
--   * verifies the caller (manager of the team, league admin, or service role for the scheduled job);
--   * enforces the deadline itself (a late cron job can never allow a late edit);
--   * runs in a single transaction (a function call is atomic);
--   * is idempotent where a client might retry (confirm_squad via idempotency keys, lock_round by state).
-- These mirror src/lib/domain/*.ts, which is the executable specification covered by Vitest.

create or replace function write_audit(p_league uuid, p_action text, p_entity text, p_entity_id text, p_details jsonb default '{}', p_reason text default null)
returns void language sql security definer set search_path = public as $$
  insert into audit_logs (league_id, actor, action, entity, entity_id, details, reason)
  values (p_league, auth.uid(), p_action, p_entity, p_entity_id, p_details, p_reason)
$$;

create or replace function editable_round(p_season uuid) returns rounds language sql stable security definer set search_path = public as $$
  select r from rounds r where r.season_id = p_season and r.status = 'open' and now() < r.deadline_at order by r.number limit 1
$$;

create or replace function transfer_deduction(p_counted int, p_free int, p_chip chip_type, p_penalty int)
returns int language sql immutable as $$
  select case when p_chip in ('FH', 'WC') then 0 else greatest(0, p_counted - greatest(0, p_free)) * p_penalty end
$$;

create or replace function next_allowance(p_free int, p_counted int, p_chip chip_type, p_per_round int, p_max int)
returns int language sql immutable as $$
  select case when p_chip in ('FH', 'WC') then p_free
              else least(p_max, greatest(0, p_free - p_counted) + p_per_round) end
$$;

-- Team creation for the caller's own child profile.
create or replace function create_team(p_child uuid, p_season uuid, p_name text, p_badge text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_free int;
begin
  if not (manages_child(p_child) or is_admin(league_of_child(p_child))) then raise exception 'forbidden' using errcode = '42501'; end if;
  if league_of_child(p_child) <> league_of_season(p_season) then raise exception 'wrong_league'; end if;
  select free_transfers_per_round into v_free from seasons where id = p_season;
  insert into fantasy_teams (season_id, manager_child_id, name, badge, allowance)
  values (p_season, p_child, btrim(p_name), p_badge, v_free) returning id into v_id;
  insert into chip_allocations (team_id, chip, uses_allowed)
    select v_id, c::chip_type, coalesce((s.chip_rules -> c ->> 'usesPerSeason')::int, 1)
    from seasons s, unnest(array['FH', 'WC', 'TC', 'BB']) c where s.id = p_season;
  perform write_audit(league_of_season(p_season), 'team.create', 'team', v_id::text);
  return v_id;
end $$;

create or replace function confirm_squad(p_team uuid, p_starters uuid[], p_subs uuid[], p_captain uuid, p_vice uuid, p_idem text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_team fantasy_teams; v_season seasons; v_round rounds; v_chip chip_type; v_scope squad_scope;
  v_prev uuid[]; v_all uuid[]; v_in uuid[]; v_out uuid[]; v_initial boolean; v_count int := 0;
  v_before int := 0; v_after int := 0; v_key text; v_cached jsonb; v_result jsonb; v_bad int;
begin
  select * into v_team from fantasy_teams where id = p_team and not archived for update;   -- serialises concurrent submits
  if not found then raise exception 'team_not_found'; end if;
  select * into v_season from seasons where id = v_team.season_id;
  if not (manages_team(p_team) or is_admin(v_season.league_id)) then raise exception 'forbidden' using errcode = '42501'; end if;

  v_key := p_team::text || ':confirm:' || p_idem;
  select result into v_cached from idempotency_keys where key = v_key;
  if found then return v_cached; end if;

  v_all := coalesce(p_starters, '{}') || coalesce(p_subs, '{}');
  v_initial := not exists (select 1 from team_squad_members where team_id = p_team and scope = 'permanent');
  v_round := editable_round(v_season.id);
  if v_round.id is null and not (v_initial and v_season.late_registration) then
    raise exception 'deadline_passed';
  end if;

  if cardinality(coalesce(p_starters, '{}')) <> v_season.starters then raise exception 'starters_count'; end if;
  if cardinality(coalesce(p_subs, '{}')) <> v_season.subs then raise exception 'subs_count'; end if;
  if cardinality(v_all) <> v_season.squad_size then raise exception 'squad_size'; end if;
  if (select count(distinct x) from unnest(v_all) x) <> cardinality(v_all) then raise exception 'duplicate_player'; end if;
  if p_captain is null or p_vice is null then raise exception 'captain_missing'; end if;
  if p_captain = p_vice then raise exception 'captain_eq_vice'; end if;
  if not (p_captain = any (p_starters)) or not (p_vice = any (p_starters)) then raise exception 'captain_bench'; end if;
  if cardinality(v_all) * v_season.player_price > v_season.budget then raise exception 'over_budget'; end if;

  if v_round.id is not null then
    select chip into v_chip from chip_activations where team_id = p_team and round_id = v_round.id and status = 'active';
  end if;
  v_scope := case when v_chip = 'FH' then 'freehit' else 'permanent' end;

  select coalesce(array_agg(child_id order by position), '{}') into v_prev from team_squad_members
   where team_id = p_team and scope = (case when v_scope = 'freehit' and exists (select 1 from team_squad_members where team_id = p_team and scope = 'freehit')
                                            then 'freehit' else 'permanent' end)::squad_scope;
  select count(*) into v_bad from unnest(v_all) x
    where not exists (select 1 from children c where c.id = x and c.league_id = v_season.league_id and not c.archived);
  if v_bad > 0 then raise exception 'unknown_player'; end if;

  select coalesce(array_agg(x), '{}') into v_in from unnest(v_all) x where x <> all (v_prev);
  select coalesce(array_agg(x), '{}') into v_out from unnest(v_prev) x where x <> all (v_all);
  -- newly bought players must be available; self-selection must be allowed
  if exists (select 1 from unnest(v_in) x join season_players sp on sp.child_id = x and sp.season_id = v_season.id where not sp.available) then
    raise exception 'inactive_player';
  end if;
  if not v_season.allow_self_select and v_team.manager_child_id = any (v_in) then raise exception 'self_select'; end if;

  if not v_initial and v_round.id is not null then
    v_count := cardinality(v_out);
    insert into transfers (team_id, round_id, out_child_id, in_child_id, scope, idem_key)
      select p_team, v_round.id, o.x, i.x, v_scope, p_idem
      from unnest(v_out) with ordinality o(x, n) join unnest(v_in) with ordinality i(x, n) using (n);
  end if;

  delete from team_squad_members where team_id = p_team and scope = v_scope;
  insert into team_squad_members (team_id, scope, child_id, slot, position, is_captain, is_vice)
    select p_team, v_scope, x, 'starter', n, x = p_captain, x = p_vice from unnest(p_starters) with ordinality t(x, n);
  insert into team_squad_members (team_id, scope, child_id, slot, position, is_captain, is_vice)
    select p_team, v_scope, x, 'sub', n + cardinality(p_starters), false, false from unnest(p_subs) with ordinality t(x, n);

  if v_round.id is not null then
    select count(*) into v_after from transfers
     where team_id = p_team and round_id = v_round.id and scope = 'permanent' and status = 'confirmed';
    v_before := v_after - (case when v_scope = 'permanent' then v_count else 0 end);
  end if;
  v_result := jsonb_build_object('teamId', p_team, 'roundId', v_round.id, 'transfers', v_count, 'initial', v_initial,
    'deductionNow', transfer_deduction(v_after, v_team.allowance, v_chip, v_season.extra_transfer_penalty)
                  - transfer_deduction(v_before, v_team.allowance, v_chip, v_season.extra_transfer_penalty));
  insert into idempotency_keys (key, result) values (v_key, v_result);
  perform write_audit(v_season.league_id, case when v_initial then 'squad.create' else 'squad.confirm' end, 'team', p_team::text, v_result);
  return v_result;
end $$;

-- Activate / switch / cancel (p_chip = null) the chip for the editable round.
create or replace function set_chip(p_team uuid, p_chip chip_type)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_team fantasy_teams; v_season seasons; v_round rounds; v_cur chip_activations; v_used int; v_allowed int;
begin
  select * into v_team from fantasy_teams where id = p_team and not archived for update;
  if not found then raise exception 'team_not_found'; end if;
  select * into v_season from seasons where id = v_team.season_id;
  if not (manages_team(p_team) or is_admin(v_season.league_id)) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_round := editable_round(v_season.id);
  if v_round.id is null then raise exception 'deadline_passed'; end if;
  select * into v_cur from chip_activations where team_id = p_team and round_id = v_round.id and status = 'active';
  if v_cur.id is not null and v_cur.chip = p_chip then return jsonb_build_object('chip', p_chip); end if;

  if p_chip is not null then
    if not exists (select 1 from team_squad_members where team_id = p_team and scope = 'permanent') then raise exception 'no_squad'; end if;
    if not coalesce((v_season.chip_rules -> p_chip::text ->> 'enabled')::boolean, false) then raise exception 'chip_disabled'; end if;
    select count(*) into v_used from chip_activations where team_id = p_team and chip = p_chip and status = 'consumed';
    select coalesce(uses_allowed, 1) into v_allowed from chip_allocations where team_id = p_team and chip = p_chip;
    if v_used >= coalesce(v_allowed, 1) then raise exception 'chip_used'; end if;
  end if;

  if v_cur.id is not null then
    update chip_activations set status = 'cancelled' where id = v_cur.id;
    if v_cur.chip = 'FH' then
      -- discard temporary changes; the permanent squad was never touched
      delete from team_squad_members where team_id = p_team and scope = 'freehit';
      update transfers set status = 'voided' where team_id = p_team and round_id = v_round.id and scope = 'freehit';
      update fantasy_teams set allowance = (select allowance from free_hit_backups where team_id = p_team and round_id = v_round.id and status = 'held')
       where id = p_team and exists (select 1 from free_hit_backups where team_id = p_team and round_id = v_round.id and status = 'held');
      update free_hit_backups set status = 'restored' where team_id = p_team and round_id = v_round.id and status = 'held';
    end if;
  end if;

  if p_chip is not null then
    insert into chip_activations (team_id, round_id, chip) values (p_team, v_round.id, p_chip);
    if p_chip = 'FH' then
      insert into free_hit_backups (team_id, round_id, allowance, squad)
        select p_team, v_round.id, v_team.allowance, coalesce(jsonb_agg(to_jsonb(m)), '[]')
        from team_squad_members m where m.team_id = p_team and m.scope = 'permanent';
      insert into team_squad_members (team_id, scope, child_id, slot, position, is_captain, is_vice)
        select team_id, 'freehit', child_id, slot, position, is_captain, is_vice
        from team_squad_members where team_id = p_team and scope = 'permanent';
    end if;
  end if;
  perform write_audit(v_season.league_id, case when p_chip is null then 'chip.cancel' else 'chip.activate' end, 'team', p_team::text,
                      jsonb_build_object('chip', p_chip, 'roundId', v_round.id));
  return jsonb_build_object('chip', p_chip, 'roundId', v_round.id);
end $$;

-- Deterministic, idempotent: replaces computed results for the round.
create or replace function compute_round(p_round uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_round rounds; s record; v_mult int; v_rec uuid; v_role text; v_starters int; v_bonus int; v_bench int;
begin
  select * into v_round from rounds where id = p_round;
  if not found then raise exception 'round_not_found'; end if;
  if not (is_service() or is_admin(league_of_round(p_round))) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_round.status in ('upcoming', 'open') then return; end if;

  delete from player_round_results where round_id = p_round;
  delete from player_round_flags where round_id = p_round;
  insert into player_round_results (round_id, child_id, points)
    select p_round, c.id,
      coalesce((select sum(pr.points) from participation_records pr join activity_occurrences o on o.id = pr.occurrence_id
                 where o.round_id = p_round and pr.child_id = c.id and pr.voided_at is null), 0)
    + coalesce((select sum(a.points) from score_adjustments a where a.round_id = p_round and a.child_id = c.id and not a.voided), 0)
    from children c where c.league_id = league_of_round(p_round) and not c.archived;
  insert into player_round_flags (round_id, child_id, participated)
    select p_round, c.id,
      exists (select 1 from participation_records pr join activity_occurrences o on o.id = pr.occurrence_id
               where o.round_id = p_round and pr.child_id = c.id and pr.voided_at is null and pr.counts_as_participation)
    from children c where c.league_id = league_of_round(p_round) and not c.archived;

  delete from team_round_results where round_id = p_round;
  for s in select * from round_squad_snapshots where round_id = p_round loop
    if not s.eligible then
      insert into team_round_results (round_id, team_id, eligible) values (p_round, s.team_id, false);
      continue;
    end if;
    v_mult := case when s.chip = 'TC' then 3 else 2 end;
    select coalesce(sum(r.points), 0) into v_starters from round_squad_snapshot_members m
      join player_round_results r on r.round_id = p_round and r.child_id = m.child_id where m.snapshot_id = s.id and m.slot = 'starter';
    -- captain if participated, else vice if participated, else nobody (a zero score alone never triggers fallback)
    select m.child_id, case when m.is_captain then 'captain' else 'vice' end into v_rec, v_role
      from round_squad_snapshot_members m join player_round_flags f on f.round_id = p_round and f.child_id = m.child_id
     where m.snapshot_id = s.id and (m.is_captain or m.is_vice) and f.participated
     order by m.is_captain desc limit 1;
    v_bonus := coalesce((select r.points from player_round_results r where r.round_id = p_round and r.child_id = v_rec), 0) * (v_mult - 1);
    v_bench := case when s.chip = 'BB' then coalesce((select sum(r.points) from round_squad_snapshot_members m
        join player_round_results r on r.round_id = p_round and r.child_id = m.child_id where m.snapshot_id = s.id and m.slot = 'sub'), 0) else 0 end;
    insert into team_round_results (round_id, team_id, eligible, starter_points, captain_bonus, bench_points, deduction, total, multiplier, recipient_id, recipient_role, chip)
    values (p_round, s.team_id, true, v_starters, v_bonus, v_bench, s.deduction, v_starters + v_bonus + v_bench - s.deduction, v_mult, v_rec, v_role, s.chip);
    v_rec := null; v_role := null;
  end loop;
end $$;

-- Idempotent lock. Safe to run repeatedly from a scheduled job; only service role / admins may call it.
create or replace function lock_round(p_round uuid, p_manual boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_round rounds; v_season seasons; t record; v_snap uuid; v_chip chip_type; v_counted int; v_squad_exists boolean;
  v_n int := 0; v_bad int := 0; v_next uuid;
begin
  select * into v_round from rounds where id = p_round for update;
  if not found then raise exception 'round_not_found'; end if;
  select * into v_season from seasons where id = v_round.season_id;
  if not (is_service() or is_admin(v_season.league_id)) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_round.status in ('locked', 'finalized') then return jsonb_build_object('alreadyLocked', true); end if;
  if v_round.status <> 'open' then raise exception 'round_state'; end if;
  if not p_manual and now() < v_round.deadline_at then raise exception 'before_deadline'; end if;

  for t in select * from fantasy_teams where season_id = v_round.season_id and not archived loop
    if exists (select 1 from round_squad_snapshots where round_id = p_round and team_id = t.id) then continue; end if;
    select chip into v_chip from chip_activations where team_id = t.id and round_id = p_round and status = 'active';
    select exists (select 1 from team_squad_members where team_id = t.id and scope = 'permanent') into v_squad_exists;
    select count(*) into v_counted from transfers where team_id = t.id and round_id = p_round and scope = 'permanent' and status = 'confirmed';
    insert into round_squad_snapshots (round_id, team_id, eligible, ineligible_reason, chip, free_available, transfers_counted, deduction, player_price, card_template_version)
    values (p_round, t.id, v_squad_exists, case when v_squad_exists then null else 'no_complete_squad' end,
            case when v_squad_exists then v_chip end, t.allowance, v_counted,
            case when v_squad_exists then transfer_deduction(v_counted, t.allowance, v_chip, v_season.extra_transfer_penalty) else 0 end,
            v_season.player_price, v_season.card_template_version)
    returning id into v_snap;
    v_n := v_n + 1;
    if not v_squad_exists then v_bad := v_bad + 1; continue; end if;
    insert into round_squad_snapshot_members (snapshot_id, child_id, slot, position, is_captain, is_vice)
      select v_snap, child_id, slot, position, is_captain, is_vice from team_squad_members
       where team_id = t.id and scope = (case when v_chip = 'FH' then 'freehit' else 'permanent' end)::squad_scope;
    update chip_activations set status = 'consumed' where team_id = t.id and round_id = p_round and status = 'active';
    if v_chip = 'FH' then
      delete from team_squad_members where team_id = t.id and scope = 'freehit';
      update free_hit_backups set status = 'restored' where team_id = t.id and round_id = p_round and status = 'held';
    end if;
    update fantasy_teams set allowance = next_allowance(t.allowance, v_counted, v_chip, v_season.free_transfers_per_round, v_season.max_banked_transfers)
     where id = t.id;
  end loop;

  update rounds set status = 'locked', locked_at = now(), card_template_version = v_season.card_template_version, player_price = v_season.player_price
   where id = p_round;
  select id into v_next from rounds where season_id = v_season.id and status = 'upcoming' order by number limit 1;
  if v_next is not null and not exists (select 1 from rounds where season_id = v_season.id and status = 'open') then
    update rounds set status = 'open' where id = v_next;
  end if;
  perform write_audit(v_season.league_id, case when p_manual then 'round.lock.manual' else 'round.lock' end, 'round', p_round::text,
                      jsonb_build_object('snapshots', v_n, 'ineligible', v_bad));
  perform compute_round(p_round);
  return jsonb_build_object('alreadyLocked', false, 'snapshots', v_n, 'ineligible', v_bad);
end $$;

create or replace function lock_due_rounds() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if not is_service() then raise exception 'forbidden' using errcode = '42501'; end if;
  for r in select id from rounds where status = 'open' and now() >= deadline_at order by number loop
    perform lock_round(r.id); n := n + 1;
  end loop;
  return n;
end $$;

create or replace function finalize_round(p_round uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_round rounds;
begin
  select * into v_round from rounds where id = p_round for update;
  if not found then raise exception 'round_not_found'; end if;
  if not is_admin(league_of_round(p_round)) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_round.status = 'finalized' then return; end if;
  if v_round.status <> 'locked' then raise exception 'round_state'; end if;
  perform compute_round(p_round);
  update rounds set status = 'finalized', finalized_at = now() where id = p_round;
  perform write_audit(league_of_round(p_round), 'round.finalize', 'round', p_round::text);
end $$;

-- Bulk-safe participation entry. Never creates duplicates; finalized rounds need confirmation + reason.
create or replace function record_participation(p_occurrence uuid, p_players uuid[], p_confirm_finalized boolean default false, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  o activity_occurrences; a activity_definitions; v_round rounds; v_created int;
begin
  select * into o from activity_occurrences where id = p_occurrence;
  if not found then raise exception 'occurrence_not_found'; end if;
  select * into a from activity_definitions where id = o.activity_id;
  if not is_admin(a.league_id) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_round from rounds where id = o.round_id;
  if v_round.status = 'upcoming' then raise exception 'round_upcoming'; end if;
  if v_round.status = 'finalized' and (not p_confirm_finalized or coalesce(char_length(btrim(p_reason)), 0) < 3) then
    raise exception 'finalized_confirm';
  end if;
  if a.status <> 'active' then raise exception 'activity_inactive'; end if;
  with ins as (
    insert into participation_records (occurrence_id, child_id, points, activity_version, counts_as_participation, created_by)
    select p_occurrence, c.id, coalesce(o.points_override, a.points), a.version, a.counts_as_participation, auth.uid()
      from children c where c.id = any (p_players) and c.league_id = a.league_id and not c.archived
    on conflict (occurrence_id, child_id) do nothing returning 1)
  select count(*) into v_created from ins;
  perform write_audit(a.league_id, 'participation.record', 'occurrence', p_occurrence::text,
                      jsonb_build_object('created', v_created), p_reason);
  perform compute_round(o.round_id);
  return jsonb_build_object('created', v_created, 'skipped', cardinality(p_players) - v_created);
end $$;

-- Only the scheduled job / admins may run lock + scoring; managers only get their own squad functions.
revoke all on function lock_due_rounds() from public, anon, authenticated;
revoke all on function lock_round(uuid, boolean) from public, anon;
revoke all on function compute_round(uuid) from public, anon, authenticated;
revoke all on function write_audit(uuid, text, text, text, jsonb, text) from public, anon, authenticated;
grant execute on function lock_due_rounds() to service_role;
grant execute on function lock_round(uuid, boolean) to authenticated, service_role;
grant execute on function compute_round(uuid) to service_role;
grant execute on function create_team(uuid, uuid, text, text), confirm_squad(uuid, uuid[], uuid[], uuid, uuid, text),
  set_chip(uuid, chip_type), finalize_round(uuid), record_participation(uuid, uuid[], boolean, text) to authenticated;

-- Audited correction of a finalized round: explicit reason required, results replaced (never added).
create or replace function recalculate_round(p_round uuid, p_reason text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not is_admin(league_of_round(p_round)) then raise exception 'forbidden' using errcode = '42501'; end if;
  if coalesce(char_length(btrim(p_reason)), 0) < 3 then raise exception 'reason_required'; end if;
  perform compute_round(p_round);
  perform write_audit(league_of_round(p_round), 'round.recalculate', 'round', p_round::text, '{}', p_reason);
end $$;
grant execute on function recalculate_round(uuid, text) to authenticated;
