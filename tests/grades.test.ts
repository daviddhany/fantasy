import { describe, expect, it } from "vitest";
import {
  DomainError,
  adminScope,
  canAdminChild,
  createStaffTeam,
  isFullAdmin,
  setAdminAssignment,
  type Account,
  addClass,
  addGrade,
  analyseSquadChange,
  canViewChild,
  confirmSquad,
  createChild,
  createTeam,
  deleteGrade,
  gradeIdOfChild,
  resolveGrade,
  setClassGrade,
  type State,
} from "@/lib/domain";
import { historyVM, standingsRows, teamVM } from "@/lib/views";
import { ctxAt, squadOf, world } from "./fixtures";

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.code;
    throw e;
  }
  return null;
};

/** Grade 5: kids 0-9 (class A), grade 6: kids 10-13 + extra kids (class of grade 6). */
function setup() {
  const w = world();
  const s = w.state;
  w.state.season.captainIsManager = false;
  const g5 = s.grades.find((g) => g.level === 5)!;
  const g6 = s.grades.find((g) => g.level === 6)!;
  const classA = s.classes[0]; // belongs to grade 5
  const class6 = addClass(s, w.admin, { name: "فصل سادسة", gradeId: g6.id });
  const kids6 = Array.from({ length: 9 }, (_, i) => createChild(s, w.admin, { displayName: `سادس ${i + 1}`, classId: class6.id }));
  w.kids.forEach((k) => (k.classId = classA.id));
  return { ...w, s, g5, g6, classA, class6, kids6 };
}
const viewer = (id: string) => ({ accountId: "a", isAdmin: false, childIds: [id], activeChildId: id });

