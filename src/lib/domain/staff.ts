import { DomainError } from "./errors";
import { audit, uid } from "./helpers";
import type { ClassGroup, Ctx, Grade, StaffTeam, State } from "./types";

// Classes (الفصول) and servant groups (فرق الخدام). A group, or an individual admin, can be responsible for
// specific classes; such an admin only sees and edits the kids of those classes (see access.ts: adminScope).

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

// ------------------------------------------------------------------ grades (school years)

export function addGrade(state: State, ctx: Ctx, p: { name: string; level: number }): Grade {
  const name = p.name.trim();
  if (name.length < 2 || name.length > 30) throw new DomainError("grade_name", "اسم السنة لازم يكون من 2 لـ 30 حرف.");
  if (!Number.isInteger(p.level) || p.level < 1 || p.level > 12) throw new DomainError("grade_level", "رقم السنة من 1 لـ 12.");
  if (state.grades.some((g) => g.name === name)) throw new DomainError("grade_name_taken", "اسم السنة ده مستخدم.");
  if (state.grades.some((g) => g.level === p.level)) throw new DomainError("grade_level_taken", "رقم السنة ده مستخدم.");
  const g: Grade = { id: uid("grade"), name, level: p.level, position: Math.max(0, ...state.grades.map((x) => x.position)) + 1 };
  state.grades.push(g);
  audit(state, ctx, "grade.add", "grade", g.id, { name, level: p.level });
  return g;
}

export function renameGrade(state: State, ctx: Ctx, gradeId: string, nameRaw: string) {
  const g = state.grades.find((x) => x.id === gradeId);
  if (!g) throw new DomainError("grade_not_found", "السنة دي مش موجودة.");
  const name = nameRaw.trim();
  if (name.length < 2 || name.length > 30) throw new DomainError("grade_name", "اسم السنة لازم يكون من 2 لـ 30 حرف.");
  if (state.grades.some((x) => x.id !== gradeId && x.name === name)) throw new DomainError("grade_name_taken", "اسم السنة ده مستخدم.");
  g.name = name;
  audit(state, ctx, "grade.rename", "grade", g.id, { name });
}

/** A grade can only be removed when no class belongs to it. */
export function deleteGrade(state: State, ctx: Ctx, gradeId: string) {
  const g = state.grades.find((x) => x.id === gradeId);
  if (!g) throw new DomainError("grade_not_found", "السنة دي مش موجودة.");
  if (state.classes.some((c) => c.gradeId === gradeId)) throw new DomainError("grade_not_empty", "السنة فيها فصول. انقلها لسنة تانية أو امسحها الأول.");
  if (state.grades.length <= 1) throw new DomainError("grade_last", "لازم تفضل سنة واحدة على الأقل.");
  state.grades = state.grades.filter((x) => x.id !== gradeId);
  for (const t of state.staffTeams) t.gradeIds = (t.gradeIds ?? []).filter((id) => id !== gradeId);
  for (const a of state.accounts) a.gradeIds = (a.gradeIds ?? []).filter((id) => id !== gradeId);
  audit(state, ctx, "grade.delete", "grade", gradeId, { name: g.name });
}

/**
 * Moves a class to another grade. Refused while any of its children play: their squads (and the squads of others
 * that contain them) would suddenly mix two grades. Reset the competition first.
 */
export function setClassGrade(state: State, ctx: Ctx, classId: string, gradeId: string) {
  const c = state.classes.find((x) => x.id === classId);
  if (!c) throw new DomainError("class_not_found", "الفصل ده مش موجود.");
  if (!state.grades.some((g) => g.id === gradeId)) throw new DomainError("grade_not_found", "السنة دي مش موجودة.");
  if (c.gradeId === gradeId) return;
  const ids = new Set(state.children.filter((k) => k.classId === classId).map((k) => k.id));
  const inSquad = (sq: { starters: string[]; subs: string[] } | null) => !!sq && [...sq.starters, ...sq.subs].some((x) => ids.has(x));
  if (state.teams.some((t) => !t.archived && (ids.has(t.managerChildId) || inSquad(t.squad) || inSquad(t.tempSquad) || inSquad(t.draft))))
    throw new DomainError("class_has_teams", "فيه فرق شغالة في الفصل ده. صفّر المسابقة الأول قبل ما تنقله لسنة تانية.");
  c.gradeId = gradeId;
  audit(state, ctx, "class.grade", "class", classId, { gradeId });
}

/** The grade a child plays in (through the class); null for servants and children without a class. */
export function gradeIdOfChild(state: State, childId: string): string | null {
  const c = state.children.find((x) => x.id === childId);
  if (!c || c.isServant) return null;
  return state.classes.find((k) => k.id === c.classId)?.gradeId ?? null;
}

