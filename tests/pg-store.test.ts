import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { confirmSquad, includeLateSquads, lockRound, setChip, recordParticipation, type SquadState, type State } from "@/lib/domain";
import { canon, createPgStore, loadRows, loadState, persist, type Db } from "@/lib/store/pg-store";
import { toRows } from "@/lib/store/pg-mapping";
import { emptyState } from "@/lib/domain/bootstrap";
import { buildDemoState, withAccountIds } from "@/lib/testing/demo-data";

// The real Postgres schema + the real store code, on an in-process Postgres.
const sql = (f: string) => readFileSync(path.join(__dirname, "..", "supabase", f), "utf8");
const STUB = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema auth, storage to anon, authenticated, service_role;`;

let pg: PGlite;
let db: Db;
let store: ReturnType<typeof createPgStore>;
let seeded: State;

beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(STUB);
  for (const f of ["0001_schema.sql", "0002_rls.sql", "0003_functions.sql", "0004_storage.sql", "0005_app_support.sql", "0006_classes_prices_roles.sql", "0007_staff_teams.sql", "0008_servant_players.sql", "0009_captain_is_manager.sql", "0010_snapshot_delete.sql", "0011_delete_admin.sql", "0012_grades.sql", "0013_staff_grades.sql", "0014_league_code_prefix.sql"]) await pg.exec(sql(`migrations/${f}`));
  db = {
    query: (s, p) => pg.query(s, p as never) as never,
    tx: (fn) => pg.transaction((tx) => fn({ query: (s, p) => tx.query(s, p as never) as never })),
  };
  store = createPgStore(db);
  seeded = withAccountIds(buildDemoState(new Date(), "pw-for-tests"));
  // a servant group and a class-scoped admin must survive the schema round-trip too
  const grp = { id: crypto.randomUUID(), name: "خدام أ", classIds: [seeded.classes[0].id, seeded.classes[1].id], gradeIds: [seeded.grades[1].id] };
  seeded.staffTeams.push(grp);
  seeded.children.push({ id: crypto.randomUUID(), code: "S-001", classId: null, isServant: true, displayName: "خادم", avatarPreset: 1, available: true, archived: false, photo: { approvedPath: null, pendingPath: null, rev: 0 }, createdAt: new Date().toISOString() });
  seeded.accounts.push({ id: crypto.randomUUID(), username: "servant1", passwordHash: "", role: "admin", childIds: [], staffTeamId: grp.id, classIds: [seeded.classes[2].id], gradeIds: [seeded.grades[0].id], disabled: false, createdAt: new Date().toISOString() });
  await db.tx((q) => persist(q, toRows(emptyState(new Date())) && {}, toRows(seeded)));
}, 120_000);

describe("Postgres store", () => {
  it("round-trips the full demo state through the real schema", async () => {
    const loaded = await db.tx((q) => loadState(q));
    expect(loaded.children).toHaveLength(21);
    expect(loaded.teams).toHaveLength(8);
    const a = toRows(seeded);
    const b = toRows(loaded);
    for (const t of Object.keys(a)) {
      expect(b[t].map(canon).sort(), t).toEqual(a[t].map(canon).sort());
    }
    // the engine-visible facts survive
    expect(loaded.snapshots.some((s) => s.chip === "FH")).toBe(true);
    expect(loaded.teamResults.length).toBe(seeded.teamResults.length);
  });

  it("stores no per-child stats: shared template is one row per version", async () => {
    expect((await pg.query("select count(*)::int n from season_card_templates")).rows[0]).toEqual({ n: 1 });
  });

  it("mutations are transactional: an engine error rolls everything back", async () => {
    const before = (await pg.query("select count(*)::int n from audit_logs")).rows[0] as { n: number };
    await expect(
      store.mutate(null, (s, ctx) => {
        s.audit.push({ id: crypto.randomUUID(), at: ctx.now.toISOString(), actorAccountId: null, action: "x", entity: "x", entityId: null, reason: null, details: {} });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect((await pg.query("select count(*)::int n from audit_logs")).rows[0]).toEqual(before);
  });

  it("confirms a squad, persists transfers, and is idempotent per key", async () => {
    const s0 = await store.load();
    const team = s0.teams.find((t) => !t.tempSquad)!;
    const sq = JSON.parse(JSON.stringify(team.squad)) as SquadState;
    const free = s0.children.map((c) => c.id).filter((id) => ![...sq.starters, ...sq.subs].includes(id));
    sq.subs[0] = free[0];
    const run = () => store.mutate(null, (s, ctx) => confirmSquad(s, ctx, { teamId: team.id, squad: sq, idemKey: "pg-key-1" }));
    const r1 = await run();
    const r2 = await run();
    expect(r2).toEqual(r1);
    const s1 = await store.load();
    expect(s1.teams.find((t) => t.id === team.id)!.squad!.subs[0]).toBe(free[0]);
    const n = s1.transfers.filter((t) => t.idemKey === "pg-key-1");
    expect(n).toHaveLength(1);
  });

  it("chips persist, Free Hit keeps a separate temporary squad and a backup row", async () => {
    const s0 = await store.load();
    const fh = s0.teams.find((t) => t.tempSquad)!; // FH active with temporary changes
    expect(fh.tempSquad).not.toBeNull();
    const rows = (await pg.query("select scope, count(*)::int n from team_squad_members where team_id=$1 group by scope order by scope", [fh.id])).rows;
    expect(rows).toEqual([{ scope: "permanent", n: 8 }, { scope: "freehit", n: 8 }]);
    await store.mutate(null, (s, ctx) => setChip(s, ctx, { teamId: fh.id, chip: null }));
    const after = await store.load();
    expect(after.teams.find((t) => t.id === fh.id)!.tempSquad).toBeNull();
    expect((await pg.query("select count(*)::int n from team_squad_members where team_id=$1 and scope='freehit'", [fh.id])).rows[0]).toEqual({ n: 0 });
  });

  it("locking is persisted once; snapshots are immutable; participation recomputes results", async () => {
    const open = (await store.load()).rounds.find((r) => r.status === "open")!;
    await store.mutate(null, (s, ctx) => lockRound(s, ctx, open.id, { manual: true }));
    await store.mutate(null, (s, ctx) => lockRound(s, ctx, open.id, { manual: true })); // idempotent
    const s = await store.load();
    expect(s.rounds.find((r) => r.id === open.id)!.status).toBe("locked");
    const next = s.rounds.find((r) => r.number === open.number + 1)!;
    expect(next.status).toBe("open"); // a manual lock opens the next round straight away
    expect(s.snapshots.filter((x) => x.roundId === open.id)).toHaveLength(8);
    await expect(pg.query("update round_squad_snapshots set deduction = 99")).rejects.toThrow(/immutable/);
    const occ = s.occurrences.find((o) => o.roundId === open.id && s.activities.find((a) => a.id === o.activityId)!.name.includes("القداس"))!;
    await store.mutate(null, (st, ctx) => recordParticipation(st, ctx, { occurrenceId: occ.id, playerIds: st.children.slice(0, 10).map((c) => c.id) }));
    const s2 = await store.load();
    expect(s2.participation.filter((p) => p.occurrenceId === occ.id)).toHaveLength(10);
    expect(s2.teamResults.filter((r) => r.roundId === open.id).some((r) => r.total > 0)).toBe(true);
  });

  it("lazy scheduler: reading after the start opens the round, reading after the deadline locks it once", async () => {
    const s = await store.load();
    const next = [...s.rounds].sort((x, y) => x.number - y.number).find((r) => r.status === "upcoming" || r.status === "open")!;
    const started = new Date(new Date(next.startsAt).getTime() + 60_000);
    const opened = await store.read(started);
    expect(opened.rounds.find((r) => r.id === next.id)!.status).toBe("open");
    const later = new Date(new Date(next.deadlineAt).getTime() + 60_000);
    const seen = await store.read(later);
    expect(seen.rounds.find((r) => r.id === next.id)!.status).toBe("locked");
    expect((await store.load()).rounds.find((r) => r.id === next.id)!.status).toBe("locked");
  });

  it("loadRows covers every mapped table", async () => {
    const rows = await db.tx((q) => loadRows(q));
    expect(Object.keys(rows).length).toBeGreaterThan(25);
  });
});

describe("late squads", () => {
  it("counts a team that completed its squad after the lock, through the immutable snapshot tables", async () => {
    const now = new Date();
    let teamId = "";
    let squad: SquadState | null = null;
    const roundId = await store.mutate(null, (s, ctx) => {
      let round = s.rounds.find((r) => r.status === "open");
      if (!round) {
        const last = [...s.rounds].sort((a, b) => b.number - a.number)[0];
        const ahead = (d: number) => new Date(ctx.now.getTime() + d * 86400_000).toISOString();
        round = { ...last, id: crypto.randomUUID(), number: last.number + 1, name: "late", status: "open", startsAt: ahead(-1), deadlineAt: ahead(1), endsAt: ahead(3), lockedAt: null, finalizedAt: null };
        s.rounds.push(round);
      }
      const team = s.teams.find((t) => !t.archived && t.squad)!;
      teamId = team.id;
      squad = team.squad;
      team.squad = null;
      lockRound(s, ctx, round.id, { manual: true });
      // somebody in that squad attended
      const playerId = squad!.starters[0];
      s.adjustments.push({ id: crypto.randomUUID(), roundId: round.id, playerId, points: 7, reason: "late test", createdBy: null, createdAt: ctx.now.toISOString(), voided: false } as never);
      return round.id;
    }, now);
    const before = await store.mutate(null, (s) => s.teamResults.find((r) => r.roundId === roundId && r.teamId === teamId)!, now);
    expect(before).toMatchObject({ eligible: false, total: 0 });

    const count = await store.mutate(null, (s, ctx) => {
      s.teams.find((t) => t.id === teamId)!.squad = squad;
      return includeLateSquads(s, ctx, roundId);
    }, now);
    expect(count).toBe(1);

    const loaded = await db.tx((q) => loadState(q));
    const row = loaded.teamResults.find((r) => r.roundId === roundId && r.teamId === teamId)!;
    expect(row.eligible).toBe(true);
    expect(row.total).toBeGreaterThanOrEqual(7);
    expect(loaded.snapshots.filter((x) => x.roundId === roundId && x.teamId === teamId)).toHaveLength(1);
    expect(await store.mutate(null, (s, ctx) => includeLateSquads(s, ctx, roundId), now)).toBe(0);
  });
});
