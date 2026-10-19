import { beforeAll, describe, expect, it } from "vitest";
import {
  addAdjustment,
  deleteAdmin,
  deleteChildren,
  addDefaultActivities,
  adminScope,
  advanceRounds,
  analyseSquadChange,
  canAdminChild,
  confirmSquad,
  correctRecordPoints,
  createChild,
  createRoundSeries,
  createStaffTeam,
  createTeam,
  deleteTeam,
  emptyState,
  isFullAdmin,
  playerPrices,
  recordParticipation,
  resetCompetition,
  seasonTotals,
  setAdminAssignment,
  setChip,
  sortedRounds,
  updateSeason,
  type Account,
  type Child,
  type FantasyTeam,
  type Round,
  type SquadState,
  type State,
} from "@/lib/domain";
import { generatePassword } from "@/lib/auth/password";
import type { SheetsApi } from "@/lib/sheets/google";
import { buildSheetTabs, importFromTables, type PipelineDeps } from "@/lib/sheets/pipeline";
import { syncWithSheet } from "@/lib/sheets/sync";
import { TAB, buildAttendanceTable, type Table } from "@/lib/sheets/tables";
import { readWorkbook, writeWorkbook } from "@/lib/sheets/xlsx";
import { createPgStore, persist } from "@/lib/store/pg-store";
import { toRows } from "@/lib/store/pg-mapping";
import { publishedRounds, standingsRows } from "@/lib/views";
import { makeTestDb } from "./support/pg";

// ---------------------------------------------------------------------------------------------------------------
// An 8-week season on a real (in-process) Postgres, driven only through the store with a moving clock:
// import of the children, weekly rounds that run themselves, attendance from the app and from a sheet, teams,
// transfers, every chip, servants' team, roles and class scope, prices, corrections, deleting a team, standings per
// round and per group, the sheet round trip, and finally the reset for a new competition.
// ---------------------------------------------------------------------------------------------------------------

const H = 3600_000;
const WEEKS = 8;
const PER_CLASS = 10;

let store: ReturnType<typeof createPgStore>;
let deps: PipelineDeps;
let clock = new Date("2026-09-30T10:00:00Z");
const provisioned: { username: string; password: string }[] = [];

class FakeSheet implements SheetsApi {
  tabs = new Map<string, Table>();
  async readTab(tab: string) {
    return structuredClone(this.tabs.get(tab) ?? []);
  }
  async writeTab(tab: string, rows: Table) {
    this.tabs.set(tab, structuredClone(rows));
  }
}

const at = (iso: string | Date, plusHours = 0) => new Date(new Date(iso).getTime() + plusHours * H);
const mutate = <T,>(fn: (s: State, ctx: { now: Date; actorAccountId: string | null }) => T, actor: string | null = null) => store.mutate(actor, fn, clock);
const cx = () => ({ now: clock, actorAccountId: null });
const go = (d: Date) => {
  clock = d;
};
const load = () => store.load();
const advance = () => store.mutate(null, (s, ctx) => advanceRounds(s, ctx), clock); // what the cron route does
const roundN = (s: State, n: number): Round => sortedRounds(s)[n - 1];

function classKids(s: State, letter: string): Child[] {
  const cls = s.classes.find((c) => c.letter === letter)!;
  return s.children.filter((c) => c.classId === cls.id && !c.isServant).sort((a, b) => a.code.localeCompare(b.code));
}
/** owner + 7 classmates, owner captain; `skip` rotates which classmates are used */
function squadFor(owner: Child, pool: Child[], skip = 0): SquadState {
  const others = pool.filter((c) => c.id !== owner.id);
  const rot = [...others.slice(skip), ...others.slice(0, skip)].slice(0, 7);
  const ids = [owner.id, ...rot.map((c) => c.id)];
  return { starters: ids.slice(0, 5), subs: ids.slice(5), captainId: owner.id, viceId: ids[1] };
}
const swapSub = (sq: SquadState, outIdx: number, inId: string): SquadState => ({ ...sq, subs: sq.subs.map((x, i) => (i === outIdx ? inId : x)) });
const teamOf = (s: State, child: Child) => s.teams.find((t) => t.managerChildId === child.id && !t.archived)!;
const occ = (s: State, round: Round, nameRe: RegExp) => s.occurrences.find((o) => o.roundId === round.id && nameRe.test(s.activities.find((a) => a.id === o.activityId)!.name))!;
const result = (s: State, round: Round, team: FantasyTeam) => s.teamResults.find((r) => r.roundId === round.id && r.teamId === team.id)!;

