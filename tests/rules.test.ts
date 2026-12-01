import { describe, expect, it } from "vitest";
import {
  DomainError,
  analyseSquadChange,
  canManageChild,
  canManageTeam,
  canReadParticipation,
  computeRound,
  confirmSquad,
  createTeam,
  currentTemplate,
  deductionFor,
  defaultSeason,
  finalizeRound,
  lockDueRounds,
  advanceRounds,
  lockRound,
  nextAllowance,
  pitchRows,
  planTransfers,
  previewChipChange,
  rankRows,
  recordParticipation,
  saveDraft,
  scoreTeam,
  seasonTotals,
  setChip,
  squadIds,
  updateCardTemplate,
  updateSeason,
  validateSeason,
  validateSquad,
  addAdjustment,
  type SquadState,
} from "@/lib/domain";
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

describe("shared card template", () => {
  it("every child shares one template; points never touch it", () => {
    const w = world();
    const before = JSON.stringify(currentTemplate(w.state));
    // children carry no stat/rating/price fields at all - only name, avatar and photo
    for (const k of w.kids) expect(Object.keys(k).sort()).toEqual(["archived", "available", "avatarPreset", "classId", "code", "createdAt", "displayName", "id", "isServant", "photo"]);
    teamWithSquad(w);
    lockR1(w);
    recordParticipation(w.state, ctxAt("2026-10-06T10:00:00Z"), { occurrenceId: w.occ1.id, playerIds: ids(w.kids, 0, 3) });
    expect(JSON.stringify(currentTemplate(w.state))).toBe(before);
    expect(currentTemplate(w.state).overall).toBe(90);
    expect(Object.values(currentTemplate(w.state).stats)).toEqual([90, 90, 90, 90, 90, 90]);
  });

  it("template edits apply to everyone and are versioned; locked rounds keep their context", () => {
    const w = world();
    teamWithSquad(w);
    lockR1(w);
    updateCardTemplate(w.state, ctxAt("2026-10-06T10:00:00Z"), { overall: 85, stats: { pac: 80, sho: 80, pas: 80, dri: 80, def: 80, phy: 80 }, frame: "royal" });
    expect(currentTemplate(w.state).overall).toBe(85);
    expect(w.state.season.cardTemplateVersion).toBe(2);
    const r1 = w.state.rounds.find((r) => r.id === w.r1.id)!;
    expect(currentTemplate(w.state, r1.cardTemplateVersion!).overall).toBe(90);
    expect(code(() => updateCardTemplate(w.state, ctxAt("2026-10-06T10:00:00Z"), { overall: 120, stats: { pac: 1, sho: 1, pas: 1, dri: 1, def: 1, phy: 1 }, frame: "gold" }))).toBe("stat_range");
  });
});

describe("season settings", () => {
  it("rejects a budget that cannot afford a full squad", () => {
    const s = { ...defaultSeason(), budget: 70 };
    expect(validateSeason(s).map((i) => i.code)).toContain("budget_too_low");
    expect(validateSeason(defaultSeason())).toEqual([]);
  });
  it("freezes price/budget/size once a round has locked", () => {
    const w = world();
    updateSeason(w.state, ctxAt("2026-10-02T00:00:00Z"), { playerPrice: 8 });
    teamWithSquad(w);
    lockR1(w);
    expect(code(() => updateSeason(w.state, ctxAt("2026-10-06T00:00:00Z"), { playerPrice: 12 }))).toBe("season_active");
    updateSeason(w.state, ctxAt("2026-10-06T00:00:00Z"), { freeTransfersPerRound: 1, extraTransferPenalty: 3 });
    expect(w.state.season.extraTransferPenalty).toBe(3);
  });
});

