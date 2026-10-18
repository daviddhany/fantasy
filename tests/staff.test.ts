import { describe, expect, it } from "vitest";
import {
  DomainError,
  addClass,
  adminScope,
  canAdminChild,
  canManageChildIn,
  createStaffTeam,
  deleteClass,
  deleteStaffTeam,
  isFullAdmin,
  setAdminAssignment,
  updateStaffTeam,
  type Account,
  type State,
} from "@/lib/domain";
import { ctxAt, world } from "./fixtures";

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.code;
    throw e;
  }
  return null;
};

const acct = (role: Account["role"], over: Partial<Account> = {}): Account => ({
  id: `acc_${role}_${Math.random()}`, username: "x", passwordHash: "", role, childIds: [], staffTeamId: null, classIds: [], disabled: false, createdAt: "2026-10-01T00:00:00Z", ...over,
});

function setup() {
  const w = world();
  const [a, b] = w.state.classes;
  w.kids[0].classId = a.id;
  w.kids[1].classId = b.id;
  const admin = acct("admin");
  w.state.accounts.push(admin);
  return { ...w, a, b, adminAcc: admin };
}

describe("classes", () => {
  it("adds classes with unique names and letters; only empty ones can be deleted", () => {
    const { state, admin, kids, a } = setup();
    const n = state.classes.length;
    const c = addClass(state, admin, { name: "فصل مارجرجس" });
    expect(state.classes).toHaveLength(n + 1);
    expect(code(() => addClass(state, admin, { name: "فصل مارجرجس" }))).toBe("class_name_taken");
    expect(code(() => addClass(state, admin, { name: "ف" }))).toBe("class_name");
    expect(new Set(state.classes.map((x) => x.letter)).size).toBe(state.classes.length);
    expect(code(() => deleteClass(state, admin, a.id))).toBe("class_not_empty");
    expect(kids[0].classId).toBe(a.id);
    deleteClass(state, admin, c.id);
    expect(state.classes.some((x) => x.id === c.id)).toBe(false);
  });
});

describe("servant groups and class scope", () => {
  it("an admin with no group or class is a full admin", () => {
    const { state, adminAcc } = setup();
    expect(adminScope(state, adminAcc)).toBeNull();
    expect(isFullAdmin(state, adminAcc)).toBe(true);
  });

  it("scope = group classes + own classes; limits which children can be managed", () => {
    const { state, admin, kids, a, b, adminAcc } = setup();
    const g = createStaffTeam(state, admin, { name: "خدام أ", classIds: [a.id] });
    setAdminAssignment(state, admin, { accountId: adminAcc.id, staffTeamId: g.id, classIds: [] });
    expect([...adminScope(state, adminAcc)!]).toEqual([a.id]);
    expect(isFullAdmin(state, adminAcc)).toBe(false);
    expect(canAdminChild(state, adminAcc, kids[0].id)).toBe(true);
    expect(canAdminChild(state, adminAcc, kids[1].id)).toBe(false);
    expect(canManageChildIn(state, adminAcc, kids[1].id)).toBe(false);
    setAdminAssignment(state, admin, { accountId: adminAcc.id, staffTeamId: g.id, classIds: [b.id] });
    expect(canAdminChild(state, adminAcc, kids[1].id)).toBe(true);
    // changing the group's classes moves the scope with it
    updateStaffTeam(state, admin, { teamId: g.id, classIds: [] });
    expect([...adminScope(state, adminAcc)!]).toEqual([b.id]);
  });

  it("super admin sees everything, guardians and disabled admins nothing", () => {
    const { state, kids, adminAcc } = setup();
    const sup = acct("superadmin");
    expect(adminScope(state, sup)).toBeNull();
    expect(canAdminChild(state, sup, kids[0].id)).toBe(true);
    expect(canAdminChild(state, acct("guardian", { childIds: [kids[0].id] }), kids[0].id)).toBe(false);
    expect(canManageChildIn(state, acct("guardian", { childIds: [kids[0].id] }), kids[0].id)).toBe(true);
    adminAcc.disabled = true;
    expect(canAdminChild(state, adminAcc, kids[0].id)).toBe(false);
  });

  it("validates names, classes and assignment targets; deleting a group or class cleans references", () => {
    const { state, admin, a, adminAcc } = setup() as ReturnType<typeof setup> & { state: State };
    const g = createStaffTeam(state, admin, { name: "خدام أ", classIds: [a.id] });
    expect(code(() => createStaffTeam(state, admin, { name: "خدام أ", classIds: [] }))).toBe("staff_team_taken");
    expect(code(() => createStaffTeam(state, admin, { name: "x", classIds: [] }))).toBe("team_name");
    expect(code(() => createStaffTeam(state, admin, { name: "خدام ب", classIds: ["nope"] }))).toBe("class_not_found");
    expect(code(() => setAdminAssignment(state, admin, { accountId: adminAcc.id, staffTeamId: "nope", classIds: [] }))).toBe("staff_team_not_found");
    expect(code(() => setAdminAssignment(state, admin, { accountId: "nope", staffTeamId: null, classIds: [] }))).toBe("forbidden");
    setAdminAssignment(state, admin, { accountId: adminAcc.id, staffTeamId: g.id, classIds: [] });
    deleteStaffTeam(state, admin, g.id);
    expect(adminAcc.staffTeamId).toBeNull();
    expect(isFullAdmin(state, adminAcc)).toBe(true);
    const extra = addClass(state, admin, { name: "فصل جديد" });
    setAdminAssignment(state, admin, { accountId: adminAcc.id, staffTeamId: null, classIds: [extra.id] });
    deleteClass(state, admin, extra.id);
    expect(adminAcc.classIds).toEqual([]);
  });
});
