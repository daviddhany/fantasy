import {
  addAdjustment,
  addDefaultActivities,
  advanceRounds,
  adminScope,
  canAdminChild,
  confirmSquad,
  createChild,
  createRoundSeries,
  createStaffTeam,
  createTeam,
  deleteTeam,
  newLeagueState,
  emptyState,
  playerPrices,
  recordParticipation,
  resetCompetition,
  seasonTotals,
  setAdminAssignment,
  setChip,
  sortedRounds,
  type Account,
  type Child,
  type FantasyTeam,
  type Round,
  type SquadState,
  type State,
} from "@/lib/domain";
import { generatePassword } from "@/lib/auth/password";
import { buildAttendanceTable, type Table } from "@/lib/sheets/tables";
import { importFromTables, type PipelineDeps } from "@/lib/sheets/pipeline";
import { createPgStore, persist } from "@/lib/store/pg-store";
import { toRows } from "@/lib/store/pg-mapping";
import { buildStyledWorkbook } from "@/lib/sheets/styled";
import { readWorkbook } from "@/lib/sheets/xlsx";
import { dashboardVM, historyVM, publishedRounds, standingsRows, teamVM } from "@/lib/views";
import { makeTestDb } from "./pg";

// ---------------------------------------------------------------------------------------------------------------
// TWO separate competitions (year 5 and year 6) for 10 weeks on a real (in-process) Postgres, driven only through the
// store with a moving clock: children imported from an Excel table, weekly rounds (Monday - Thursday night) that run
// themselves, teams, transfers, every chip, attendance from the app and from a sheet, servants, roles and finally
// checks that the two competitions never see each other. Returns a report that can be printed.
// ---------------------------------------------------------------------------------------------------------------

const H = 3600_000;
export const WEEKS = 10;
const at = (iso: string | Date, plusHours = 0) => new Date(new Date(iso).getTime() + plusHours * H);

export interface WeekReport {
  week: number;
  round: string;
  status: string;
  attendance: number;
  topTeam: string;
  topPoints: number;
  totalPoints: number;
}
export interface LeagueReport {
  id: string;
  name: string;
  frame: string;
  children: number;
  servants: number;
  teams: number;
  classes: string[];
  weeks: WeekReport[];
  standings: { rank: number; team: string; manager: string; total: number }[];
  participationRecords: number;
  transfers: number;
  chipsUsed: Record<string, number>;
  priceMax: number;
  deductions: number;
}
export interface AccountRow {
  league: string;
  username: string;
  role: string;
  team: string;
  rank: number | null;
  season: number;
  lastRound: number;
  screens: number;
}
export interface SimulationReport {
  leagues: LeagueReport[];
  checks: { name: string; ok: boolean }[];
  accounts: AccountRow[];
  workbooks: { file: string; buffer: Buffer }[];
}

interface Plan {
  letters: string[];
  perClass: number;
  firstMonday: string; // local date of the first Monday
  servants: boolean;
  priceStep: number;
  name: string;
  owners: string[]; // child ids, filled in week 1
}