describe("squad validation", () => {
  const base = () => {
    const w = world();
    const ctx = { settings: w.state.season, players: new Map(w.state.children.map((c) => [c.id, c])), managerChildId: w.kids[0].id, managerClassId: null, remainingAfter: 20, previousIds: new Set<string>() };
    return { w, ctx };
  };
  it("accepts a valid squad", () => {
    const { w, ctx } = base();
    expect(validateSquad(squadOf(w.kids, 2), ctx)).toEqual([]);
  });
  it("blocks duplicates, wrong counts and bad captains", () => {
    const { w, ctx } = base();
    const s = squadOf(w.kids, 2);
    const dup: SquadState = { ...s, subs: [s.starters[0], ...s.subs.slice(1)] };
    expect(validateSquad(dup, ctx).map((i) => i.code)).toContain("duplicate_player");
    const short: SquadState = { ...s, subs: s.subs.slice(1) };
    expect(validateSquad(short, ctx).map((i) => i.code)).toEqual(expect.arrayContaining(["subs_count", "squad_size"]));
    expect(validateSquad({ ...s, viceId: s.captainId }, ctx).map((i) => i.code)).toContain("captain_eq_vice");
    expect(validateSquad({ ...s, captainId: s.subs[0] }, ctx).map((i) => i.code)).toContain("captain_bench");
    expect(validateSquad({ ...s, captainId: null }, ctx).map((i) => i.code)).toContain("captain_missing");
  });
  it("respects self-selection and inactive players (only for new purchases)", () => {
    const { w, ctx } = base();
    const s = squadOf(w.kids, 0); // includes manager kids[0]
    const noSelf = { ...ctx, settings: { ...ctx.settings, allowSelfSelect: false } };
    expect(validateSquad(s, noSelf).map((i) => i.code)).toContain("self_select");
    expect(validateSquad(s, { ...noSelf, previousIds: new Set(squadIds(s)) })).toEqual([]);
    w.kids[3].available = false;
    expect(validateSquad(s, ctx).map((i) => i.code)).toContain("inactive_player");
    expect(validateSquad(s, { ...ctx, previousIds: new Set(squadIds(s)) })).toEqual([]);
  });
});