let accounts: { superadmin: Account; scoped: Account };
/** the six children whose teams play (two per class), in a fixed order */
let owners: string[] = [];
const T = (s: State, i: number) => s.teams.find((t) => t.managerChildId === owners[i])!;

beforeAll(async () => {
  const { db } = await makeTestDb();
  store = createPgStore(db);
  const state: State = emptyState(clock, { leagueName: "موسم تجريبي 8 أسابيع" });
  addDefaultActivities(state, { now: clock, actorAccountId: null });
  state.season.priceStep = 25; // +1 credit per 25 finalized points
  await db.tx((q) => persist(q, {}, toRows(state)));
  deps = {
    read: () => store.load(),
    mutate: (a, fn) => store.mutate(a, fn, clock),
    provision: async (username, password) => {
      provisioned.push({ username, password });
      return { id: crypto.randomUUID(), passwordHash: "" };
    },
    discard: async () => undefined,
    makePassword: () => generatePassword(),
  };
}, 120_000);

describe("8-week season", () => {
  it("week 0 - setup: the children arrive from an Excel table, split into the three classes, with random logins", async () => {
    const table: Table = [["الاسم", "الفصل"]];
    for (const [letter] of [["A"], ["B"], ["C"]]) for (let i = 1; i <= PER_CLASS; i++) table.push([`طفل ${letter}${i}`, letter]);
    const rep = await importFromTables(deps, null, { children: table });
    expect(rep.children).toMatchObject({ created: 30, accountsCreated: 30, errors: [] });
    expect(new Set(rep.credentials.map((c) => c.password)).size).toBe(30);
    expect(provisioned).toHaveLength(30);
    const s = await load();
    for (const l of ["A", "B", "C"]) expect(classKids(s, l)).toHaveLength(PER_CLASS);
    expect(s.accounts.filter((a) => a.role === "guardian")).toHaveLength(30);
  });

  it("week 0 - roles: super admin, a servant group, an admin limited to class A, and a full admin", async () => {
    const sup: Account = { id: crypto.randomUUID(), username: "boss", passwordHash: "", role: "superadmin", childIds: [], staffTeamId: null, classIds: [], disabled: false, createdAt: clock.toISOString() };
    const scoped: Account = { id: crypto.randomUUID(), username: "servantA", passwordHash: "", role: "admin", childIds: [], staffTeamId: null, classIds: [], disabled: false, createdAt: clock.toISOString() };
    const full: Account = { id: crypto.randomUUID(), username: "headservant", passwordHash: "", role: "admin", childIds: [], staffTeamId: null, classIds: [], disabled: false, createdAt: clock.toISOString() };
    await mutate((s, ctx) => {
      s.accounts.push(sup, scoped, full);
      const a = s.classes.find((c) => c.letter === "A")!;
      const g = createStaffTeam(s, ctx, { name: "خدام الفصل أ", classIds: [a.id] });
      setAdminAssignment(s, ctx, { accountId: scoped.id, staffTeamId: g.id, classIds: [] });
    });
    accounts = { superadmin: sup, scoped };
    const s = await load();
    const [a, b] = [classKids(s, "A")[0], classKids(s, "B")[0]];
    expect(isFullAdmin(s, sup)).toBe(true);
    expect(isFullAdmin(s, full)).toBe(true);
    expect(isFullAdmin(s, scoped)).toBe(false);
    expect([...adminScope(s, scoped)!]).toEqual([s.classes.find((c) => c.letter === "A")!.id]);
    expect(canAdminChild(s, scoped, a.id)).toBe(true);
    expect(canAdminChild(s, scoped, b.id)).toBe(false);
  });

  it("week 0 - eight weekly rounds are created in one go, with their activity occurrences", async () => {
    await mutate((s, ctx) => createRoundSeries(s, ctx, { startLocal: "2026-10-01T00:00", deadlineLocal: "2026-10-05T12:00", count: WEEKS, everyDays: 7, withOccurrences: true }));
    const s = await load();
    expect(s.rounds).toHaveLength(WEEKS);
    expect(s.rounds.every((r) => r.status === "upcoming")).toBe(true);
    expect(s.rounds.map((r) => r.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // weekly activities every round, the fortnightly challenge every other round, the monthly follow-up once a month
    const per = (re: RegExp) => s.occurrences.filter((o) => re.test(s.activities.find((a) => a.id === o.activityId)!.name)).length;
    expect(per(/القداس/)).toBe(8);
    expect(per(/تحدي/)).toBe(4);
    expect(per(/الاعتراف/)).toBe(2);
  });

  it("week 0 - servants are created as player cards (no class) and cannot be bought by children", async () => {
    await mutate((s, ctx) => {
      for (let i = 1; i <= 10; i++) createChild(s, ctx, { displayName: `خادم ${i}`, isServant: true });
    });
    const s = await load();
    const servants = s.children.filter((c) => c.isServant);
    expect(servants).toHaveLength(10);
    expect(servants.every((c) => c.classId === null && c.code.startsWith("S-"))).toBe(true);
  });

  for (let w = 1; w <= WEEKS; w++) {
    it(`week ${w}`, async () => {
      let s = await load();
      const r = roundN(s, w);
      const prev = w > 1 ? roundN(s, w - 1) : null;

      // ---- the round opens by itself when it starts (lazy: whoever looks first)
      go(at(r.startsAt, 1));
      s = await store.read(clock);
      expect(s.rounds.find((x) => x.id === r.id)!.status).toBe("open");
      if (prev) expect(["locked", "finalized"]).toContain(s.rounds.find((x) => x.id === prev.id)!.status);

      // ---- week 1: teams are created and the first squads are free
      if (w === 1) {
        const ownerKids = ["A", "B", "C"].flatMap((l) => classKids(s, l).slice(0, 2));
        owners = ownerKids.map((c) => c.id);
        await mutate((st, ctx) => {
          ownerKids.forEach((o, i) => {
            const t = createTeam(st, ctx, { managerChildId: o.id, name: `فريق ${o.displayName}`, badge: "star" });
            confirmSquad(st, ctx, { teamId: t.id, squad: squadFor(o, classKids(st, st.classes.find((c) => c.id === o.classId)!.letter), i % 2), idemKey: "first" });
          });
        });
        s = await load();
        expect(s.teams).toHaveLength(6);
        expect(s.teams.every((t) => !!t.squad)).toBe(true);
        expect(s.transfers).toHaveLength(0); // the first squad is free and not a "transfer"
        // the owner must be the captain
        const o = ownerKids[0];
        const bad = squadFor(o, classKids(s, "A"));
        expect(analyseSquadChange(s, cx(), teamOf(s, o).id, { ...bad, captainId: bad.starters[1], viceId: bad.starters[0] }).issues.map((i) => i.code)).toContain("captain_not_manager");
        // children only pick children of their own class
        const otherClass = classKids(s, "B").slice(0, 3).map((c) => c.id);
        expect(analyseSquadChange(s, cx(), teamOf(s, o).id, { ...bad, subs: otherClass }).issues.map((i) => i.code)).toContain("other_class");

        // ONE team for all servants, made of servants only
        const servants = s.children.filter((c) => c.isServant).sort((a, b) => a.code.localeCompare(b.code));
        const leader = servants[0];
        await mutate((st, ctx) => {
          const t = createTeam(st, ctx, { managerChildId: leader.id, name: "فريق الخدام", badge: "shield" });
          const ids = servants.slice(0, 8).map((c) => c.id);
          confirmSquad(st, ctx, { teamId: t.id, squad: { starters: ids.slice(0, 5), subs: ids.slice(5), captainId: ids[2], viceId: ids[3] }, idemKey: "servants" });
        });
        s = await load();
        await expect(mutate((st, ctx) => createTeam(st, ctx, { managerChildId: servants[1].id, name: "فريق خدام تاني", badge: "star" }))).rejects.toThrow();
        const kidsPick = squadFor(ownerKids[0], classKids(s, "A"));
        expect(analyseSquadChange(s, cx(), teamOf(s, ownerKids[0]).id, { ...kidsPick, subs: [servants[0].id, servants[1].id, servants[2].id] }).issues.map((i) => i.code)).toContain("other_group");
      }

      // ---- transfers and chips
      if (w === 2) {
        // team 1: one free transfer; team 2: two transfers -> one over the allowance
        await mutate((st, ctx) => {
          const [t1, t2] = [T(st, 0), T(st, 1)];
          // allowance after week 1 is 2 (the unused free transfer is banked): 1 transfer is free, 3 are one over
          for (const [t, count] of [[t1, 1], [t2, 3]] as const) {
            const o = st.children.find((c) => c.id === t.managerChildId)!;
            const pool = classKids(st, st.classes.find((c) => c.id === o.classId)!.letter);
            const original = t.squad!;
            const free = pool.filter((c) => ![...original.starters, ...original.subs].includes(c.id)); // 2 kids are outside the squad
            let sq = original;
            for (let k = 0; k < count; k++) {
              // third transfer brings back the first player who left (a class only has 2 spare kids)
              const incoming = k < 2 ? free[k].id : original.subs[0];
              sq = swapSub(sq, k, incoming);
              confirmSquad(st, ctx, { teamId: t.id, squad: sq, idemKey: `w2-${t.id}-${k}` });
            }
          }
        });
      }
      if (w === 3) {
        await mutate((st, ctx) => void setChip(st, ctx, { teamId: T(st, 0).id, chip: "TC" }));
      }
      if (w === 4) {
        await mutate((st, ctx) => {
          void setChip(st, ctx, { teamId: T(st, 1).id, chip: "BB" });
          // Free Hit: a temporary squad for one round
          const t = T(st, 2);
          void setChip(st, ctx, { teamId: t.id, chip: "FH" });
          const o = st.children.find((c) => c.id === t.managerChildId)!;
          const pool = classKids(st, st.classes.find((c) => c.id === o.classId)!.letter);
          const free = pool.filter((c) => ![...t.tempSquad!.starters, ...t.tempSquad!.subs].includes(c.id));
          confirmSquad(st, ctx, { teamId: t.id, squad: swapSub(t.tempSquad!, 0, free[0].id), idemKey: "w4-fh" });
        });
        s = await load();
        const t = T(s, 2);
        expect(t.tempSquad).not.toBeNull();
        expect(t.tempSquad!.subs).not.toEqual(t.squad!.subs);
      }
      if (w === 5) {
        // Wild Card: any number of permanent transfers without a deduction
        await mutate((st, ctx) => {
          const t = T(st, 3);
          void setChip(st, ctx, { teamId: t.id, chip: "WC" });
          const o = st.children.find((c) => c.id === t.managerChildId)!;
          const pool = classKids(st, st.classes.find((c) => c.id === o.classId)!.letter);
          const free = pool.filter((c) => ![...t.squad!.starters, ...t.squad!.subs].includes(c.id));
          let sq = t.squad!;
          free.slice(0, 2).forEach((c, i) => (sq = swapSub(sq, i, c.id))); // a class has 10 kids: 2 are outside the squad
          confirmSquad(st, ctx, { teamId: t.id, squad: sq, idemKey: "w5-wc" });
        });
      }
      if (w === 6) {
        // an admin deletes a team; its child makes a new one
        const victim = T(s, 5);
        const owner = s.children.find((c) => c.id === victim.managerChildId)!;
        await mutate((st, ctx) => deleteTeam(st, ctx, victim.id));
        s = await load();
        expect(s.teams.find((t) => t.id === victim.id)).toBeUndefined();
        expect(s.teamResults.filter((x) => x.teamId === victim.id)).toHaveLength(0);
        await mutate((st, ctx) => {
          const t = createTeam(st, ctx, { managerChildId: owner.id, name: "فريق جديد", badge: "flame" });
          confirmSquad(st, ctx, { teamId: t.id, squad: squadFor(owner, classKids(st, "C"), 3), idemKey: "again" });
        });
        expect(teamOf(await load(), owner).name).toBe("فريق جديد");
      }

      // ---- attendance: the app records the liturgy, a sheet (Excel) records hymns and recitation
      go(at(r.startsAt, 72));
      s = await load();
      const liturgy = occ(s, r, /القداس/);
      const managers = new Set(s.teams.map((t) => t.managerChildId));
      const kidsList = s.children.filter((c) => !c.isServant);
      const servantsList = s.children.filter((c) => c.isServant).sort((a, b) => a.code.localeCompare(b.code));
      const presentKids = kidsList.filter((c, i) => managers.has(c.id) || (i + w) % 3 !== 0).map((c) => c.id);
      await mutate((st, ctx) => {
        recordParticipation(st, ctx, { occurrenceId: liturgy.id, playerIds: presentKids });
        // servants: the servants' team members attend the liturgy too
        recordParticipation(st, ctx, { occurrenceId: liturgy.id, playerIds: servantsList.slice(0, 6).map((c) => c.id) });
      });
      let table = buildAttendanceTable(await load());
      const col = (re: RegExp) => table[0].findIndex((h) => re.test(String(h)) && String(h).startsWith(r.name));
      const hymnsCol = col(/الألحان/);
      const recCol = col(/التسميع/);
      table.slice(1).forEach((row, i) => {
        row[hymnsCol] = i % 2 === 0 ? "✓" : "غ";
        if (i % 5 === 0) row[recCol] = 6; // custom points
      });
      const rep = await importFromTables(deps, null, { attendance: table });
      expect(rep.attendance!.problems).toEqual([]);
      expect(rep.attendance!.created).toBeGreaterThan(0);
      const again = await importFromTables(deps, null, { attendance: table });
      expect(again.attendance).toMatchObject({ created: 0, restored: 0, voided: 0 }); // the live sheet never double counts

      // ---- the deadline passes: the round locks by itself, every squad is frozen
      go(at(r.deadlineAt, 1));
      s = await store.read(clock);
      expect(s.rounds.find((x) => x.id === r.id)!.status).toBe("locked");
      const live = s.teams.filter((t) => !t.archived);
      expect(s.snapshots.filter((x) => x.roundId === r.id)).toHaveLength(live.length);
      if (w === 2) {
        expect(result(s, r, T(s, 0)).deduction).toBe(0); // one free transfer
        expect(result(s, r, T(s, 1)).deduction).toBe(4); // three transfers, two free: one extra costs 4
      }
      if (w === 3) expect(result(s, r, T(s, 0)).chip).toBe("TC");
      if (w === 4) {
        expect(T(s, 2).tempSquad).toBeNull(); // free hit squad released
        expect(result(s, r, T(s, 1)).chip).toBe("BB");
      }
      if (w === 5) expect(result(s, r, T(s, 3)).deduction).toBe(0);
      // late attendance is still accepted while the round is locked and counted
      if (w % 2 === 1) {
        const late = kidsList.find((c) => !presentKids.includes(c.id))!;
        await mutate((st, ctx) => void recordParticipation(st, ctx, { occurrenceId: liturgy.id, playerIds: [late.id] }));
      }

      // ---- the round ends and a day later finalizes by itself (cron, no human)
      go(at(r.endsAt, 25));
      await advance(); // the same job the cron route runs
      s = await load();
      expect(s.rounds.find((x) => x.id === r.id)!.status).toBe("finalized");
      expect(s.teamResults.filter((x) => x.roundId === r.id)).toHaveLength(live.length);
      // every finalized round has points
      expect(s.teamResults.filter((x) => x.roundId === r.id).some((x) => x.total > 0)).toBe(true);
    });
  }

  it("all rounds are finalized and the standings add up", async () => {
    const s = await load();
    expect(s.rounds.every((r) => r.status === "finalized")).toBe(true);
    const totals = seasonTotals(s);
    for (const t of s.teams) {
      const sum = s.teamResults.filter((r) => r.teamId === t.id && r.eligible).reduce((a, r) => a + r.total, 0);
      expect(totals.get(t.id)!.total).toBe(sum);
    }
    // the children's table and the servants' table are separate and ordered by points
    const kids = standingsRows(s, null).rows;
    const serv = standingsRows(s, null, null, null, true).rows;
    expect(serv).toHaveLength(1);
    expect(kids).toHaveLength(6);
    expect(kids.map((r) => r.row.total)).toEqual([...kids.map((r) => r.row.total)].sort((a, b) => b - a));
    expect(kids[0].rank).toBe(1);
    expect(serv[0].row.total).toBeGreaterThan(0);
    // each round on its own: same teams, ordered by that round's points
    for (const r of publishedRounds(s)) {
      const rows = standingsRows(s, null, null, r.id).rows;
      expect(rows.map((x) => x.row.total)).toEqual([...rows.map((x) => x.row.total)].sort((a, b) => b - a));
      for (const x of rows) expect(x.row.total).toBe(s.teamResults.find((y) => y.roundId === r.id && y.teamId === x.row.id)?.total ?? 0);
    }
    // the deleted team never reappears; the re-created one only has the rounds since week 6
    const fresh = s.teams.find((t) => t.name === "فريق جديد")!;
    expect(s.snapshots.filter((x) => x.teamId === fresh.id).length).toBeLessThan(WEEKS);
  });

  it("prices rose for the players who earned points, never above the cap, and servants have prices too", async () => {
    const s = await load();
    const prices = playerPrices(s);
    const base = s.season.playerPrice;
    const max = Math.max(...prices.values());
    expect(max).toBeGreaterThan(base);
    expect(max).toBeLessThanOrEqual(base + s.season.maxPriceBonus);
    const never = s.children.filter((c) => !s.playerResults.some((r) => r.playerId === c.id && r.points > 0));
    for (const c of never) expect(prices.get(c.id)).toBe(base);
  });

  it("a correction of a finalized round is audited and moves the standings", async () => {
    let s = await load();
    const r2 = roundN(s, 2);
    const rec = s.participation.find((p) => !p.voided && p.playerId === owners[0] && s.occurrences.find((o) => o.id === p.occurrenceId)?.roundId === r2.id)!; // the captain of team 1
    const before = new Map(seasonTotals(s));
    go(at(r2.endsAt, 24 * 20));
    await mutate((st, ctx) => correctRecordPoints(st, ctx, { recordId: rec.id, points: 20, reason: "تصحيح بعد المراجعة", confirmFinalized: true }), accounts.superadmin.id);
    s = await load();
    const after = seasonTotals(s);
    expect([...after].some(([id, v]) => v.total !== before.get(id)!.total)).toBe(true);
    expect(s.audit.some((a) => a.action.includes("participation") || a.action.includes("recalc") || a.action.includes("correct"))).toBe(true);
  });

  it("the live sheet: the app pushes the data, a servant edits a cell, the next sync applies it", async () => {
    const sheet = new FakeSheet();
    let s = await load();
    const r8 = roundN(s, 8);
    const r8occ = s.occurrences.filter((o) => o.roundId === r8.id);
    expect(r8occ.length).toBeGreaterThan(0);
    // the round is already finalized, so the sheet must not change it
    const first = await syncWithSheet(deps, sheet, null, clock);
    const att = await sheet.readTab(TAB.attendance);
    expect(att[0].length).toBeGreaterThan(3 + WEEKS);
    const idx = att[0].findIndex((h) => String(h).startsWith(r8.name));
    const row = att.slice(1).find((r) => r[idx] === "")!; // a kid who was not marked present that week
    row[idx] = "✓";
    const recordsBefore = (await load()).participation.length;
    await sheet.writeTab(TAB.attendance, att);
    const second = await syncWithSheet(deps, sheet, null, clock);
    expect(second.import.attendance!.skippedFinalized).toBeGreaterThan(0);
    expect(first).toBeTruthy();
    s = await load();
    expect(s.participation).toHaveLength(recordsBefore); // nothing was added to the finalized round
    // exports are generated from the live data
    const tabs = buildSheetTabs(s);
    const wb = await readWorkbook(await writeWorkbook(tabs));
    expect(Object.keys(wb).length).toBeGreaterThanOrEqual(2);
  });

  it("deleting an admin who recorded data works and keeps those records", async () => {
    const adm: Account = { id: crypto.randomUUID(), username: "temp-admin", passwordHash: "", role: "admin", childIds: [], staffTeamId: null, classIds: [], disabled: false, createdAt: clock.toISOString() };
    await mutate((st) => void st.accounts.push(adm));
    const s0 = await load();
    const kid = s0.children.find((c) => !c.isServant)!;
    await mutate((st, ctx) => addAdjustment(st, ctx, { roundId: roundN(st, 1).id, playerId: kid.id, points: 2, reason: "مكافأة", confirmFinalized: true }), adm.id);
    const before = (await load()).adjustments.length;
    await mutate((st, ctx) => deleteAdmin(st, ctx, adm.id), accounts.superadmin.id);
    const s1 = await load();
    expect(s1.accounts.some((a) => a.id === adm.id)).toBe(false);
    expect(s1.adjustments).toHaveLength(before); // what they entered is still there
    await expect(mutate((st, ctx) => deleteAdmin(st, ctx, accounts.superadmin.id))).rejects.toThrow(); // never a super admin
  });

  it("reset: a brand new competition starts from zero and keeps the children", async () => {
    const before = await load();
    await mutate((st, ctx) => resetCompetition(st, ctx), accounts.superadmin.id);
    let s = await load();
    expect(s.rounds).toHaveLength(0);
    expect([s.participation, s.snapshots, s.teamResults, s.playerResults, s.transfers, s.chipActivations].every((a) => a.length === 0)).toBe(true);
    expect(s.children).toHaveLength(before.children.length);
    expect(s.accounts.filter((a) => a.role === "guardian")).toHaveLength(30);
    expect(s.teams.every((t) => t.squad === null && t.bank === s.season.budget)).toBe(true);
    expect(new Set(playerPrices(s).values())).toEqual(new Set([s.season.playerPrice]));
    // and a new season of rounds can be created again
    go(new Date("2027-01-01T10:00:00Z"));
    await mutate((st, ctx) => createRoundSeries(st, ctx, { startLocal: "2027-01-02T00:00", deadlineLocal: "2027-01-06T12:00", count: 4, everyDays: 7, withOccurrences: true }));
    s = await store.read(clock);
    expect(s.rounds).toHaveLength(4);
    expect(updateSeason).toBeTypeOf("function");
  });
});

describe("after the season", () => {
  it("every child can be deleted from the real database once the history is cleared", async () => {
    const s0 = await load();
    const ids = s0.children.map((c) => c.id);
    expect(ids.length).toBe(40);
    const r = await mutate((st, ctx) => deleteChildren(st, ctx, ids));
    expect(r.blocked).toEqual([]);
    expect(r.deleted).toHaveLength(40);
    expect(r.accountIds).toHaveLength(30); // the 30 children's logins go too
    const s1 = await load();
    expect(s1.children).toHaveLength(0);
    expect(s1.teams).toHaveLength(0);
    expect(s1.accounts.filter((a) => a.role === "guardian")).toHaveLength(0);
    expect(s1.accounts.some((a) => a.role === "superadmin")).toBe(true); // admins stay
  });
});