describe("grades: sana 5 and sana 6 never see each other", () => {
  it("starts with grade 5 and 6, and a class belongs to a grade", () => {
    const w = setup();
    expect(w.s.grades.map((g) => g.level)).toEqual([5, 6]);
    expect(gradeIdOfChild(w.s, w.kids[0].id)).toBe(w.g5.id);
    expect(gradeIdOfChild(w.s, w.kids6[0].id)).toBe(w.g6.id);
  });

  it("a child can only pick children of their own grade", () => {
    const w = setup();
    const t = createTeam(w.s, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: w.kids[0].id, name: "فريق خامسة", badge: "star" });
    const ok = analyseSquadChange(w.s, ctxAt("2026-10-02T11:00:00Z"), t.id, squadOf(w.kids, 1));
    expect(ok.issues).toEqual([]);
    const mixed = squadOf(w.kids, 1);
    mixed.subs = [w.kids6[0].id, w.kids6[1].id, w.kids6[2].id];
    expect(analyseSquadChange(w.s, ctxAt("2026-10-02T11:00:00Z"), t.id, mixed).issues.map((i) => i.code)).toContain("other_grade");
  });

  it("the market only lists the manager's own grade", () => {
    const w = setup();
    const t = createTeam(w.s, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: w.kids[0].id, name: "فريق خامسة", badge: "star" });
    const vm = teamVM(w.s, viewer(w.kids[0].id), t.id, new Date("2026-10-02T12:00:00Z"))!;
    const names = Object.values(vm.players).map((p) => p.name);
    expect(names.some((n) => n.startsWith("سادس"))).toBe(false);
    expect(names.some((n) => n.startsWith("لاعب"))).toBe(true);
  });

  it("standings are per grade", () => {
    const w = setup();
    const t5 = createTeam(w.s, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: w.kids[0].id, name: "فريق خامسة", badge: "star" });
    const t6 = createTeam(w.s, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: w.kids6[0].id, name: "فريق سادسة", badge: "star" });
    expect(standingsRows(w.s, null, null, null, false, w.g5.id).rows.map((r) => r.row.id)).toEqual([t5.id]);
    expect(standingsRows(w.s, null, null, null, false, w.g6.id).rows.map((r) => r.row.id)).toEqual([t6.id]);
    expect(standingsRows(w.s, null).rows).toHaveLength(2); // no grade filter (admin overview)
  });

  it("visibility: kids see their own grade and servants, never the other grade; servants and admins see all", () => {
    const w = setup();
    const servant = createChild(w.s, w.admin, { displayName: "خادم", isServant: true });
    const me = { isAdmin: false, activeChildId: w.kids[0].id };
    expect(canViewChild(w.s, me, w.kids[1].id)).toBe(true);
    expect(canViewChild(w.s, me, w.kids6[0].id)).toBe(false);
    expect(canViewChild(w.s, me, servant.id)).toBe(true);
    expect(canViewChild(w.s, { isAdmin: false, activeChildId: servant.id }, w.kids6[0].id)).toBe(true);
    expect(canViewChild(w.s, { isAdmin: true, activeChildId: null }, w.kids6[0].id)).toBe(true);
  });

  it("another grade's published squad does not exist for you", () => {
    const w = setup();
    const t6 = createTeam(w.s, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: w.kids6[0].id, name: "فريق سادسة", badge: "star" });
    confirmSquad(w.s, ctxAt("2026-10-02T10:30:00Z"), { teamId: t6.id, squad: squadOf(w.kids6, 1), idemKey: "k" });
    w.r1.status = "locked";
    w.state.snapshots.push({ id: "s1", roundId: w.r1.id, teamId: t6.id, eligible: true, ineligibleReason: null, squad: t6.squad, chip: null, freeAvailable: 1, transfersCounted: 0, deduction: 0, playerPrice: 10, cardTemplateVersion: 1, lockedAt: "2026-10-05T12:00:00Z" });
    expect(historyVM(w.s, { ...viewer(w.kids[0].id), isAdmin: false }, t6.id, w.r1.id)).toBeNull();
    expect(historyVM(w.s, { ...viewer(w.kids6[1].id), isAdmin: false }, t6.id, w.r1.id)).not.toBeNull();
    expect(historyVM(w.s, { accountId: "x", isAdmin: true, childIds: [], activeChildId: null }, t6.id, w.r1.id)).not.toBeNull();
  });

  it("a class cannot move to another grade while its kids play, but can once it is clear", () => {
    const w = setup();
    const t = createTeam(w.s, ctxAt("2026-10-02T10:00:00Z"), { managerChildId: w.kids6[0].id, name: "فريق سادسة", badge: "star" });
    expect(code(() => setClassGrade(w.s, w.admin, w.class6.id, w.g5.id))).toBe("class_has_teams");
    w.s.teams = w.s.teams.filter((x) => x.id !== t.id);
    setClassGrade(w.s, w.admin, w.class6.id, w.g5.id);
    expect(gradeIdOfChild(w.s, w.kids6[0].id)).toBe(w.g5.id);
  });

  it("grades can be added, but a grade with classes cannot be deleted", () => {
    const w = setup();
    const g7 = addGrade(w.s, w.admin, { name: "سنة سابعة", level: 7 });
    expect(code(() => addGrade(w.s, w.admin, { name: "سنة سابعة", level: 8 }))).toBe("grade_name_taken");
    expect(code(() => addGrade(w.s, w.admin, { name: "غيرها", level: 7 }))).toBe("grade_level_taken");
    expect(code(() => deleteGrade(w.s, w.admin, w.g5.id))).toBe("grade_not_empty");
    deleteGrade(w.s, w.admin, g7.id);
    expect(w.s.grades.some((g) => g.id === g7.id)).toBe(false);
  });

  it("the sheet's grade column decides the grade of a class it creates", () => {
    const w = setup();
    const st: State = w.s;
    expect(resolveGrade(st, "6")).toBe(w.g6.id);
    expect(resolveGrade(st, "سنة خامسة")).toBe(w.g5.id);
    expect(resolveGrade(st, "99")).toBeNull();
  });

  it("servants of grade 5 see grade 5 only, servants of grade 6 see grade 6 only (also for classes added later)", () => {
    const w = setup();
    const acct = (name: string): Account => ({ id: name, username: name, passwordHash: "", role: "admin", childIds: [], staffTeamId: null, classIds: [], gradeIds: [], disabled: false, createdAt: "2026-10-01T00:00:00Z" });
    const s5 = acct("servant5");
    const s6 = acct("servant6");
    const both = acct("servant-both");
    w.s.accounts.push(s5, s6, both);
    setAdminAssignment(w.s, w.admin, { accountId: s5.id, staffTeamId: null, classIds: [], gradeIds: [w.g5.id] });
    const g = createStaffTeam(w.s, w.admin, { name: "خدام سادسة", classIds: [], gradeIds: [w.g6.id] });
    setAdminAssignment(w.s, w.admin, { accountId: s6.id, staffTeamId: g.id, classIds: [], gradeIds: [] });
    expect(isFullAdmin(w.s, s5)).toBe(false);
    expect(canAdminChild(w.s, s5, w.kids[0].id)).toBe(true);
    expect(canAdminChild(w.s, s5, w.kids6[0].id)).toBe(false);
    expect(canAdminChild(w.s, s6, w.kids6[0].id)).toBe(true);
    expect(canAdminChild(w.s, s6, w.kids[0].id)).toBe(false);
    // a class added to grade 6 later is covered automatically
    const later = addClass(w.s, w.admin, { name: "فصل جديد", gradeId: w.g6.id });
    expect(adminScope(w.s, s6)!.has(later.id)).toBe(true);
    expect(adminScope(w.s, s5)!.has(later.id)).toBe(false);
    // no assignment at all = every grade
    expect(adminScope(w.s, both)).toBeNull();
    expect(code(() => setAdminAssignment(w.s, w.admin, { accountId: s5.id, staffTeamId: null, classIds: [], gradeIds: ["nope"] }))).toBe("grade_not_found");
  });
});