describe("transfers & allowances", () => {
  it("one in + one out is one transfer; swaps and C/VC changes are free", () => {
    const prev = ["a", "b", "c"];
    const flat = () => 10;
    const p = planTransfers(prev, ["a", "b", "z"], flat, 70, 100);
    expect(p.count).toBe(1);
    expect(p.saleTotal).toBe(10);
    expect(p.purchaseTotal).toBe(10);
    expect(planTransfers(prev, ["c", "a", "b"], flat, 70, 100).count).toBe(0);
    expect(planTransfers([], ["a", "b"], flat, 100, 100)).toMatchObject({ initial: true, count: 0 });
  });
  it("deducts per extra transfer; chips exempt", () => {
    expect(deductionFor(3, 1, null, 4)).toMatchObject({ freeUsed: 1, extra: 2, points: 8 });
    expect(deductionFor(3, 1, "WC", 4).points).toBe(0);
    expect(deductionFor(3, 1, "FH", 4).points).toBe(0);
    expect(deductionFor(3, 1, "TC", 4).points).toBe(8);
  });
  it("banks unused transfers up to the cap; chip rounds carry the allowance unchanged", () => {
    const s = defaultSeason();
    expect(nextAllowance(1, 0, null, s)).toBe(2);
    expect(nextAllowance(2, 0, null, s)).toBe(2);
    expect(nextAllowance(2, 1, null, s)).toBe(2);
    expect(nextAllowance(1, 1, null, s)).toBe(1);
    expect(nextAllowance(2, 5, null, s)).toBe(1);
    expect(nextAllowance(1, 6, "WC", s)).toBe(1);
    expect(nextAllowance(2, 0, "FH", s)).toBe(2);
    expect(nextAllowance(1, 0, "TC", s)).toBe(2);
  });
  it("confirming consumes allowance even if later reversed (ledger)", () => {
    const w = world();
    const t = teamWithSquad(w);
    const ctx = ctxAt("2026-10-03T10:00:00Z", "acc_x");
    const s1: SquadState = JSON.parse(JSON.stringify(t.squad));
    s1.subs[0] = w.kids[10].id;
    confirmSquad(w.state, ctx, { teamId: t.id, squad: s1, idemKey: "t1" });
    const s2 = JSON.parse(JSON.stringify(s1)) as SquadState;
    s2.subs[0] = w.kids[5].id; // reverse it
    const a = analyseSquadChange(w.state, ctx, t.id, s2);
    expect(a.countedBefore).toBe(1);
    expect(a.extraNow).toBe(1); // allowance (1) already used
    expect(a.deductionNow).toBe(4);
    confirmSquad(w.state, ctx, { teamId: t.id, squad: s2, idemKey: "t2" });
    expect(w.state.transfers.filter((x) => x.status === "confirmed")).toHaveLength(2);
    lockR1(w);
    expect(w.state.snapshots[0].deduction).toBe(4);
  });
  it("a repeated submission with the same key is applied once", () => {
    const w = world();
    const t = teamWithSquad(w);
    const ctx = ctxAt("2026-10-03T10:00:00Z", "acc_x");
    const s1: SquadState = JSON.parse(JSON.stringify(t.squad));
    s1.subs[0] = w.kids[10].id;
    const a = confirmSquad(w.state, ctx, { teamId: t.id, squad: s1, idemKey: "same" });
    const b = confirmSquad(w.state, ctx, { teamId: t.id, squad: s1, idemKey: "same" });
    expect(b).toEqual(a);
    expect(w.state.transfers).toHaveLength(1);
  });
  it("first squad is free of transfers and unconfirmed drafts stay editable", () => {
    const w = world();
    const ctx = ctxAt("2026-10-02T10:00:00Z", "acc_x");
    const team = createTeam(w.state, ctx, { managerChildId: w.kids[0].id, name: "الأبطال", badge: "star" });
    expect(team.squad).toBeNull();
    saveDraft(w.state, ctx, { teamId: team.id, squad: { starters: ids(w.kids, 0, 3), subs: [], captainId: null, viceId: null } });
    expect(team.draft).not.toBeNull();
    expect(team.squad).toBeNull();
    expect(code(() => confirmSquad(w.state, ctx, { teamId: team.id, squad: team.draft!, idemKey: "x" }))).toBe("starters_count");
    const res = confirmSquad(w.state, ctx, { teamId: team.id, squad: squadOf(w.kids, 0), idemKey: "y" });
    expect(res).toMatchObject({ initial: true, transfers: 0, deductionNow: 0 });
    expect(w.state.transfers).toHaveLength(0);
    expect(team.draft).toBeNull();
  });
});