/** "5", "6", "سنة خامسة"... as typed in a sheet; null if it is not a grade we know. */
export function resolveGrade(state: State, text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const byName = state.grades.find((g) => g.name === t);
  if (byName) return byName.id;
  const n = Number(t.replace(/[^0-9]/g, ""));
  return Number.isInteger(n) && n > 0 ? state.grades.find((g) => g.level === n)?.id ?? null : null;
}

export function addClass(state: State, ctx: Ctx, p: { name: string; gradeId?: string | null }): ClassGroup {
  const gradeId = p.gradeId ?? state.grades[0]?.id;
  if (!gradeId || !state.grades.some((g) => g.id === gradeId)) throw new DomainError("grade_not_found", "السنة دي مش موجودة.");
  const name = p.name.trim();
  if (name.length < 2 || name.length > 30) throw new DomainError("class_name", "اسم الفصل لازم يكون من 2 لـ 30 حرف.");
  if (state.classes.some((c) => c.name === name)) throw new DomainError("class_name_taken", "اسم الفصل ده مستخدم.");
  const letter = [...LETTERS].find((l) => !state.classes.some((c) => c.letter === l));
  if (!letter) throw new DomainError("too_many_classes", "وصلت لأقصى عدد فصول (26).");
  const c: ClassGroup = { id: uid("class"), name, gradeId, letter, position: Math.max(0, ...state.classes.map((x) => x.position)) + 1 };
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

const knownGrades = (state: State, ids: string[] | undefined) => {
  const uniq = [...new Set(ids ?? [])];
  if (uniq.some((id) => !state.grades.some((g) => g.id === id))) throw new DomainError("grade_not_found", "السنة دي مش موجودة.");
  return uniq;
};

export function createStaffTeam(state: State, ctx: Ctx, p: { name: string; classIds: string[]; gradeIds?: string[] }): StaffTeam {
  const name = p.name.trim();
  if (name.length < 2 || name.length > 40) throw new DomainError("team_name", "اسم مجموعة الخدام لازم يكون من 2 لـ 40 حرف.");
  if (state.staffTeams.some((g) => g.name === name)) throw new DomainError("staff_team_taken", "اسم المجموعة ده مستخدم.");
  const g: StaffTeam = { id: uid("staff"), name, classIds: knownClasses(state, p.classIds), gradeIds: knownGrades(state, p.gradeIds) };
  state.staffTeams.push(g);
  audit(state, ctx, "staff_team.create", "staff_team", g.id, { name, classes: g.classIds.length });
  return g;
}

export function updateStaffTeam(state: State, ctx: Ctx, p: { teamId: string; name?: string; classIds?: string[]; gradeIds?: string[] }) {
  const g = state.staffTeams.find((x) => x.id === p.teamId);
  if (!g) throw new DomainError("staff_team_not_found", "المجموعة دي مش موجودة.");
  if (p.name !== undefined) {
    const name = p.name.trim();
    if (name.length < 2 || name.length > 40) throw new DomainError("team_name", "اسم مجموعة الخدام لازم يكون من 2 لـ 40 حرف.");
    if (state.staffTeams.some((x) => x.id !== g.id && x.name === name)) throw new DomainError("staff_team_taken", "اسم المجموعة ده مستخدم.");
    g.name = name;
  }
  if (p.classIds) g.classIds = knownClasses(state, p.classIds);
  if (p.gradeIds) g.gradeIds = knownGrades(state, p.gradeIds);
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
export function setAdminAssignment(state: State, ctx: Ctx, p: { accountId: string; staffTeamId: string | null; classIds: string[]; gradeIds?: string[] }) {
  const a = state.accounts.find((x) => x.id === p.accountId);
  if (!a || a.role !== "admin") throw new DomainError("forbidden", "مش ممكن تعدّل الحساب ده.");
  if (p.staffTeamId && !state.staffTeams.some((g) => g.id === p.staffTeamId)) throw new DomainError("staff_team_not_found", "المجموعة دي مش موجودة.");
  a.staffTeamId = p.staffTeamId;
  a.classIds = knownClasses(state, p.classIds);
  a.gradeIds = knownGrades(state, p.gradeIds);
  audit(state, ctx, "admin.assign", "account", a.id, { team: p.staffTeamId, classes: a.classIds.length });
}

/** Removes an admin account from the league (never a super admin). Records they created stay. */
export function deleteAdmin(state: State, ctx: Ctx, accountId: string) {
  const a = state.accounts.find((x) => x.id === accountId);
  if (!a || a.role !== "admin") throw new DomainError("forbidden", "مش ممكن تمسح الحساب ده.");
  state.accounts = state.accounts.filter((x) => x.id !== accountId);
  audit(state, ctx, "admin.delete", "account", accountId, { username: a.username });
}