export async function simulate(): Promise<SimulationReport> {
  const { db } = await makeTestDb();
  const store = createPgStore(db);
  let clock = new Date("2026-10-04T10:00:00Z");
  const go = (d: Date) => (clock = d);
  const checks: { name: string; ok: boolean }[] = [];
  const check = (name: string, ok: boolean) => checks.push({ name, ok });

  // ---- the first competition (year 5) and the second one (year 6), created like the app does it
  const a = emptyState(clock, { leagueName: "مسابقة سنة خامسة" });
  addDefaultActivities(a, { now: clock, actorAccountId: null });
  a.season.priceStep = 25;
  const boss: Account = { id: crypto.randomUUID(), username: "boss", passwordHash: "", role: "superadmin", childIds: [], staffTeamId: null, classIds: [], gradeIds: [], disabled: false, createdAt: clock.toISOString() };
  a.accounts.push(boss);
  await db.tx((q) => persist(q, {}, toRows(a)));
  const b = newLeagueState(a, clock, { name: "مسابقة سنة سادسة", frame: "emerald", gradeLevel: 6, codePrefix: "g6" });
  addDefaultActivities(b, { now: clock, actorAccountId: null });
  b.season.priceStep = 20;
  await store.createLeague(b);
  const A = a.league.id;
  const B = b.league.id;

  const mk = (L: string, plan: Plan) => {
    const mutate = <T,>(fn: (s: State, ctx: { now: Date; actorAccountId: string | null }) => T, actor: string | null = null) => store.mutate(actor, fn, clock, L);
    const load = () => store.load(L);
    const deps: PipelineDeps = {
      read: () => store.load(L),
      mutate: (act, fn) => store.mutate(act, fn, clock, L),
      provision: async () => ({ id: crypto.randomUUID(), passwordHash: "" }),
      discard: async () => undefined,
      makePassword: () => generatePassword(),
    };
    return { L, plan, mutate, load, deps };
  };
  const PA = mk(A, { letters: ["A", "B", "C"], perClass: 10, firstMonday: "2026-10-05", servants: true, priceStep: 25, name: "A", owners: [] });
  const PB = mk(B, { letters: ["A", "B"], perClass: 12, firstMonday: "2026-10-12", servants: false, priceStep: 20, name: "B", owners: [] });
  const sims = [PA, PB];

  const classKids = (s: State, letter: string): Child[] => {
    const cls = s.classes.find((c) => c.letter === letter)!;
    return s.children.filter((c) => c.classId === cls.id && !c.isServant).sort((x, y) => x.code.localeCompare(y.code));
  };
  const squadFor = (owner: Child, pool: Child[], skip = 0): SquadState => {
    const others = pool.filter((c) => c.id !== owner.id);
    const rot = [...others.slice(skip), ...others.slice(0, skip)].slice(0, 7);
    const ids = [owner.id, ...rot.map((c) => c.id)];
    return { starters: ids.slice(0, 5), subs: ids.slice(5), captainId: owner.id, viceId: ids[1] };
  };
  const swapSub = (sq: SquadState, outIdx: number, inId: string): SquadState => ({ ...sq, subs: sq.subs.map((x, i) => (i === outIdx ? inId : x)) });
  const roundN = (s: State, n: number): Round => sortedRounds(s)[n - 1];
  const occ = (s: State, round: Round, re: RegExp) => s.occurrences.find((o) => o.roundId === round.id && re.test(s.activities.find((x) => x.id === o.activityId)!.name))!;
  const T = (s: State, plan: Plan, i: number): FantasyTeam => s.teams.find((t) => t.managerChildId === plan.owners[i] && !t.archived)!;
  const classOf = (s: State, c: Child) => s.classes.find((k) => k.id === c.classId)!.letter;

  // ---- setup of each competition: roles, children from an Excel table, 10 weekly rounds, servants
  const scopedA: Account = { id: crypto.randomUUID(), username: "servant5", passwordHash: "", role: "admin", childIds: [], staffTeamId: null, classIds: [], gradeIds: [], disabled: false, createdAt: clock.toISOString() };
  const scopedB: Account = { id: crypto.randomUUID(), username: "servant6", passwordHash: "", role: "admin", childIds: [], staffTeamId: null, classIds: [], gradeIds: [], disabled: false, createdAt: clock.toISOString() };
  for (const [sim, scoped] of [[PA, scopedA], [PB, scopedB]] as const) {
    const table: Table = [["الاسم", "الفصل"]];
    for (const l of sim.plan.letters) for (let i = 1; i <= sim.plan.perClass; i++) table.push([`${sim.plan.name === "A" ? "ولد" : "طالب"} ${l}${i}`, l]);
    const rep = await importFromTables(sim.deps, null, { children: table });
    check(`${sim.plan.name}: import created ${table.length - 1} children with logins`, rep.children.created === table.length - 1 && rep.children.errors.length === 0);
    await sim.mutate((s, ctx) => {
      s.accounts.push(scoped);
      const first = s.classes.find((c) => c.letter === "A")!;
      const g = createStaffTeam(s, ctx, { name: "خدام الفصل أ", classIds: [first.id] });
      setAdminAssignment(s, ctx, { accountId: scoped.id, staffTeamId: g.id, classIds: [] });
      // the weekly schedule: round starts Monday 00:00, squads lock Thursday 23:59
      createRoundSeries(s, ctx, { startLocal: `${sim.plan.firstMonday}T00:00`, deadlineLocal: `${addDays(sim.plan.firstMonday, 3)}T23:59`, count: WEEKS, everyDays: 7, withOccurrences: true });
      if (sim.plan.servants) for (let i = 1; i <= 10; i++) createChild(s, ctx, { displayName: `خادم ${i}`, isServant: true });
    });
  }

  // ---- the 10 weeks, both competitions side by side
  const weekly: Record<string, WeekReport[]> = { [A]: [], [B]: [] };
  const attendanceByWeek: Record<string, number[]> = { [A]: [], [B]: [] };
  for (let w = 1; w <= WEEKS; w++) {
    for (const sim of sims) {
      let s = await sim.load();
      const r = roundN(s, w);
      go(at(r.startsAt, 1));
      s = await store.read(clock, sim.L);
      check(`${sim.plan.name} week ${w}: round opens by itself`, s.rounds.find((x) => x.id === r.id)!.status === "open");

      if (w === 1) {
        const owners = sim.plan.letters.flatMap((l) => classKids(s, l).slice(0, 2));
        sim.plan.owners = owners.map((c) => c.id);
        await sim.mutate((st, ctx) => {
          owners.forEach((o, i) => {
            const t = createTeam(st, ctx, { managerChildId: o.id, name: `فريق ${o.displayName}`, badge: (["star", "lion", "eagle", "shield", "flame", "crown"] as const)[i % 6] });
            confirmSquad(st, ctx, { teamId: t.id, squad: squadFor(o, classKids(st, classOf(st, o)), i % 2), idemKey: "first" });
          });
          if (sim.plan.servants) {
            const servants = st.children.filter((c) => c.isServant).sort((x, y) => x.code.localeCompare(y.code));
            const t = createTeam(st, ctx, { managerChildId: servants[0].id, name: "فريق الخدام", badge: "cross" });
            const ids = servants.slice(0, 8).map((c) => c.id);
            confirmSquad(st, ctx, { teamId: t.id, squad: { starters: ids.slice(0, 5), subs: ids.slice(5), captainId: ids[2], viceId: ids[3] }, idemKey: "servants" });
          }
        });
      }
      const poolOf = (st: State, t: FantasyTeam) => classKids(st, classOf(st, st.children.find((c) => c.id === t.managerChildId)!));
      if (w === 2) {
        await sim.mutate((st, ctx) => {
          for (const [t, count] of [[T(st, sim.plan, 0), 1], [T(st, sim.plan, 1), 3]] as const) {
            const original = t.squad!;
            const spare = poolOf(st, t).filter((c) => ![...original.starters, ...original.subs].includes(c.id));
            let sq = original;
            for (let k = 0; k < count; k++) {
              sq = swapSub(sq, k, k < 2 ? spare[k].id : original.subs[0]);
              confirmSquad(st, ctx, { teamId: t.id, squad: sq, idemKey: `w2-${t.id}-${k}` });
            }
          }
        });
      }
      if (w === 3) await sim.mutate((st, ctx) => void setChip(st, ctx, { teamId: T(st, sim.plan, 0).id, chip: "TC" }));
      if (w === 4) {
        await sim.mutate((st, ctx) => {
          void setChip(st, ctx, { teamId: T(st, sim.plan, 1).id, chip: "BB" });
          const t = T(st, sim.plan, 2);
          void setChip(st, ctx, { teamId: t.id, chip: "FH" });
          const spare = poolOf(st, t).filter((c) => ![...t.tempSquad!.starters, ...t.tempSquad!.subs].includes(c.id));
          confirmSquad(st, ctx, { teamId: t.id, squad: swapSub(t.tempSquad!, 0, spare[0].id), idemKey: "w4-fh" });
        });
      }
      if (w === 5) {
        await sim.mutate((st, ctx) => {
          const t = T(st, sim.plan, 3);
          void setChip(st, ctx, { teamId: t.id, chip: "WC" });
          const spare = poolOf(st, t).filter((c) => ![...t.squad!.starters, ...t.squad!.subs].includes(c.id));
          let sq = t.squad!;
          spare.slice(0, 2).forEach((c, i) => (sq = swapSub(sq, i, c.id)));
          confirmSquad(st, ctx, { teamId: t.id, squad: sq, idemKey: "w5-wc" });
        });
      }
      if (w === 6 && sim.plan.servants) {
        // an admin deletes a team and the child creates a new one
        const victim = T(s, sim.plan, 5);
        const owner = s.children.find((c) => c.id === victim.managerChildId)!;
        await sim.mutate((st, ctx) => deleteTeam(st, ctx, victim.id));
        await sim.mutate((st, ctx) => {
          const t = createTeam(st, ctx, { managerChildId: owner.id, name: "فريق جديد", badge: "flame" });
          confirmSquad(st, ctx, { teamId: t.id, squad: squadFor(owner, classKids(st, classOf(st, owner)), 3), idemKey: "again" });
        });
      }

      // ---- the deadline (Thursday 23:59) passes: the round locks by itself
      go(at(r.deadlineAt, 1));
      s = await store.read(clock, sim.L);
      check(`${sim.plan.name} week ${w}: locks by itself at the deadline`, s.rounds.find((x) => x.id === r.id)!.status === "locked");

      // ---- attendance on Friday: the app records the liturgy, a sheet records hymns and recitation
      go(at(r.deadlineAt, 12));
      s = await sim.load();
      const liturgy = occ(s, r, /القداس/);
      const managers = new Set(s.teams.map((t) => t.managerChildId));
      const kids = s.children.filter((c) => !c.isServant);
      const present = kids.filter((c, i) => managers.has(c.id) || (i + w + (sim.plan.name === "A" ? 0 : 1)) % 3 !== 0).map((c) => c.id);
      await sim.mutate((st, ctx) => {
        recordParticipation(st, ctx, { occurrenceId: liturgy.id, playerIds: present });
        if (sim.plan.servants) recordParticipation(st, ctx, { occurrenceId: liturgy.id, playerIds: st.children.filter((c) => c.isServant).slice(0, 6).map((c) => c.id) });
      });
      const table = buildAttendanceTable(await sim.load());
      const col = (re: RegExp) => table[0].findIndex((h) => re.test(String(h)) && String(h).startsWith(r.name));
      const hymns = col(/الألحان/);
      const rec = col(/التسميع/);
      table.slice(1).forEach((row, i) => {
        row[hymns] = i % 2 === 0 ? "✓" : "غ";
        if (i % 5 === 0) row[rec] = 6;
      });
      const rep = await importFromTables(sim.deps, null, { attendance: table });
      check(`${sim.plan.name} week ${w}: sheet attendance imported without problems`, rep.attendance!.problems.length === 0);
      const again = await importFromTables(sim.deps, null, { attendance: table });
      check(`${sim.plan.name} week ${w}: importing the same sheet again changes nothing`, again.attendance!.created === 0);
      attendanceByWeek[sim.L].push(present.length);

      // ---- a day after the week ends the round is finalized by the daily job
      go(at(r.endsAt, 25));
      await store.mutate(null, (st, ctx) => advanceRounds(st, ctx), clock, sim.L);
      s = await sim.load();
      const fin = s.rounds.find((x) => x.id === r.id)!;
      check(`${sim.plan.name} week ${w}: finalizes by itself`, fin.status === "finalized");
      const res = s.teamResults.filter((x) => x.roundId === r.id);
      const top = [...res].sort((x, y) => y.total - x.total)[0];
      weekly[sim.L].push({
        week: w,
        round: r.name,
        status: fin.status,
        attendance: present.length,
        topTeam: s.teams.find((t) => t.id === top?.teamId)?.name ?? "-",
        topPoints: top?.total ?? 0,
        totalPoints: res.reduce((acc, x) => acc + x.total, 0),
      });
    }
  }

  // ---- the report and the isolation checks
  const sA = await store.load(A);
  const sB = await store.load(B);
  const reports: LeagueReport[] = [];
  for (const [sim, s] of [[PA, sA], [PB, sB]] as const) {
    const rows = standingsRows(s, null).rows;
    const chips: Record<string, number> = {};
    for (const c of s.chipActivations) chips[c.chip] = (chips[c.chip] ?? 0) + 1;
    reports.push({
      id: sim.L,
      name: s.league.name,
      frame: s.cardTemplates[s.cardTemplates.length - 1].frame,
      children: s.children.filter((c) => !c.isServant).length,
      servants: s.children.filter((c) => c.isServant).length,
      teams: s.teams.length,
      classes: sim.plan.letters,
      weeks: weekly[sim.L],
      standings: rows.map((x) => ({ rank: x.rank, team: x.row.name, manager: x.row.manager, total: x.row.total })),
      participationRecords: s.participation.length,
      transfers: s.transfers.length,
      chipsUsed: chips,
      priceMax: Math.max(...playerPrices(s).values()),
      deductions: s.teamResults.reduce((acc, x) => acc + x.deduction, 0),
    });
  }

  const ids = (arr: { id: string }[]) => new Set(arr.map((x) => x.id));
  const overlap = (x: Set<string>, y: Set<string>) => [...x].filter((i) => y.has(i)).length;
  check("both competitions are listed, oldest first", (await store.listLeagues()).map((l) => l.id).join() === [A, B].join());
  check("no child, class, round, team or activity is shared between the two competitions", overlap(ids(sA.children), ids(sB.children)) + overlap(ids(sA.classes), ids(sB.classes)) + overlap(ids(sA.rounds), ids(sB.rounds)) + overlap(ids(sA.teams), ids(sB.teams)) + overlap(ids(sA.activities), ids(sB.activities)) === 0);
  check("each competition has its own 10 rounds, all finalized", sA.rounds.length === WEEKS && sB.rounds.length === WEEKS && [...sA.rounds, ...sB.rounds].every((r) => r.status === "finalized"));
  check("year 6 started a week later than year 5 (independent schedule)", new Date(sB.rounds[0].startsAt).getTime() - new Date(sA.rounds[0].startsAt).getTime() === 7 * 24 * H);
  check("each competition has its own card design", sA.cardTemplates[0].frame !== sB.cardTemplates[0].frame);
  check("each competition has its own settings (price step)", sA.season.priceStep === 25 && sB.season.priceStep === 20 && sA.season.id !== sB.season.id);
  check("standings only list the teams of their own competition", standingsRows(sA, null).rows.every((x) => sA.teams.some((t) => t.id === x.row.id)) && standingsRows(sB, null).rows.every((x) => sB.teams.some((t) => t.id === x.row.id)));
  check("the points of a team add up to its round results", sA.teams.concat(sB.teams).every((t) => {
    const s = sA.teams.includes(t) ? sA : sB;
    return seasonTotals(s).get(t.id)!.total === s.teamResults.filter((x) => x.teamId === t.id && x.eligible).reduce((acc, x) => acc + x.total, 0);
  }));
  check("the servants' table exists only where servants exist", standingsRows(sA, null, null, null, true).rows.length === 1 && standingsRows(sB, null, null, null, true).rows.length === 0);
  check("published rounds are 10 in each competition", publishedRounds(sA).length === WEEKS && publishedRounds(sB).length === WEEKS);
  check("the super admin belongs to both competitions", (await store.leaguesFor(boss.id)).join() === [A, B].join());
  check("a servant of year 5 can only enter year 5", (await store.leaguesFor(scopedA.id)).join() === A && (await store.leaguesFor(scopedB.id)).join() === B);
  check("a servant's class scope works inside its own competition", canAdminChild(sA, scopedA, classKids(sA, "A")[0].id) && !canAdminChild(sA, scopedA, classKids(sA, "B")[0].id) && adminScope(sB, scopedB)!.size === 1);
  check("children never get a login in the other competition", (await store.leaguesFor(sA.accounts.find((x) => x.role === "guardian")!.id)).join() === A && (await store.leaguesFor(sB.accounts.find((x) => x.role === "guardian")!.id)).join() === B);
  check("year 5 keeps its original logins (no prefix) and year 6 logins carry the g6 prefix", sA.accounts.filter((x) => x.role === "guardian").every((x) => /^[abcx]\d{3}$/.test(x.username)) && sB.accounts.filter((x) => x.role === "guardian").every((x) => /^g6[abcx]\d{3}$/.test(x.username)));
  check("the audit logs are separate", !sA.audit.some((x) => x.entityId && sB.children.some((c) => c.id === x.entityId)));

  // ---- every account opens its own screens (the same view models the pages use); nobody sees the other competition
  const accountRows: AccountRow[] = [];
  const leagueOfState = new Map([[A, sA], [B, sB]]);
  for (const [L, st] of leagueOfState) {
    for (const acc of st.accounts) {
      const viewer = { accountId: acc.id, isAdmin: acc.role !== "guardian", childIds: acc.childIds, activeChildId: acc.childIds[0] ?? null };
      let screens = 0;
      let row: AccountRow = { league: st.league.name, username: acc.username, role: acc.role, team: "-", rank: null, season: 0, lastRound: 0, screens };
      if (acc.role === "guardian") {
        const d = dashboardVM(st, viewer, clock);
        screens++;
        standingsRows(st, d.team?.id ?? null);
        screens++;
        if (d.team) {
          const tv = teamVM(st, viewer, d.team.id, clock);
          screens++;
          if (tv) {
            check(`${acc.username}: the market only offers children of its own competition`, Object.keys(tv.players).every((id) => st.children.some((c) => c.id === id)));
            const lastRound = publishedRounds(st).at(-1);
            if (lastRound) {
              screens += historyVM(st, viewer, d.team.id, lastRound.id) ? 1 : 0;
            }
          }
        }
        row = { ...row, team: d.team?.name ?? "-", rank: d.rank, season: d.seasonPoints, lastRound: d.roundPoints, screens };
      } else {
        const kidInScope = st.children.find((c) => !c.isServant)!;
        screens += 1; // the admin home loads
        screens += canAdminChild(st, acc, kidInScope.id) ? 1 : 0;
        screens += adminScope(st, acc) === null ? 1 : 0;
        row = { ...row, screens };
      }
      accountRows.push(row);
    }
  }
  check("every account of both competitions opened its screens without an error", accountRows.length === sA.accounts.length + sB.accounts.length && accountRows.every((r) => r.screens > 0));
  check("kids see their own standing (rank and points) on their dashboard", accountRows.filter((r) => r.role === "guardian" && r.team !== "-").every((r) => r.rank !== null && r.season > 0));

  // ---- quick points: a servant searches a name and adds points; the team's total moves and the sheet shows it
  const finalRound = publishedRounds(sA).at(-1)!;
  const ownerKid = sA.children.find((c) => c.id === PA.plan.owners[0])!;
  const ownerTeam = sA.teams.find((t) => t.managerChildId === ownerKid.id)!;
  const beforeQuick = seasonTotals(sA).get(ownerTeam.id)!.total;
  go(at(finalRound.endsAt, 24 * 3));
  await store.mutate(boss.id, (s, ctx) => addAdjustment(s, ctx, { roundId: finalRound.id, playerId: ownerKid.id, points: 10, reason: "حفظ المزمور", confirmFinalized: true }), clock, A);
  const afterQuick = seasonTotals(await store.load(A)).get(ownerTeam.id)!.total;
  check("quick points: +10 for the captain of a team raises the team's season total", afterQuick > beforeQuick);
  check("quick points: nothing changed in the other competition", JSON.stringify(seasonTotals(await store.load(B))) === JSON.stringify(seasonTotals(sB)));

  // ---- the colourful Excel files of both competitions (these are the files the servants download)
  const files = [
    { file: "year5-league-data.xlsx", st: await store.load(A) },
    { file: "year6-league-data.xlsx", st: await store.load(B) },
  ];
  const workbooks: { file: string; buffer: Buffer }[] = [];
  for (const f of files) {
    const buffer = await buildStyledWorkbook(f.st, new Map(), clock);
    workbooks.push({ file: f.file, buffer });
    const tabs = await readWorkbook(buffer);
    check(`${f.file}: has the summary, attendance, children, standings and activities tabs`, ["ملخص", "الحضور", "الأولاد", "الترتيب", "الأنشطة"].every((n) => n in tabs));
    check(`${f.file}: the attendance tab has a column for every session of the 10 weeks`, (tabs["الحضور"][0]?.length ?? 0) >= 3 + WEEKS * 3);
  }

  // resetting one competition leaves the other untouched
  const beforeA = JSON.stringify(await store.load(A));
  await store.mutate(boss.id, (s, ctx) => resetCompetition(s, ctx), clock, B);
  const afterB = await store.load(B);
  check("resetting year 6 clears its rounds, points and teams' squads", afterB.rounds.length === 0 && afterB.teamResults.length === 0 && afterB.participation.length === 0 && afterB.children.length === 24);
  check("...and does not change year 5 at all", JSON.stringify(await store.load(A)) === beforeA);

  return { leagues: reports, checks, accounts: accountRows, workbooks };
}

function addDays(isoDate: string, n: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
