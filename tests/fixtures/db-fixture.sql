-- TEST FIXTURE ONLY (used by tests/db.test.ts). Fictional data. Never run against a real database.

create or replace function bootstrap_admin(p_email text) returns void language plpgsql security definer set search_path = public, auth as $$
declare v_user uuid; v_league uuid;
begin
  select id into v_user from auth.users where email = p_email;
  if v_user is null then raise exception 'no auth user with that email'; end if;
  select id into v_league from leagues order by created_at limit 1;
  insert into profiles (id, display_name, username) values (v_user, 'الخادم', split_part(p_email, '@', 1)) on conflict (id) do update set username = excluded.username;
  insert into league_memberships (league_id, user_id, role) values (v_league, v_user, 'admin')
    on conflict (league_id, user_id) do update set role = 'admin', disabled = false;
end $$;
revoke all on function bootstrap_admin(text) from public, anon, authenticated;

do $$
declare
  v_league uuid; v_season uuid; v_child uuid; v_act uuid; v_round uuid; i int; names text[] := array[
    'مينا','مارك','يوسف','كيرلس','بيشوي','أنطونيوس','مريم','مارتينا','ماريان','إيريني',
    'ريماس','فيلوباتير','جورج','بولا','ديفيد','مايكل','نورهان','كرستين','سمعان','دانيال'];
  a record; r record;
begin
  insert into leagues (name) values ('دوري أبطال – خامسة ابتدائي (تجريبي)') returning id into v_league;
  insert into seasons (league_id, name, starts_on, ends_on, budget, player_price, squad_size, starters, subs)
    values (v_league, 'موسم تجريبي', current_date - 30, current_date + 200, 100, 10, 8, 5, 3) returning id into v_season;
  -- ONE shared template: every child's card reads these same values
  insert into season_card_templates (season_id, version, overall, pac, sho, pas, dri, def, phy, frame)
    values (v_season, 1, 90, 90, 90, 90, 90, 90, 90, 'gold');

  for i in 1..20 loop
    insert into children (league_id, display_name, avatar_preset) values (v_league, names[i], (i - 1) % 12) returning id into v_child;
    insert into season_players (season_id, child_id) values (v_season, v_child);
  end loop;

  for a in select * from (values
      ('حضور القداس الإلهي', 5, 'weekly', false), ('حضور فصل الألحان', 3, 'weekly', false),
      ('حضور اجتماع الكتاب المقدس', 3, 'weekly', false), ('التسميع / الحفظ', 4, 'weekly', false),
      ('تحدي كل أسبوعين (حفظ مزمور)', 8, 'fortnightly', true), ('متابعة الاعتراف الشهرية', 5, 'monthly', false)
    ) t(name, pts, rec, visible) loop
    insert into activity_definitions (league_id, name, points, recurrence, child_visible)
      values (v_league, a.name, a.pts, a.rec::recurrence_kind, a.visible) returning id into v_act;
    insert into activity_versions (activity_id, version, name, points, counts_as_participation) values (v_act, 1, a.name, a.pts, true);
  end loop;

  for i in 1..6 loop
    insert into rounds (season_id, number, name, starts_at, ends_at, deadline_at, status)
      values (v_season, i, 'الجولة ' || i, now() + ((i - 1) * 7 - 2) * interval '1 day', now() + (i * 7 - 1) * interval '1 day',
              now() + ((i - 1) * 7 + 3) * interval '1 day', case when i = 1 then 'open' else 'upcoming' end::round_status);
  end loop;
  for r in select * from rounds where season_id = v_season loop
    for a in select id, recurrence, child_visible, name from activity_definitions where league_id = v_league loop
      if a.recurrence = 'weekly' or (a.recurrence = 'fortnightly' and r.number % 2 = 1) or (a.recurrence = 'monthly' and r.number in (1, 5)) then
        insert into activity_occurrences (activity_id, round_id, occurs_on, title, published)
          values (a.id, r.id, (r.starts_at at time zone 'Africa/Cairo')::date, a.name, a.child_visible);
      end if;
    end loop;
  end loop;
end $$;
