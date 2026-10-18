import { describe, expect, it } from "vitest";
import {
  DomainError,
  analyseSquadChange,
  applyChildrenImport,
  confirmSquad,
  createChild,
  finalizeRound,
  lockRound,
  planChildrenImport,
  playerPrices,
  recordParticipation,
  renameClass,
  resolveClass,
  updateSeason,
  usernameForCode,
  type SquadState,
} from "@/lib/domain";
import { standingsRows } from "@/lib/views";
import { ctxAt, ids, lockR1, squadOf, teamWithSquad, world } from "./fixtures";

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.code;
    throw e;
  }
  return null;
};

/** Round 1 played and finalized; the first three kids earned 5 points. */
function playedRound(step = 5, bonus = 3) {
  const w = world();
  updateSeason(w.state, ctxAt("2026-10-02T00:00:00Z"), { priceStep: step, maxPriceBonus: bonus });
  const team = teamWithSquad(w);
  lockR1(w);
  recordParticipation(w.state, ctxAt("2026-10-06T10:00:00Z"), { occurrenceId: w.occ1.id, playerIds: [...ids(w.kids, 0, 3), w.kids[10].id, w.kids[11].id] });
  finalizeRound(w.state, ctxAt("2026-10-06T11:00:00Z"), w.r1.id);
  return { w, team };
}

describe("player prices follow earned points", () => {
  it("everyone costs the base price until points are finalized; then +1 per step, capped", () => {
    const w = world();
    updateSeason(w.state, ctxAt("2026-10-02T00:00:00Z"), { priceStep: 5, maxPriceBonus: 3 });
    teamWithSquad(w);
    lockR1(w);
    recordParticipation(w.state, ctxAt("2026-10-06T10:00:00Z"), { occurrenceId: w.occ1.id, playerIds: [w.kids[0].id] });
    expect(new Set(playerPrices(w.state).values())).toEqual(new Set([10])); // locked but not finalized: prices are stable
    finalizeRound(w.state, ctxAt("2026-10-06T11:00:00Z"), w.r1.id);
    const p = playerPrices(w.state);
    expect(p.get(w.kids[0].id)).toBe(11);
    expect(p.get(w.kids[5].id)).toBe(10);
    w.state.season.priceStep = 1; // 5 points / 1 = +5, capped at +3
    expect(playerPrices(w.state).get(w.kids[0].id)).toBe(13);
    w.state.season.priceStep = 0; // flat prices
    expect(playerPrices(w.state).get(w.kids[0].id)).toBe(10);
  });

  it("never changes the decorative card values", () => {
    const { w } = playedRound();
    expect(w.state.cardTemplates).toHaveLength(1);
    expect(w.state.cardTemplates[0].overall).toBe(90);
  });

  it("sells at today's price: selling a player who rose in price gives the team a profit", () => {
    const { w, team } = playedRound();
    expect(team.bank).toBe(20); // bought at 10 each in round 1
    const ctx = ctxAt("2026-10-09T10:00:00Z", "acc_x");
    const sq: SquadState = JSON.parse(JSON.stringify(team.squad));
    expect(sq.starters).toContain(w.kids[0].id); // price 11 now
    sq.starters[sq.starters.indexOf(w.kids[0].id)] = w.kids[12].id; // buy a 10
    
    const res = confirmSquad(w.state, ctx, { teamId: team.id, squad: { ...sq, captainId: sq.starters[1], viceId: sq.starters[2] }, idemKey: "sell-high" });
    expect(res.transfers).toBe(1);
    expect(team.bank).toBe(21); // 20 + 11 sold - 10 bought
  });

  it("rejects a squad the bank cannot pay for", () => {
    const { w, team } = playedRound(1, 3); // very steep: 5 points -> +3
    const ctx = ctxAt("2026-10-09T10:00:00Z", "acc_x");
    team.bank = 0;
    const sq: SquadState = JSON.parse(JSON.stringify(team.squad));
    // swap a 10-credit player for the 13-credit kid0 (kid0 is not in this squad when we pick from 8..)
    const out = sq.subs[0];
    const free = w.kids.find((k) => !squadOfIds(sq).includes(k.id) && playerPrices(w.state).get(k.id)! > playerPrices(w.state).get(out)!)!;
    sq.subs[0] = free.id;
    const a = analyseSquadChange(w.state, ctx, team.id, sq);
    expect(a.issues.map((i) => i.code)).toContain("over_budget");
    expect(code(() => confirmSquad(w.state, ctx, { teamId: team.id, squad: sq, idemKey: "too-dear" }))).toBe("over_budget");
  });
});

const squadOfIds = (s: SquadState) => [...s.starters, ...s.subs];

