import { randomUUID } from "node:crypto";
import { DomainError } from "./errors";
import type {
  Child,
  ChipActivation,
  ChipType,
  Ctx,
  FantasyTeam,
  Round,
  SquadState,
  State,
} from "./types";

/** Ids are plain UUIDs so they map 1:1 onto Postgres uuid columns. The prefix is only documentation. */
export const uid = (_prefix?: string) => randomUUID();

export function audit(
  state: State,
  ctx: Ctx,
  action: string,
  entity: string,
  entityId: string | null,
  details: Record<string, unknown> = {},
  reason: string | null = null,
) {
  state.audit.push({
    id: uid("aud"),
    at: ctx.now.toISOString(),
    actorAccountId: ctx.actorAccountId,
    action,
    entity,
    entityId,
    reason,
    details,
  });
}

/** Runs `fn` once per key; repeats return the stored result (duplicate-submit protection). */
export function idempotent<T>(state: State, key: string | undefined, fn: () => T): T {
  if (!key) return fn();
  if (key in state.idempotency) return state.idempotency[key] as T;
  const result = fn();
  state.idempotency[key] = result;
  const keys = Object.keys(state.idempotency);
  if (keys.length > 2000) for (const k of keys.slice(0, 500)) delete state.idempotency[k];
  return result;
}

export const clone = <T>(v: T): T => structuredClone(v);

export function playersMap(state: State): Map<string, Child> {
  return new Map(state.children.map((c) => [c.id, c]));
}

export function mustTeam(state: State, id: string): FantasyTeam {
  const t = state.teams.find((x) => x.id === id && !x.archived);
  if (!t) throw new DomainError("team_not_found", "الفريق ده مش موجود.");
  return t;
}

export function mustRound(state: State, id: string): Round {
  const r = state.rounds.find((x) => x.id === id);
  if (!r) throw new DomainError("round_not_found", "الجولة دي مش موجودة.");
  return r;
}

export function sortedRounds(state: State): Round[] {
  return [...state.rounds].sort((a, b) => a.number - b.number);
}

/** The round teams may currently edit: open and strictly before its deadline. */
export function editableRound(state: State, now: Date): Round | null {
  return sortedRounds(state).find((r) => r.status === "open" && now.getTime() < new Date(r.deadlineAt).getTime()) ?? null;
}

export function currentRound(state: State, now: Date): Round | null {
  const rs = sortedRounds(state);
  return editableRound(state, now) ?? rs.find((r) => r.status === "open") ?? [...rs].reverse().find((r) => r.status !== "upcoming") ?? rs[0] ?? null;
}

export function activeChip(state: State, teamId: string, roundId: string): ChipActivation | null {
  return state.chipActivations.find((a) => a.teamId === teamId && a.roundId === roundId && a.status === "active") ?? null;
}

export function workingSquad(team: FantasyTeam, chip: ChipType | null): SquadState | null {
  return chip === "FH" ? team.tempSquad ?? team.squad : team.squad;
}

export function seasonStarted(state: State): boolean {
  return state.rounds.some((r) => r.status === "locked" || r.status === "finalized");
}

export function requireReason(reason: string | undefined): string {
  const r = (reason ?? "").trim();
  if (r.length < 3) throw new DomainError("reason_required", "لازم تكتب سبب واضح (3 حروف على الأقل).");
  return r;
}

/** Ordinary-scope confirmed transfers made by a team in a round. */
export function countedTransfers(state: State, teamId: string, roundId: string): number {
  return state.transfers.filter(
    (t) => t.teamId === teamId && t.roundId === roundId && t.scope === "permanent" && t.status === "confirmed",
  ).length;
}
