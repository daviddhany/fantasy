import { DomainError } from "./errors";
import { audit, uid } from "./helpers";
import type { ClassGroup, Ctx, StaffTeam, State } from "./types";

// Classes (الفصول) and servant groups (فرق الخدام). A group, or an individual admin, can be responsible for
// specific classes; such an admin only sees and edits the kids of those classes (see access.ts: adminScope).

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export function addClass(state: State, ctx: Ctx, p: { name: string }): ClassGroup {
  const name = p.name.trim();
  if (name.length < 2 || name.length > 30) throw new DomainError("class_name", "اسم الفصل لازم يكون من 2 لـ 30 حرف.");
  if (state.classes.some((c) => c.name === name)) throw new DomainError("class_name_taken", "اسم الفصل ده مستخدم.");
  const letter = [...LETTERS].find((l) => !state.classes.some((c) => c.letter === l));
  if (!letter) throw new DomainError("too_many_classes", "وصلت لأقصى عدد فصول (26).");
  const c: ClassGroup = { id: uid("class"), name, letter, position: Math.max(0, ...state.classes.map((x) => x.position)) + 1 };
  state.classes.push(c);
  audit(state, ctx, "class.add", "class", c.id, { name, letter });
  return c;
}

/** Only an empty class can be removed (kids keep their history, so move them first). */
export function deleteClass(state: State, ctx: Ctx, classId: string) {
  const c = state.classes.find((x) => x.id === classId);
  if (!c) throw new DomainError("class_not_found", "الفصل ده مش موجود.");
  if (state.children.some((k) => k.classId === classId)) throw new DomainError("class_not_empty", "الفصل فيه أولاد. انقلهم لفصل تاني الأول.");
  state.classes = state.classes.filter((x) => x.id !== classId);
  for (const g of state.staffTeams) g.classIds = g.classIds.filter((id) => id !== classId);
  for (const a of state.accounts) a.classIds = a.classIds.filter((id) => id !== classId);
  audit(state, ctx, "class.delete", "class", classId, { name: c.name });
}

const knownClasses = (state: State, ids: string[]) => {
  const uniq = [...new Set(ids)];
  if (uniq.some((id) => !state.classes.some((c) => c.id === id))) throw new DomainError("class_not_found", "الفصل ده مش موجود.");
  return uniq;
};

export function createStaffTeam(state: State, ctx: Ctx, p: { name: string; classIds: string[] }): StaffTeam {
  const name = p.name.trim();
  if (name.length < 2 || name.length > 40) throw new DomainError("team_name", "اسم مجموعة الخدام لازم يكون من 2 لـ 40 حرف.");
  if (state.staffTeams.some((g) => g.name === name)) throw new DomainError("staff_team_taken", "اسم المجموعة ده مستخدم.");
  const g: StaffTeam = { id: uid("staff"), name, classIds: knownClasses(state, p.classIds) };
  state.staffTeams.push(g);
  audit(state, ctx, "staff_team.create", "staff_team", g.id, { name, classes: g.classIds.length });
  return g;
}

export function updateStaffTeam(state: State, ctx: Ctx, p: { teamId: string; name?: string; classIds?: string[] }) {
  const g = state.staffTeams.find((x) => x.id === p.teamId);
  if (!g) throw new DomainError("staff_team_not_found", "المجموعة دي مش موجودة.");
  if (p.name !== undefined) {
    const name = p.name.trim();
    if (name.length < 2 || name.length > 40) throw new DomainError("team_name", "اسم مجموعة الخدام لازم يكون من 2 لـ 40 حرف.");
    if (state.staffTeams.some((x) => x.id !== g.id && x.name === name)) throw new DomainError("staff_team_taken", "اسم المجموعة ده مستخدم.");
    g.name = name;
  }
  if (p.classIds) g.classIds = knownClasses(state, p.classIds);
  audit(state, ctx, "staff_team.update", "staff_team", g.id, { name: g.name, classes: g.classIds.length });
}

export function deleteStaffTeam(state: State, ctx: Ctx, teamId: string) {
  const g = state.staffTeams.find((x) => x.id === teamId);
  if (!g) throw new DomainError("staff_team_not_found", "المجموعة دي مش موجودة.");
  state.staffTeams = state.staffTeams.filter((x) => x.id !== teamId);
  for (const a of state.accounts) if (a.staffTeamId === teamId) a.staffTeamId = null;
  audit(state, ctx, "staff_team.delete", "staff_team", teamId, { name: g.name });
}

/** Puts an admin in a group and/or makes them responsible for classes. Empty = all classes. */
export function setAdminAssignment(state: State, ctx: Ctx, p: { accountId: string; staffTeamId: string | null; classIds: string[] }) {
  const a = state.accounts.find((x) => x.id === p.accountId);
  if (!a || a.role !== "admin") throw new DomainError("forbidden", "مش ممكن تعدّل الحساب ده.");
  if (p.staffTeamId && !state.staffTeams.some((g) => g.id === p.staffTeamId)) throw new DomainError("staff_team_not_found", "المجموعة دي مش موجودة.");
  a.staffTeamId = p.staffTeamId;
  a.classIds = knownClasses(state, p.classIds);
  audit(state, ctx, "admin.assign", "account", a.id, { team: p.staffTeamId, classes: a.classIds.length });
}

/** Removes an admin account from the league (never a super admin). Records they created stay. */
export function deleteAdmin(state: State, ctx: Ctx, accountId: string) {
  const a = state.accounts.find((x) => x.id === accountId);
  if (!a || a.role !== "admin") throw new DomainError("forbidden", "مش ممكن تمسح الحساب ده.");
  state.accounts = state.accounts.filter((x) => x.id !== accountId);
  audit(state, ctx, "admin.delete", "account", accountId, { username: a.username });
}