describe("deadline enforcement", () => {
  it("rejects every mutation after the deadline even if the job has not locked yet", () => {
    const w = world();
    const t = teamWithSquad(w);
    const late = ctxAt("2026-10-05T12:00:00Z", "acc_x");
    const s1: SquadState = JSON.parse(JSON.stringify(t.squad));
    s1.subs[0] = w.kids[10].id;
    expect(code(() => confirmSquad(w.state, late, { teamId: t.id, squad: s1, idemKey: "late" }))).toBe("deadline_passed");
    expect(code(() => setChip(w.state, late, { teamId: t.id, chip: "TC" }))).toBe("deadline_passed");
    expect(code(() => saveDraft(w.state, late, { teamId: t.id, squad: s1 }))).toBe("deadline_passed");
  });
  it("cannot lock early; manual lock is allowed for admins", () => {
    const w = world();
    expect(code(() => lockRound(w.state, ctxAt("2026-10-04T00:00:00Z"), w.r1.id))).toBe("before_deadline");
    expect(lockRound(w.state, ctxAt("2026-10-04T00:00:00Z"), w.r1.id, { manual: true }).alreadyLocked).toBe(false);
  });
  it("locking is idempotent and the due-round job is safe to repeat", () => {
    const w = world();
    teamWithSquad(w);
    const first = lockDueRounds(w.state, ctxAt("2026-10-05T13:00:00Z"));
    const snap = JSON.stringify(w.state.snapshots);
    const again = lockDueRounds(w.state, ctxAt("2026-10-05T14:00:00Z"));
    expect(first).toHaveLength(1);
    expect(again).toHaveLength(0);
    expect(lockRound(w.state, ctxAt("2026-10-05T15:00:00Z"), w.r1.id).alreadyLocked).toBe(true);
    expect(JSON.stringify(w.state.snapshots)).toBe(snap);
    // the next round opens when it starts, not at the lock
    expect(w.state.rounds.find((r) => r.id === w.r2.id)!.status).toBe("upcoming");
    advanceRounds(w.state, ctxAt("2026-10-08T01:00:00Z"));
    expect(w.state.rounds.find((r) => r.id === w.r2.id)!.status).toBe("open");
  });
  it("later edits never change a locked round snapshot", () => {
    const w = world();
    const t = teamWithSquad(w);
    lockR1(w);
    const before = JSON.stringify(w.state.snapshots[0].squad);
    const ctx = ctxAt("2026-10-06T10:00:00Z", "acc_x");
    const s: SquadState = JSON.parse(JSON.stringify(t.squad));
    s.subs[0] = w.kids[12].id;
    confirmSquad(w.state, ctx, { teamId: t.id, squad: s, idemKey: "r2" });
    expect(JSON.stringify(w.state.snapshots[0].squad)).toBe(before);
  });
  it("teams without a confirmed squad are ineligible and never auto-filled", () => {
    const w = world();
    createTeam(w.state, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: w.kids[5].id, name: "جديد", badge: "lion" });
    lockR1(w);
    expect(w.state.snapshots[0]).toMatchObject({ eligible: false, squad: null });
    expect(w.state.teamResults[0]).toMatchObject({ eligible: false, total: 0 });
    expect(w.state.teams[0].squad).toBeNull();
  });
});

describe("participation vs points", () => {
  it("prevents duplicate records for one player+occurrence (also in bulk)", () => {
    const w = world();
    teamWithSquad(w);
    lockR1(w);
    const ctx = ctxAt("2026-10-06T10:00:00Z");
    const a = recordParticipation(w.state, ctx, { occurrenceId: w.occ1.id, playerIds: [w.kids[0].id, w.kids[0].id, w.kids[1].id] });
    expect(a.created).toBe(2);
    const b = recordParticipation(w.state, ctx, { occurrenceId: w.occ1.id, playerIds: [w.kids[0].id, w.kids[2].id] });
    expect(b).toMatchObject({ created: 1 });
    expect(b.skipped).toEqual([w.kids[0].id]);
    expect(w.state.participation).toHaveLength(3);
  });
  it("stores awarded points and rule version; editing a rule does not rewrite history", async () => {
    const w = world();
    teamWithSquad(w);
    lockR1(w);
    recordParticipation(w.state, ctxAt("2026-10-06T10:00:00Z"), { occurrenceId: w.occ1.id, playerIds: [w.kids[0].id] });
    const { updateActivity } = await import("@/lib/domain");
    updateActivity(w.state, ctxAt("2026-10-06T11:00:00Z"), { activityId: w.act.id, points: 9 });
    expect(w.state.participation[0]).toMatchObject({ points: 5, activityVersion: 1 });
    computeRound(w.state, w.r1.id);
    expect(w.state.playerResults.find((r) => r.playerId === w.kids[0].id && r.roundId === w.r1.id)!.points).toBe(5);
    recordParticipation(w.state, ctxAt("2026-10-12T10:00:00Z"), { occurrenceId: w.occ2.id, playerIds: [w.kids[0].id] });
    expect(w.state.participation[1]).toMatchObject({ points: 9, activityVersion: 2 });
  });
  it("manual adjustments never count as participation", () => {
    const w = world();
    teamWithSquad(w);
    lockR1(w);
    addAdjustment(w.state, ctxAt("2026-10-06T10:00:00Z"), { roundId: w.r1.id, playerId: w.kids[0].id, points: 3, reason: "تصحيح يدوي" });
    const r = w.state.playerResults.find((x) => x.playerId === w.kids[0].id && x.roundId === w.r1.id)!;
    expect(r).toMatchObject({ points: 3, participated: false });
  });
});

