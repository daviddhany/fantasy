import { describe, expect, it } from "vitest";
import { createChild, createTeam, deleteChildren, recordParticipation, resetCompetition } from "@/lib/domain";
import { ctxAt, squadOf, world } from "./fixtures";
import { confirmSquad } from "@/lib/domain";

describe("deleting children", () => {
  it("removes a child with no history, with their empty team, login and invitation", () => {
    const w = world();
    const kid = createChild(w.state, w.admin, { displayName: "طفل غلط" });
    createTeam(w.state, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: kid.id, name: "فريق الطفل", badge: "star" });
    w.state.accounts.push({ id: "acc-1", username: "x001", passwordHash: "", role: "guardian", childIds: [kid.id], staffTeamId: null, classIds: [], disabled: false, createdAt: "2026-10-01T00:00:00Z" });
    const r = deleteChildren(w.state, ctxAt("2026-10-03T10:00:00Z"), [kid.id]);
    expect(r.deleted).toEqual([kid.id]);
    expect(r.accountIds).toEqual(["acc-1"]);
    expect(w.state.children.some((c) => c.id === kid.id)).toBe(false);
    expect(w.state.teams).toHaveLength(0);
    expect(w.state.accounts).toHaveLength(0);
  });

  it("refuses kids with attendance or a place in a squad, and tells why", () => {
    const w = world();
    const owner = w.kids[0];
    const t = createTeam(w.state, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: owner.id, name: "فريق", badge: "star" });
    w.state.season.captainIsManager = false;
    confirmSquad(w.state, ctxAt("2026-10-02T10:30:00Z"), { teamId: t.id, squad: squadOf(w.kids, 1), idemKey: "k" });
    recordParticipation(w.state, ctxAt("2026-10-03T10:00:00Z"), { occurrenceId: w.occ1.id, playerIds: [w.kids[12].id] });
    const r = deleteChildren(w.state, ctxAt("2026-10-04T10:00:00Z"), [w.kids[1].id, w.kids[12].id, w.kids[13].id]);
    expect(r.deleted).toEqual([w.kids[13].id]); // the only one nobody depends on
    expect(r.blocked.map((b) => b.id).sort()).toEqual([w.kids[1].id, w.kids[12].id].sort());
    expect(r.blocked.every((b) => b.reason.length > 0)).toBe(true);
  });

  it("works again after the competition is reset", () => {
    const w = world();
    const owner = w.kids[0];
    w.state.season.captainIsManager = false;
    const t = createTeam(w.state, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: owner.id, name: "فريق", badge: "star" });
    confirmSquad(w.state, ctxAt("2026-10-02T10:30:00Z"), { teamId: t.id, squad: squadOf(w.kids, 1), idemKey: "k" });
    recordParticipation(w.state, ctxAt("2026-10-03T10:00:00Z"), { occurrenceId: w.occ1.id, playerIds: [w.kids[1].id] });
    expect(deleteChildren(w.state, ctxAt("2026-10-04T10:00:00Z"), [w.kids[1].id]).deleted).toHaveLength(0);
    resetCompetition(w.state, ctxAt("2026-10-05T10:00:00Z"));
    const all = deleteChildren(w.state, ctxAt("2026-10-06T10:00:00Z"), w.state.children.map((c) => c.id));
    expect(all.blocked).toEqual([]);
    expect(w.state.children).toHaveLength(0);
    expect(w.state.teams).toHaveLength(0);
  });
});
