import { DomainError } from "./errors";
import { audit } from "./helpers";
import type { Ctx, State } from "./types";

/**
 * Starts a brand-new competition: removes every round, occurrence, attendance record, adjustment, transfer,
 * chip and score. Kids, classes, logins, photos, activities and settings stay. Prices go back to the base price
 * because they are derived from finalized points. With `deleteTeams` the squads are removed too; otherwise teams
 * keep their name and badge but start empty again (full budget, fresh free transfers).
 */
export function resetCompetition(state: State, ctx: Ctx, opts: { deleteTeams?: boolean } = {}) {
  const counts = { rounds: state.rounds.length, records: state.participation.length, teams: state.teams.length };
  state.rounds = [];
  state.occurrences = [];
  state.participation = [];
  state.adjustments = [];
  state.transfers = [];
  state.chipActivations = [];
  state.freeHitBackups = [];
  state.snapshots = [];
  state.playerResults = [];
  state.teamResults = [];
  state.idempotency = {};
  if (opts.deleteTeams) state.teams = [];
  else
    for (const t of state.teams) {
      t.squad = null;
      t.tempSquad = null;
      t.draft = null;
      t.allowance = state.season.freeTransfersPerRound;
      t.bank = state.season.budget;
      t.tempBank = null;
    }
  audit(state, ctx, "season.reset", "season", state.season.id, { ...counts, deleteTeams: !!opts.deleteTeams });
}

/**
 * Removes a team and everything that hangs off it (squad, transfers, chips, round snapshots and scores).
 * The child keeps the profile and can create a new team. Past standings of that team disappear with it.
 */
export function deleteTeam(state: State, ctx: Ctx, teamId: string) {
  const team = state.teams.find((t) => t.id === teamId);
  if (!team) throw new DomainError("team_not_found", "الفريق ده مش موجود.");
  state.teams = state.teams.filter((t) => t.id !== teamId);
  state.transfers = state.transfers.filter((x) => x.teamId !== teamId);
  state.chipActivations = state.chipActivations.filter((x) => x.teamId !== teamId);
  state.freeHitBackups = state.freeHitBackups.filter((x) => x.teamId !== teamId);
  state.snapshots = state.snapshots.filter((x) => x.teamId !== teamId);
  state.teamResults = state.teamResults.filter((x) => x.teamId !== teamId);
  audit(state, ctx, "team.delete", "team", teamId, { name: team.name });
}

export interface DeleteChildrenResult {
  deleted: string[];
  blocked: { id: string; name: string; reason: string }[];
  /** logins to remove from the login provider, and photo files to remove from storage */
  accountIds: string[];
  photoPaths: string[];
}

/**
 * Deletes children that have no history. A child with attendance, points, a scored team or a place in somebody's
 * squad is blocked (archive instead, or "reset the competition" first, which clears that history).
 * Their own empty team, invitations, login and photos go with them.
 */
export function deleteChildren(state: State, ctx: Ctx, childIds: string[]): DeleteChildrenResult {
  const out: DeleteChildrenResult = { deleted: [], blocked: [], accountIds: [], photoPaths: [] };
  const inSquad = (sq: { starters: string[]; subs: string[] } | null | undefined, id: string) => !!sq && (sq.starters.includes(id) || sq.subs.includes(id));
  for (const id of new Set(childIds)) {
    const c = state.children.find((x) => x.id === id);
    if (!c) continue;
    const own = state.teams.find((t) => t.managerChildId === id);
    const reason = (() => {
      if (state.participation.some((p) => p.playerId === id) || state.adjustments.some((a) => a.playerId === id)) return "عنده حضور أو نقط مسجلة.";
      if (state.playerResults.some((r) => r.playerId === id && (r.points !== 0 || r.participated))) return "عنده نقط في جولات.";
      if (own && (state.snapshots.some((s) => s.teamId === own.id) || state.teamResults.some((r) => r.teamId === own.id))) return "فريقه اتحسب في جولات.";
      if (state.teams.some((t) => t.managerChildId !== id && (inSquad(t.squad, id) || inSquad(t.tempSquad, id) || inSquad(t.draft, id)))) return "موجود في تشكيلة فريق تاني.";
      if (state.snapshots.some((s) => s.teamId !== own?.id && inSquad(s.squad, id))) return "كان في تشكيلة فريق في جولة.";
      if (state.transfers.some((t) => t.outId === id || t.inId === id) || state.freeHitBackups.some((b) => inSquad(b.squad, id))) return "ليه تحويلات مسجلة.";
      return null;
    })();
    if (reason) {
      out.blocked.push({ id, name: c.displayName, reason });
      continue;
    }
    if (own) {
      state.teams = state.teams.filter((t) => t.id !== own.id);
      state.chipActivations = state.chipActivations.filter((x) => x.teamId !== own.id);
      state.freeHitBackups = state.freeHitBackups.filter((x) => x.teamId !== own.id);
    }
    state.playerResults = state.playerResults.filter((r) => r.playerId !== id);
    state.invites = state.invites.filter((i) => i.childId !== id);
    for (const a of state.accounts.filter((x) => x.role === "guardian" && x.childIds.includes(id))) {
      a.childIds = a.childIds.filter((x) => x !== id);
      if (a.childIds.length === 0) out.accountIds.push(a.id);
    }
    state.accounts = state.accounts.filter((a) => !out.accountIds.includes(a.id));
    out.photoPaths.push(...[c.photo.approvedPath, c.photo.pendingPath].filter((x): x is string => !!x));
    state.children = state.children.filter((x) => x.id !== id);
    out.deleted.push(id);
  }
  if (out.deleted.length) audit(state, ctx, "children.delete", "league", state.league.id, { count: out.deleted.length, blocked: out.blocked.length });
  return out;
}