const get = (m: Record<string, [number, boolean]>) => (id: string) => ({ points: m[id]?.[0] ?? 0, participated: m[id]?.[1] ?? false });
const sq: SquadState = { starters: ["c", "v", "s3", "s4", "s5"], subs: ["b1", "b2", "b3"], captainId: "c", viceId: "v" };

describe("captain, vice-captain and chips scoring", () => {
  it("participating captain gets 2x (one extra copy)", () => {
    const r = scoreTeam(sq, null, 0, get({ c: [5, true], v: [3, true], s3: [2, true] }));
    expect(r).toMatchObject({ starterPoints: 10, captainBonus: 5, total: 15, recipientRole: "captain" });
  });
  it("vice receives it when the captain did not participate", () => {
    const r = scoreTeam(sq, null, 0, get({ v: [3, true], s3: [2, true] }));
    expect(r).toMatchObject({ captainBonus: 3, recipientId: "v", recipientRole: "vice", total: 8 });
  });
  it("neither participated: no multiplier", () => {
    const r = scoreTeam(sq, null, 0, get({ s3: [2, true] }));
    expect(r).toMatchObject({ captainBonus: 0, recipientId: null, total: 2 });
  });
  it("zero points alone does not trigger fallback", () => {
    const r = scoreTeam(sq, null, 0, get({ c: [0, true], v: [5, true] }));
    expect(r).toMatchObject({ recipientRole: "captain", captainBonus: 0, total: 5 });
  });
  it("multiplier is applied once", () => {
    const r = scoreTeam(sq, null, 0, get({ c: [4, true], v: [4, true] }));
    expect(r.captainBonus).toBe(4);
  });
  it("Triple Captain uses 3x and the same fallback", () => {
    expect(scoreTeam(sq, "TC", 0, get({ c: [5, true], v: [3, true] }))).toMatchObject({ captainBonus: 10, total: 18, multiplier: 3 });
    expect(scoreTeam(sq, "TC", 0, get({ v: [3, true] }))).toMatchObject({ captainBonus: 6, recipientRole: "vice", total: 9 });
    expect(scoreTeam(sq, "TC", 0, get({ s3: [3, true] }))).toMatchObject({ captainBonus: 0, total: 3 });
  });
  it("Bench Boost adds all substitutes, for any squad size", () => {
    const small: SquadState = { starters: ["a", "b"], subs: ["x"], captainId: "a", viceId: "b" };
    expect(scoreTeam(small, "BB", 0, get({ a: [1, true], b: [1, true], x: [7, false] }))).toMatchObject({ benchPoints: 7, total: 1 + 1 + 1 + 7 });
    const big: SquadState = { starters: ["a", "b", "c", "d", "e", "f"], subs: ["s1", "s2", "s3", "s4", "s5"], captainId: "a", viceId: "b" };
    const r = scoreTeam(big, "BB", 0, get({ s1: [1, false], s2: [1, false], s3: [1, false], s4: [1, false], s5: [1, false] }));
    expect(r.benchPoints).toBe(5);
    expect(scoreTeam(big, null, 0, get({ s1: [1, false] })).benchPoints).toBe(0);
  });
  it("subtracts transfer deductions", () => {
    expect(scoreTeam(sq, null, 4, get({ c: [5, true] })).total).toBe(6);
  });
});

