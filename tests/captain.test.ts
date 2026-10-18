import { describe, expect, it } from "vitest";
import { analyseSquadChange, createTeam } from "@/lib/domain";
import { seedManager, setCaptain, fromSquad, withManagerCaptain } from "@/lib/squad-slots";
import { ctxAt, squadOf, world } from "./fixtures";

describe("the owner of the team must be its captain", () => {
  function setup(rule = true) {
    const w = world();
    w.state.season.captainIsManager = rule;
    const team = createTeam(w.state, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: w.kids[0].id, name: "فريقي", badge: "star" });
    const check = (sq: ReturnType<typeof squadOf>) => analyseSquadChange(w.state, ctxAt("2026-10-02T11:00:00Z"), team.id, sq).issues.map((i) => i.code);
    return { ...w, team, check };
  }

  it("accepts a squad where the owner is a starter and the captain", () => {
    const { kids, check } = setup();
    expect(check({ ...squadOf(kids, 0), captainId: kids[0].id, viceId: kids[1].id })).toEqual([]);
  });

  it("rejects another captain, or an owner who is not a starter", () => {
    const { kids, check } = setup();
    expect(check({ ...squadOf(kids, 0), captainId: kids[1].id, viceId: kids[0].id })).toContain("captain_not_manager");
    expect(check(squadOf(kids, 1))).toContain("manager_not_starter"); // owner not in the squad at all
    const benchOwner = { starters: [kids[1].id, kids[2].id, kids[3].id, kids[4].id, kids[5].id], subs: [kids[0].id, kids[6].id, kids[7].id], captainId: kids[1].id, viceId: kids[2].id };
    expect(check(benchOwner)).toContain("manager_not_starter");
  });

  it("is off when the setting is off", () => {
    const { kids, check } = setup(false);
    expect(check(squadOf(kids, 1))).toEqual([]);
  });

  it("editor helpers seed the owner as captain and keep him there", () => {
    const empty = fromSquad(null, 5, 3);
    const seeded = seedManager(empty, "me");
    expect(seeded.starters[0]).toBe("me");
    expect(seeded.captainId).toBe("me");
    const other = { ...seeded, starters: ["me", "a", "b", "c", "d"] };
    const forced = withManagerCaptain(setCaptain(other, "a"), "me");
    expect(forced.captainId).toBe("me");
    expect(forced.viceId).not.toBe("me");
  });
});
