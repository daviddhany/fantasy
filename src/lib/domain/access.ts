import type { Account, State } from "./types";

// Server-side authorization rules. The Postgres RLS policies in supabase/migrations mirror these.

export const isAdmin = (a: Account | null | undefined): boolean => !!a && !a.disabled && (a.role === "admin" || a.role === "superadmin");
/** Only the super admin may create, disable or reset other admins. */
export const isSuperAdmin = (a: Account | null | undefined): boolean => !!a && !a.disabled && a.role === "superadmin";

/** A guardian account may act only for child profiles explicitly linked to it. */
export function canManageChild(a: Account | null | undefined, childId: string): boolean {
  if (!a || a.disabled) return false;
  return isAdmin(a) || a.childIds.includes(childId);
}

export function canManageTeam(state: State, a: Account | null | undefined, teamId: string): boolean {
  const team = state.teams.find((t) => t.id === teamId);
  if (!team || !a || a.disabled) return false;
  return a.childIds.includes(team.managerChildId) || canAdminChild(state, a, team.managerChildId);
}

/** Only admins may read per-activity attendance / participation rows. */
export function canReadParticipation(a: Account | null | undefined): boolean {
  return isAdmin(a);
}

/**
 * Classes an admin may manage. `null` = every class (the super admin, or an admin that is neither in a
 * servant group nor assigned to specific classes). An admin with a scope is a "class servant".
 */
export function adminScope(state: State, a: Account | null | undefined): Set<string> | null {
  if (!a || a.disabled) return new Set();
  if (a.role === "superadmin") return null;
  if (a.role !== "admin") return new Set();
  const team = state.staffTeams.find((t) => t.id === a.staffTeamId);
  const ids = new Set([...(team?.classIds ?? []), ...a.classIds]);
  return ids.size ? ids : null;
}

/** Global settings (season, rounds, activities, sheets, exports, classes) need an admin without a class scope. */
export const isFullAdmin = (state: State, a: Account | null | undefined): boolean => isAdmin(a) && adminScope(state, a) === null;

export function canAdminChild(state: State, a: Account | null | undefined, childId: string): boolean {
  if (!isAdmin(a)) return false;
  const scope = adminScope(state, a);
  if (scope === null) return true;
  const c = state.children.find((x) => x.id === childId);
  return !!c?.classId && scope.has(c.classId);
}

/** Guardian: only linked children. Admin: every child in their classes. */
export function canManageChildIn(state: State, a: Account | null | undefined, childId: string): boolean {
  if (!a || a.disabled) return false;
  return a.role === "guardian" ? a.childIds.includes(childId) : canAdminChild(state, a, childId);
}
