import { describe, expect, it } from "vitest";
import { WEEKS, simulate, type SimulationReport } from "./support/simulate";

// Two separate competitions (year 5 and year 6) for 10 weeks on a real Postgres: everything runs, nothing leaks across.
let report: SimulationReport;

describe("two competitions, 10 weeks", () => {
  it("runs the whole season for both competitions", async () => {
    report = await simulate();
    expect(report.leagues).toHaveLength(2);
    for (const l of report.leagues) expect(l.weeks).toHaveLength(WEEKS);
  }, 600_000);

  it("every check passes (rounds run by themselves, nothing is shared, resets are local)", () => {
    const failed = report.checks.filter((c) => !c.ok).map((c) => c.name);
    expect(failed).toEqual([]);
    expect(report.checks.length).toBeGreaterThan(60);
  });

  it("both competitions have standings, points and every chip used", () => {
    for (const l of report.leagues) {
      expect(l.standings.length).toBeGreaterThanOrEqual(4);
      expect(l.standings[0].total).toBeGreaterThan(0);
      expect(Object.keys(l.chipsUsed).sort()).toEqual(["BB", "FH", "TC", "WC"]);
      expect(l.participationRecords).toBeGreaterThan(100);
      expect(l.priceMax).toBeGreaterThan(10);
    }
  });
});

describe("a database that was not migrated yet", () => {
  it("creating a competition fails with the 'undefined column' code the app turns into a clear message, and nothing is half-written", async () => {
    const { makeTestDb } = await import("./support/pg");
    const { createPgStore, persist } = await import("@/lib/store/pg-store");
    const { toRows } = await import("@/lib/store/pg-mapping");
    const { emptyState, newLeagueState } = await import("@/lib/domain");
    const { db } = await makeTestDb();
    await db.query("alter table leagues drop column code_prefix"); // what the live database looks like before 0014
    const now = new Date("2026-10-01T10:00:00Z");
    const a = emptyState(now, { leagueName: "A" });
    a.accounts.push({ id: crypto.randomUUID(), username: "boss", passwordHash: "", role: "superadmin", childIds: [], staffTeamId: null, classIds: [], gradeIds: [], disabled: false, createdAt: now.toISOString() });
    const rows = toRows(a);
    rows.leagues = rows.leagues.map(({ code_prefix: _unused, ...r }) => r); // an older database never had the column
    await db.tx((q) => persist(q, {}, rows));
    const store = createPgStore(db);
    // the existing competition keeps working without the column
    await store.mutate(null, (s) => void (s.league.name = "A2"), now);
    const err = await store.createLeague(newLeagueState(a, now, { name: "B", codePrefix: "g6" })).catch((e) => e);
    expect(String((err as Error).message)).toMatch(/code_prefix/); // the action maps this to the "run db:migrate" message
    expect((await store.listLeagues()).map((l) => l.name)).toEqual(["A2"]); // rolled back completely
  });
});