describe("chips through the round lifecycle", () => {
  const setup = () => {
    const w = world();
    const t = teamWithSquad(w);
    return { w, t, ctx: ctxAt("2026-10-03T10:00:00Z", "acc_x") };
  };

  it("one active chip per round; usage consumed at lock, not on activation", () => {
    const { w, t, ctx } = setup();
    setChip(w.state, ctx, { teamId: t.id, chip: "TC" });
    setChip(w.state, ctx, { teamId: t.id, chip: "BB" }); // switch
    expect(w.state.chipActivations.filter((a) => a.status === "active")).toHaveLength(1);
    expect(w.state.chipActivations.filter((a) => a.status === "consumed")).toHaveLength(0);
    lockR1(w);
    expect(w.state.chipActivations.filter((a) => a.status === "consumed").map((a) => a.chip)).toEqual(["BB"]);
    // BB is used up for the season (1 use); TC still available
    const ctx2 = ctxAt("2026-10-07T10:00:00Z", "acc_x");
    expect(code(() => setChip(w.state, ctx2, { teamId: t.id, chip: "BB" }))).toBe("chip_blocked");
    setChip(w.state, ctx2, { teamId: t.id, chip: "TC" });
  });

  it("Triple Captain is consumed even if neither captain nor vice participated", () => {
    const { w, t, ctx } = setup();
    setChip(w.state, ctx, { teamId: t.id, chip: "TC" });
    lockR1(w);
    expect(w.state.chipActivations.find((a) => a.chip === "TC")!.status).toBe("consumed");
    expect(w.state.teamResults[0]).toMatchObject({ chip: "TC", captainBonus: 0 });
  });

  it("Free Hit: temporary squad scores, permanent squad and bank restored, history keeps the temporary squad", () => {
    const { w, t, ctx } = setup();
    const permanent = JSON.stringify(t.squad);
    setChip(w.state, ctx, { teamId: t.id, chip: "FH" });
    const temp: SquadState = JSON.parse(permanent);
    temp.starters = [w.kids[8].id, w.kids[9].id, ...temp.starters.slice(2)];
    temp.subs = [w.kids[10].id, w.kids[11].id, w.kids[12].id];
    temp.captainId = w.kids[8].id;
    temp.viceId = w.kids[9].id;
    const res = confirmSquad(w.state, ctx, { teamId: t.id, squad: temp, idemKey: "fh1" });
    expect(res.deductionNow).toBe(0);
    expect(JSON.stringify(t.squad)).toBe(permanent); // permanent untouched
    const allowance = t.allowance;
    lockR1(w);
    const snap = w.state.snapshots[0];
    expect(snap.chip).toBe("FH");
    expect(snap.squad!.starters[0]).toBe(w.kids[8].id);
    expect(snap.deduction).toBe(0);
    expect(JSON.stringify(t.squad)).toBe(permanent);
    expect(t.tempSquad).toBeNull();
    expect(t.allowance).toBe(allowance); // saved allowance carries over, none earned
    recordParticipation(w.state, ctxAt("2026-10-06T10:00:00Z"), { occurrenceId: w.occ1.id, playerIds: [w.kids[8].id] });
    expect(w.state.teamResults[0].starterPoints).toBe(5);
    expect(w.state.teamResults[0].captainBonus).toBe(5);
    // history unaffected by later permanent edits
    expect(w.state.snapshots[0].squad!.starters[0]).toBe(w.kids[8].id);
  });

  it("canceling Free Hit before the deadline restores everything and voids temporary transfers", () => {
    const { w, t, ctx } = setup();
    const permanent = JSON.stringify(t.squad);
    setChip(w.state, ctx, { teamId: t.id, chip: "FH" });
    const temp: SquadState = JSON.parse(permanent);
    temp.subs[0] = w.kids[10].id;
    confirmSquad(w.state, ctx, { teamId: t.id, squad: temp, idemKey: "fh2" });
    const pv = previewChipChange(w.state, ctx, t.id, null);
    expect(pv.voidedFreeHitTransfers).toBe(1);
    expect(pv.warnings.join(" ")).toContain("هيمسح");
    setChip(w.state, ctx, { teamId: t.id, chip: null });
    expect(JSON.stringify(t.squad)).toBe(permanent);
    expect(t.tempSquad).toBeNull();
    expect(w.state.transfers.every((x) => x.status === "voided")).toBe(true);
    lockR1(w);
    expect(w.state.snapshots[0].chip).toBeNull();
    expect(w.state.chipActivations.some((a) => a.status === "consumed")).toBe(false);
  });

  it("Wildcard: unlimited transfers, no deduction, changes persist", () => {
    const { w, t, ctx } = setup();
    setChip(w.state, ctx, { teamId: t.id, chip: "WC" });
    const s: SquadState = JSON.parse(JSON.stringify(t.squad));
    s.starters = [s.starters[0], s.starters[1], w.kids[10].id, w.kids[11].id, w.kids[12].id];
    confirmSquad(w.state, ctx, { teamId: t.id, squad: s, idemKey: "wc1" });
    lockR1(w);
    expect(w.state.snapshots[0]).toMatchObject({ chip: "WC", transfersCounted: 3, deduction: 0 });
    expect(t.squad!.starters).toContain(w.kids[12].id); // permanent
    expect(t.allowance).toBe(1); // carried, none earned
  });

  it("canceling/switching away from Wildcard brings the deduction back and shows it in the preview", () => {
    const { w, t, ctx } = setup();
    setChip(w.state, ctx, { teamId: t.id, chip: "WC" });
    const s: SquadState = JSON.parse(JSON.stringify(t.squad));
    s.subs = [w.kids[10].id, w.kids[11].id, w.kids[12].id];
    confirmSquad(w.state, ctx, { teamId: t.id, squad: s, idemKey: "wc2" });
    const pv = previewChipChange(w.state, ctx, t.id, null);
    expect(pv).toMatchObject({ deductionNow: 0, deductionAfter: 8, countedTransfers: 3 });
    setChip(w.state, ctx, { teamId: t.id, chip: "TC" });
    lockR1(w);
    expect(w.state.snapshots[0]).toMatchObject({ chip: "TC", deduction: 8 });
  });

  it("Free Hit and Wildcard in a round do not touch the banked allowance; ordinary rounds earn it", () => {
    const { w, t, ctx } = setup();
    lockR1(w);
    expect(t.allowance).toBe(2); // 1 + 1 earned, cap 2
    setChip(w.state, ctx.now > new Date("2026-10-08") ? ctx : ctxAt("2026-10-09T10:00:00Z", "acc_x"), { teamId: t.id, chip: "WC" });
    lockDueRounds(w.state, ctxAt("2026-10-12T13:00:00Z"));
    expect(t.allowance).toBe(2);
  });
});