describe("classes", () => {
  it("creates three default classes and unique child codes per class", () => {
    const w = world();
    expect(w.state.classes.map((c) => c.letter)).toEqual(["A", "B", "C"]);
    const [a, b] = w.state.classes;
    const x1 = createChild(w.state, w.admin, { displayName: "طفل أ", classId: a.id });
    const x2 = createChild(w.state, w.admin, { displayName: "طفل ب", classId: a.id });
    const y1 = createChild(w.state, w.admin, { displayName: "طفل ج", classId: b.id });
    expect([x1.code, x2.code, y1.code]).toEqual(["A-001", "A-002", "B-001"]);
    expect(w.kids[0].code).toBe("X-001"); // no class yet
    expect(usernameForCode(x1.code)).toBe("a001");
    expect(code(() => createChild(w.state, w.admin, { displayName: "طفل", classId: "nope" }))).toBe("class_not_found");
  });

  it("teams can only buy friends from their own class when class leagues are on", () => {
    const w = world();
    const [a, b] = w.state.classes;
    w.kids.forEach((k, i) => (k.classId = i < 9 ? a.id : b.id));
    const team = teamWithSquad(w, 0, 0, "ok"); // all from class A -> fine
    const ctx = ctxAt("2026-10-03T10:00:00Z", "acc_x");
    const sq: SquadState = JSON.parse(JSON.stringify(team.squad));
    sq.subs[0] = w.kids[12].id; // class B
    expect(analyseSquadChange(w.state, ctx, team.id, sq).issues.map((i) => i.code)).toContain("other_class");
    w.state.season.classLeagues = false;
    expect(analyseSquadChange(w.state, ctx, team.id, sq).issues).toEqual([]);
  });

  it("standings can be limited to one class", () => {
    const w = world();
    const [a, b] = w.state.classes;
    teamWithSquad(w, 0, 0, "t0");
    teamWithSquad(w, 8, 0, "t8");
    w.kids.forEach((k, i) => (k.classId = i < 7 ? a.id : b.id)); // classes assigned after the squads exist
    lockRound(w.state, ctxAt("2026-10-05T12:00:01Z"), w.r1.id);
    expect(standingsRows(w.state, null, a.id).rows).toHaveLength(1);
    expect(standingsRows(w.state, null, b.id).rows).toHaveLength(1);
    expect(standingsRows(w.state, null, null).rows).toHaveLength(2);
  });

  it("resolves classes from what a servant types and renames them safely", () => {
    const w = world();
    const [a, b, c] = w.state.classes;
    expect(resolveClass(w.state, "A")).toBe(a.id);
    expect(resolveClass(w.state, "b")).toBe(b.id);
    expect(resolveClass(w.state, "3")).toBe(c.id);
    expect(resolveClass(w.state, "الفصل الأول")).toBe(a.id);
    expect(resolveClass(w.state, "الثاني")).toBe(b.id);
    expect(resolveClass(w.state, "Z")).toBeNull();
    renameClass(w.state, w.admin, { classId: a.id, name: "فصل مارمرقس" });
    expect(resolveClass(w.state, "فصل مارمرقس")).toBe(a.id);
    expect(code(() => renameClass(w.state, w.admin, { classId: b.id, name: "فصل مارمرقس" }))).toBe("class_name_taken");
  });
});

describe("children import plan", () => {
  it("splits kids into classes, flags bad rows, updates known codes and creates the rest", () => {
    const w = world();
    const first = createChild(w.state, w.admin, { displayName: "قديم", classId: w.state.classes[0].id });
    const plan = planChildrenImport(w.state, [
      { name: "مينا", classText: "A" },
      { name: "مارك", classText: "الفصل الثاني" },
      { name: "بولا", classText: "3" },
      { name: "غلط", classText: "Z" },
      { name: "ا", classText: "A" },
      { name: "قديم معدّل", classText: "B", code: first.code },
      { name: "كيرلس", classText: "A" },
    ]);
    expect(plan.map((p) => p.code || "-")).toEqual(["A-002", "B-001", "C-001", "-", "-", "A-001", "A-003"]);
    expect(plan.filter((p) => p.error).map((p) => p.row)).toEqual([5, 6]);
    expect(plan.find((p) => p.childId === first.id)?.classId).toBe(w.state.classes[1].id);
    const before = w.state.children.length;
    const res = applyChildrenImport(w.state, w.admin, plan);
    expect(res.created.map((c) => c.code)).toEqual(["A-002", "B-001", "C-001", "A-003"]);
    expect(res.updated).toBe(1);
    expect(w.state.children).toHaveLength(before + 4);
    expect(w.state.children.find((c) => c.id === first.id)).toMatchObject({ displayName: "قديم معدّل", classId: w.state.classes[1].id });
  });
});

// keep helper imports used
void squadOf;
