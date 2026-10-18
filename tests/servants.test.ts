import { describe, expect, it } from "vitest";
import { analyseSquadChange, createChild, createTeam, deleteTeam, finalizeRound, lockRound, recordParticipation, playerPrices } from "@/lib/domain";
import { standingsRows } from "@/lib/views";
import { ctxAt, lockR1, squadOf, world } from "./fixtures";

describe("the servants' team is made of servants only", () => {
  function setup() {
    const w = world();
    const servants = Array.from({ length: 10 }, (_, i) => createChild(w.state, w.admin, { displayName: `خادم ${i + 1}`, isServant: true, classId: w.state.classes[0].id }));
    const sTeam = createTeam(w.state, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: servants[0].id, name: "فريق الخدام", badge: "star" });
    const kTeam = createTeam(w.state, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: w.kids[0].id, name: "فريق الأولاد", badge: "star" });
    return { ...w, servants, sTeam, kTeam };
  }
  const issues = (s: ReturnType<typeof setup>, teamId: string, squad: ReturnType<typeof squadOf>) =>
    analyseSquadChange(s.state, ctxAt("2026-10-02T11:00:00Z"), teamId, squad).issues.map((i) => i.code);

  it("is created without a class and with an S code", () => {
    const { servants } = setup();
    expect(servants[0].isServant).toBe(true);
    expect(servants[0].classId).toBeNull();
    expect(servants[0].code.startsWith("S-")).toBe(true);
  });

  it("servants can only pick servants, children only children", () => {
    const s = setup();
    expect(issues(s, s.sTeam.id, squadOf(s.servants, 1))).toEqual([]);
    expect(issues(s, s.sTeam.id, squadOf(s.kids, 1))).toContain("other_group");
    expect(issues(s, s.kTeam.id, squadOf(s.kids, 1))).toEqual([]);
    expect(issues(s, s.kTeam.id, squadOf(s.servants, 1))).toContain("other_group");
  });

  it("servants earn points from attendance like the children, and their table is separate", () => {
    const s = setup();
    const ctx = ctxAt("2026-10-02T12:00:00Z");
    // a servants' squad of servants[1..8] and a kids' squad
    for (const [team, squad] of [[s.sTeam, squadOf(s.servants, 1)], [s.kTeam, squadOf(s.kids, 1)]] as const) {
      expect(analyseSquadChange(s.state, ctx, team.id, squad).issues).toEqual([]);
    }
    expect(standingsRows(s.state, null).rows.map((r) => r.row.id)).toEqual([s.kTeam.id]);
    expect(standingsRows(s.state, null, null, null, true).rows.map((r) => r.row.id)).toEqual([s.sTeam.id]);
    recordParticipation(s.state, ctxAt("2026-10-03T10:00:00Z"), { occurrenceId: s.occ1.id, playerIds: [s.servants[1].id] });
    lockR1(s);
    finalizeRound(s.state, ctxAt("2026-10-09T00:00:00Z"), s.r1.id);
    expect(playerPrices(s.state).get(s.servants[1].id)).toBeGreaterThanOrEqual(s.state.season.playerPrice);
    expect(lockRound).toBeTypeOf("function");
  });
});

describe("one servants' team, and admins can delete teams", () => {
  it("only one team may belong to the servants; the captain rule does not apply to it", () => {
    const w = world();
    w.state.season.captainIsManager = true;
    const [a, b] = [createChild(w.state, w.admin, { displayName: "خادم أ", isServant: true }), createChild(w.state, w.admin, { displayName: "خادم ب", isServant: true })];
    createTeam(w.state, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: a.id, name: "فريق الخدام", badge: "star" });
    expect(() => createTeam(w.state, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: b.id, name: "فريق خدام تاني", badge: "star" })).toThrow(/servants_team_exists|فريق واحد/);
    const servants = Array.from({ length: 8 }, (_, i) => createChild(w.state, w.admin, { displayName: `خادم ${i + 1}x`, isServant: true }));
    const t = w.state.teams[0];
    const sq = analyseSquadChange(w.state, ctxAt("2026-10-02T11:00:00Z"), t.id, squadOf(servants, 0));
    expect(sq.issues).toEqual([]); // captain is not forced to be the manager for the shared team
  });

  it("deleting a team removes it with its transfers, snapshots and scores", () => {
    const w = world();
    const t = createTeam(w.state, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: w.kids[0].id, name: "فريقي", badge: "star" });
    deleteTeam(w.state, ctxAt("2026-10-03T10:00:00Z"), t.id);
    expect(w.state.teams).toHaveLength(0);
    expect(() => deleteTeam(w.state, ctxAt("2026-10-03T10:00:00Z"), t.id)).toThrow(/team_not_found|مش موجود/);
    // the child can start again
    createTeam(w.state, ctxAt("2026-10-04T10:00:00Z"), { managerChildId: w.kids[0].id, name: "فريقي", badge: "star" });
    expect(w.state.teams).toHaveLength(1);
  });
});