describe("standings & totals", () => {
  it("shares ranks for equal totals with stable display order", () => {
    const rows = [
      { id: "b", name: "ب", total: 20 },
      { id: "a", name: "أ", total: 20 },
      { id: "c", name: "ج", total: 30 },
      { id: "d", name: "د", total: 5 },
    ];
    const r = rankRows(rows);
    expect(r.map((x) => [x.row.id, x.rank])).toEqual([["c", 1], ["a", 2], ["b", 2], ["d", 4]]);
    expect(r.filter((x) => x.tied)).toHaveLength(2);
    expect(rankRows([...rows].reverse()).map((x) => x.row.id)).toEqual(r.map((x) => x.row.id));
  });
  it("recomputing replaces results instead of adding points", () => {
    const w = world();
    teamWithSquad(w);
    lockR1(w);
    recordParticipation(w.state, ctxAt("2026-10-06T10:00:00Z"), { occurrenceId: w.occ1.id, playerIds: ids(w.kids, 0, 5) });
    const total = w.state.teamResults[0].total;
    for (let i = 0; i < 3; i++) computeRound(w.state, w.r1.id);
    expect(w.state.teamResults).toHaveLength(1);
    expect(w.state.teamResults[0].total).toBe(total);
    expect(seasonTotals(w.state).get(w.state.teams[0].id)!.total).toBe(total);
  });
  it("finalized rounds need an explicit confirmation and reason to correct", () => {
    const w = world();
    teamWithSquad(w);
    lockR1(w);
    finalizeRound(w.state, ctxAt("2026-10-06T10:00:00Z"), w.r1.id);
    expect(code(() => recordParticipation(w.state, ctxAt("2026-10-07T10:00:00Z"), { occurrenceId: w.occ1.id, playerIds: [w.kids[0].id] }))).toBe("finalized_confirm");
    recordParticipation(w.state, ctxAt("2026-10-07T10:00:00Z"), { occurrenceId: w.occ1.id, playerIds: [w.kids[0].id], confirmFinalized: true, reason: "نسيان تسجيل" });
    expect(w.state.audit.at(-1)!.reason).toBe("نسيان تسجيل");
  });
});

