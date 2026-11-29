import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

// Runs the REAL migrations, RLS policies, functions and dev seed on an in-process Postgres (PGlite).
// Supabase's auth/storage schemas are stubbed just enough for policies to evaluate.

const read = (f: string) => readFileSync(path.join(__dirname, "..", "supabase", f), "utf8");

const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema auth, storage to anon, authenticated, service_role;
`;

let db: PGlite;
const ADMIN = "00000000-0000-0000-0000-0000000000a1";
const G1 = "00000000-0000-0000-0000-0000000000b1";
const G2 = "00000000-0000-0000-0000-0000000000b2";
const OUTSIDER = "00000000-0000-0000-0000-0000000000c1";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function as<T = any>(user: string | null, role: "authenticated" | "service_role" | "postgres", fn: () => Promise<T>): Promise<T> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${user ?? ""}', false), set_config('request.jwt.claim.role', '${role}', false);`);
  if (role !== "postgres") await db.exec(`set role ${role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
  }
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const q = async (sql: string, params: unknown[] = []) => (await db.query<any>(sql, params)).rows;
const fails = async (sql: string, params: unknown[] = []) => {
  try {
    await db.query(sql, params);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
};

let leagueId: string;
let seasonId: string;
let kids: string[];
let teamA: string;
let teamB: string;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(STUB);
  for (const f of ["0001_schema.sql", "0002_rls.sql", "0003_functions.sql", "0004_storage.sql", "0005_app_support.sql", "0006_classes_prices_roles.sql", "0007_staff_teams.sql", "0008_servant_players.sql", "0009_captain_is_manager.sql", "0010_snapshot_delete.sql", "0011_delete_admin.sql", "0012_grades.sql", "0013_staff_grades.sql", "0014_league_code_prefix.sql"]) await db.exec(read(`migrations/${f}`));
  await db.exec(`grant usage on schema public to anon, authenticated, service_role;
    grant all on all tables in schema public to authenticated, service_role;
    grant execute on all functions in schema public to anon, authenticated, service_role;`);
  // function-level revokes in 0003 must win over the blanket grant above (as in Supabase's default ACL order)
  await db.exec(read("migrations/0003_functions.sql").split("-- Only the scheduled job")[1].replace(/^[^\n]*\n/, ""));
  await db.exec(readFileSync(path.join(__dirname, "fixtures", "db-fixture.sql"), "utf8"));
  await db.exec(`insert into auth.users values ('${ADMIN}','admin@x.org'),('${G1}','g1@x.org'),('${G2}','g2@x.org'),('${OUTSIDER}','out@x.org');
    insert into profiles (id, display_name) values ('${G1}','g1'),('${G2}','g2'),('${OUTSIDER}','out');
    select bootstrap_admin('admin@x.org');`);
  leagueId = (await q("select id from leagues"))[0].id as string;
  seasonId = (await q("select id from seasons"))[0].id as string;
  kids = (await q("select id from children order by display_name, id")).map((r) => r.id as string);
  await db.exec(`insert into league_memberships values ('${leagueId}','${G1}','guardian'),('${leagueId}','${G2}','guardian');`);
  await db.exec(`insert into guardian_child_links values ('${G1}','${kids[0]}'),('${G2}','${kids[1]}');`);
  teamA = (await as(G1, "authenticated", async () => (await q("select create_team($1,$2,'الأبطال','star') as id", [kids[0], seasonId]))[0].id)) as string;
  teamB = (await as(G2, "authenticated", async () => (await q("select create_team($1,$2,'النجوم','lion') as id", [kids[1], seasonId]))[0].id)) as string;
}, 60_000);

const squad = (from: number) => {
  const p = kids.slice(from, from + 8);
  return [p.slice(0, 5), p.slice(5), p[0], p[1]] as const;
};
const confirm = (user: string, team: string, from: number, key: string) => {
  const [st, sb, c, v] = squad(from);
  return as(user, "authenticated", () => q("select confirm_squad($1,$2,$3,$4,$5,$6) as r", [team, st, sb, c, v, key]));
};

describe("schema", () => {
  it("has no per-child stat/rating/price columns; shared stats live once in season_card_templates", async () => {
    const cols = (await q("select column_name from information_schema.columns where table_name = 'children'")).map((r) => r.column_name);
    expect(cols.some((c) => /rating|overall|pac|sho|price|stat/.test(c as string))).toBe(false);
    expect(await q("select count(*)::int as n from season_card_templates")).toEqual([{ n: 1 }]);
  });
  it("rejects a season whose budget cannot afford a full squad", async () => {
    expect(await fails(`insert into seasons (league_id,name,starts_on,ends_on,budget,player_price,squad_size,starters,subs) values ('${leagueId}','x',now(),now(),70,10,8,5,3)`)).toMatch(/check/i);
  });
  it("seed: 20 children, 6 activities, 6 rounds, every occurrence in exactly one round", async () => {
    expect(await q("select (select count(*) from children)::int c, (select count(*) from activity_definitions)::int a, (select count(*) from rounds)::int r")).toEqual([{ c: 20, a: 6, r: 6 }]);
    expect((await q("select count(*)::int n from activity_occurrences where round_id is null"))[0].n).toBe(0);
  });
});

describe("RLS & private data", () => {
  it("children cannot read participation records, adjustments or flags", async () => {
    const occ = (await q("select o.id from activity_occurrences o join activity_definitions a on a.id=o.activity_id where a.name like 'حضور القداس%' limit 1"))[0].id as string;
    await db.query("update rounds set status='locked' where number=1");
    await as(ADMIN, "authenticated", () => q("select record_participation($1,$2)", [occ, kids.slice(0, 3)]));
    expect(await as(ADMIN, "authenticated", () => q("select count(*)::int n from participation_records"))).toEqual([{ n: 3 }]);
    expect(await as(G1, "authenticated", () => q("select * from participation_records"))).toHaveLength(0);
    expect(await as(G1, "authenticated", () => q("select * from player_round_flags"))).toHaveLength(0);
    expect(await as(G1, "authenticated", () => q("select * from score_adjustments"))).toHaveLength(0);
    expect(await as(G1, "authenticated", () => fails("insert into participation_records (occurrence_id, child_id, points, activity_version, counts_as_participation) values ($1,$2,5,1,true)", [occ, kids[5]]))).toMatch(/row-level security/);
    await db.query("update rounds set status='open' where number=1");
    await db.exec("delete from participation_records; delete from player_round_results; delete from player_round_flags; delete from team_round_results");
  });
  it("outsiders (not league members) read nothing", async () => {
    expect(await as(OUTSIDER, "authenticated", () => q("select * from children"))).toHaveLength(0);
    expect(await as(OUTSIDER, "authenticated", () => q("select * from fantasy_teams"))).toHaveLength(0);
  });
  it("members see child-visible activities only and published occurrences only", async () => {
    const names = (await as(G1, "authenticated", () => q("select name from activity_definitions"))).map((r) => r.name);
    expect(names).toEqual(["تحدي كل أسبوعين (حفظ مزمور)"]);
    expect((await as(G1, "authenticated", () => q("select count(*)::int n from activity_occurrences")))[0].n).toBe(3);
    expect(await as(G1, "authenticated", () => q("select * from activity_versions"))).toHaveLength(0);
  });
  it("a manager cannot read or edit another manager's squad", async () => {
    await confirm(G1, teamA, 0, "a1");
    await confirm(G2, teamB, 4, "b1");
    expect((await as(G1, "authenticated", () => q("select count(*)::int n from team_squad_members")))[0].n).toBe(8);
    expect(await as(G1, "authenticated", () => q("select * from team_squad_members where team_id=$1", [teamB]))).toHaveLength(0);
    expect(await as(G1, "authenticated", () => fails("select confirm_squad($1,$2,$3,$4,$5,'x')", [teamB, squad(0)[0], squad(0)[1], squad(0)[2], squad(0)[3]]))).toMatch(/forbidden/);
    expect(await as(G1, "authenticated", () => fails("select set_chip($1,'TC')", [teamB]))).toMatch(/forbidden/);
    expect(await as(G1, "authenticated", () => fails("select create_team($1,$2,'تاني','star')", [kids[1], seasonId]))).toMatch(/forbidden/);
  });
  it("only the service role can run the scheduled lock job", async () => {
    expect(await as(G1, "authenticated", () => fails("select lock_due_rounds()"))).toMatch(/permission denied|forbidden/);
    const rid = (await q("select id from rounds limit 1"))[0].id;
    expect(await as(G1, "authenticated", () => fails("select compute_round($1)", [rid]))).toMatch(/permission denied/);
  });
  it("admin-only audit history", async () => {
    expect((await as(G1, "authenticated", () => q("select * from audit_logs"))).length).toBe(0);
    expect((await as(ADMIN, "authenticated", () => q("select * from audit_logs"))).length).toBeGreaterThan(0);
  });
});

describe("transactional functions", () => {
  it("rejects duplicates, bad captains and over-sized squads", async () => {
    const [st, sb] = squad(0);
    expect(await as(G1, "authenticated", () => fails("select confirm_squad($1,$2,$3,$4,$5,'d1')", [teamA, [st[0], st[0], st[2], st[3], st[4]], sb, st[0], st[1]]))).toMatch(/duplicate_player/);
    expect(await as(G1, "authenticated", () => fails("select confirm_squad($1,$2,$3,$4,$5,'d2')", [teamA, st, sb, st[0], st[0]]))).toMatch(/captain_eq_vice/);
    expect(await as(G1, "authenticated", () => fails("select confirm_squad($1,$2,$3,$4,$5,'d3')", [teamA, st, sb, sb[0], st[1]]))).toMatch(/captain_bench/);
    expect(await as(G1, "authenticated", () => fails("select confirm_squad($1,$2,$3,$4,$5,'d4')", [teamA, st.slice(1), sb, st[1], st[2]]))).toMatch(/starters_count/);
  });
  it("transfers: one-for-one counts once, retries are idempotent", async () => {
    const [st, sb, c, v] = squad(0);
    const swapped = [...sb.slice(0, 2), kids[15]];
    const run = () => as(G1, "authenticated", () => q("select confirm_squad($1,$2,$3,$4,$5,'swap1') as r", [teamA, st, swapped, c, v]));
    const r1 = (await run())[0].r as { transfers: number; deductionNow: number };
    const r2 = (await run())[0].r;
    expect(r2).toEqual(r1);
    expect(r1).toMatchObject({ transfers: 1, deductionNow: 0 });
    expect((await q("select count(*)::int n from transfers where team_id=$1", [teamA]))[0].n).toBe(1);
  });
  it("Free Hit: temporary squad separate; cancel restores and voids", async () => {
    await as(G2, "authenticated", () => q("select set_chip($1,'FH')", [teamB]));
    expect((await q("select count(*)::int n from team_squad_members where team_id=$1 and scope='freehit'", [teamB]))[0].n).toBe(8);
    const [st, sb, c, v] = squad(4);
    await as(G2, "authenticated", () => q("select confirm_squad($1,$2,$3,$4,$5,'fh1')", [teamB, st, [kids[16], kids[17], kids[18]], c, v]));
    expect((await q("select count(*)::int n from team_squad_members where team_id=$1 and scope='permanent' and child_id = any($2)", [teamB, [kids[16], kids[17]]]))[0].n).toBe(0);
    await as(G2, "authenticated", () => q("select set_chip($1,null)", [teamB]));
    expect((await q("select count(*)::int n from team_squad_members where team_id=$1 and scope='freehit'", [teamB]))[0].n).toBe(0);
    expect((await q("select count(*)::int n from transfers where team_id=$1 and status='voided'", [teamB]))[0].n).toBe(3);
  });
  it("deadline is enforced inside the functions even if the job has not run", async () => {
    await db.query("update rounds set deadline_at = now() - interval '1 minute' where number=1");
    const [st, sb, c, v] = squad(0);
    expect(await as(G1, "authenticated", () => fails("select confirm_squad($1,$2,$3,$4,$5,'late')", [teamA, st, [kids[10], kids[11], kids[12]], c, v]))).toMatch(/deadline_passed/);
    expect(await as(G1, "authenticated", () => fails("select set_chip($1,'TC')", [teamA]))).toMatch(/deadline_passed/);
  });
  it("lock is idempotent, snapshots immutable, scoring deterministic with captain fallback", async () => {
    const lock = () => as(null, "service_role", () => q("select lock_round(id) r from rounds where number=1"));
    expect((await lock())[0].r).toMatchObject({ alreadyLocked: false, snapshots: 2 });
    expect((await lock())[0].r).toMatchObject({ alreadyLocked: true });
    expect((await q("select count(*)::int n from round_squad_snapshots"))[0].n).toBe(2);
    expect(await fails("update round_squad_snapshots set deduction = 99")).toMatch(/immutable/);
    expect((await q("select status from rounds where number=2"))[0].status).toBe("open");

    // vice (kids[1]) participated, captain (kids[0]) did not -> multiplier passes to the vice
    const occ = (await q("select o.id from activity_occurrences o join rounds r on r.id=o.round_id join activity_definitions a on a.id=o.activity_id where r.number=1 and a.name like 'حضور القداس%'"))[0].id as string;
    const rec = () => as(ADMIN, "authenticated", () => q("select record_participation($1,$2) r", [occ, [kids[1], kids[2]]]));
    expect((await rec())[0].r).toMatchObject({ created: 2 });
    expect((await rec())[0].r).toMatchObject({ created: 0, skipped: 2 }); // duplicates prevented
    const r = (await q("select * from team_round_results where team_id=$1", [teamA]))[0];
    expect(r).toMatchObject({ starter_points: 10, captain_bonus: 5, total: 15, recipient_role: "vice" });
    await db.query("select compute_round(id) from rounds where number=1");
    expect((await q("select count(*)::int n from team_round_results where team_id=$1", [teamA]))[0].n).toBe(1);
    // children can read the aggregate but never the participation flags
    expect((await as(G1, "authenticated", () => q("select total from team_round_results"))).length).toBe(2);
    expect(await as(G1, "authenticated", () => q("select * from player_round_flags"))).toHaveLength(0);
    // published squads become readable after the lock
    expect((await as(G1, "authenticated", () => q("select count(*)::int n from round_squad_snapshots")))[0].n).toBe(2);
  });
  it("finalize requires a locked round and an admin; corrections need a reason", async () => {
    expect(await as(G1, "authenticated", () => fails("select finalize_round(id) from rounds where number=1"))).toMatch(/forbidden/);
    await as(ADMIN, "authenticated", () => q("select finalize_round(id) from rounds where number=1"));
    expect(await as(ADMIN, "authenticated", () => fails("select recalculate_round(id, '') from rounds where number=1"))).toMatch(/reason_required/);
    const occ = (await q("select id from activity_occurrences limit 1"))[0].id as string;
    expect(await as(ADMIN, "authenticated", () => fails("select record_participation($1,$2)", [occ, [kids[9]]]))).toMatch(/finalized_confirm|round_upcoming/);
  });
});
