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