describe("authorization rules", () => {
  it("managers act only on their own linked child/team; admins on all", () => {
    const w = world();
    const t0 = teamWithSquad(w, 0, 0, "a");
    const t1 = teamWithSquad(w, 1, 2, "b");
    const g0 = { id: "g0", username: "g0", passwordHash: "x", role: "guardian" as const, childIds: [w.kids[0].id], staffTeamId: null, classIds: [], disabled: false, createdAt: "" };
    const admin = { ...g0, id: "ad", role: "admin" as const, childIds: [] };
    expect(canManageTeam(w.state, g0, t0.id)).toBe(true);
    expect(canManageTeam(w.state, g0, t1.id)).toBe(false);
    expect(canManageChild(g0, w.kids[1].id)).toBe(false);
    expect(canManageChild(g0, w.kids[0].id)).toBe(true);
    expect(canManageTeam(w.state, admin, t1.id)).toBe(true);
    expect(canManageChild({ ...g0, disabled: true }, w.kids[0].id)).toBe(false);
    expect(canManageChild(null, w.kids[0].id)).toBe(false);
    expect(canReadParticipation(g0)).toBe(false);
    expect(canReadParticipation(admin)).toBe(true);
  });
});

describe("pitch layout", () => {
  it("arranges any starter count", () => {
    expect(pitchRows(5)).toEqual([2, 3]);
    expect(pitchRows(7)).toEqual([2, 2, 3]);
    expect(pitchRows(11)).toEqual([2, 3, 3, 3]);
    expect(pitchRows(3)).toEqual([3]);
    expect(pitchRows(2).reduce((a, b) => a + b, 0)).toBe(2);
  });
});

import { cairoLocalToIso, isoToCairoLocal } from "@/lib/domain";
describe("Africa/Cairo time handling", () => {
  it("converts local Cairo input to UTC and back (summer and winter offsets)", () => {
    const a = cairoLocalToIso("2026-07-10T20:00");
    const b = cairoLocalToIso("2026-01-10T20:00");
    expect(isoToCairoLocal(a)).toBe("2026-07-10T20:00");
    expect(isoToCairoLocal(b)).toBe("2026-01-10T20:00");
    expect(new Date(a).getUTCHours() - new Date(b).getUTCHours()).toBe(-1 + 0); // offsets differ by DST
  });
});

describe("quick points while the round is still open", () => {
  it("are accepted, wait, and are counted when the round locks (never before it starts)", () => {
    const w = world();
    teamWithSquad(w);
    // r1 is open: the admin adds points to a child straight away
    addAdjustment(w.state, ctxAt("2026-10-03T10:00:00Z"), { roundId: w.r1.id, playerId: w.kids[0].id, points: 7, reason: "حفظ المزمور" });
    expect(w.state.adjustments).toHaveLength(1);
    expect(w.state.playerResults.filter((x) => x.roundId === w.r1.id)).toHaveLength(0); // nothing is scored yet
    lockR1(w);
    expect(w.state.playerResults.find((x) => x.playerId === w.kids[0].id && x.roundId === w.r1.id)!.points).toBe(7);
    // a round that has not started cannot take points
    expect(() => addAdjustment(w.state, ctxAt("2026-10-06T10:00:00Z"), { roundId: w.r3.id, playerId: w.kids[0].id, points: 1, reason: "قبل ما تبدأ" })).toThrow();
  });
});
