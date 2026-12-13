import { DomainError } from "./errors";
import { activeChip, audit, clone, countedTransfers, mustRound, requireReason, sortedRounds, uid, workingSquad } from "./helpers";
import { deductionFor, nextAllowance } from "./squad";
import { generateOccurrences, suggestRounds } from "./admin";
import { addDaysLocal, cairoLocalToIso } from "./time";
import { scoreTeam } from "./scoring";
import type { Ctx, PlayerRoundResult, Round, State, TeamRoundResult } from "./types";

export function createRound(
  state: State,
  ctx: Ctx,
  p: { name: string; startsAt: string; endsAt: string; deadlineAt: string },
): Round {
  const t = (s: string) => new Date(s).getTime();
  if (![p.startsAt, p.endsAt, p.deadlineAt].every((s) => Number.isFinite(t(s))))
    throw new DomainError("bad_date", "التاريخ غير صحيح.");
  if (t(p.endsAt) < t(p.startsAt)) throw new DomainError("bad_dates", "نهاية الجولة قبل بدايتها.");
  if (t(p.deadlineAt) > t(p.endsAt)) throw new DomainError("bad_deadline", "الموعد النهائي لازم يكون قبل نهاية الجولة.");
  const number = Math.max(0, ...state.rounds.map((r) => r.number)) + 1;
  const round: Round = {
    id: uid("round"),
    number,
    name: p.name.trim() || `الجولة ${number}`,
    startsAt: new Date(p.startsAt).toISOString(),
    endsAt: new Date(p.endsAt).toISOString(),
    deadlineAt: new Date(p.deadlineAt).toISOString(),
    status: "upcoming",
    lockedAt: null,
    finalizedAt: null,
    cardTemplateVersion: null,
    playerPrice: null,
  };
  state.rounds.push(round);
  audit(state, ctx, "round.create", "round", round.id, { number });
  return round;
}

export function updateRound(
  state: State,
  ctx: Ctx,
  p: { roundId: string; name?: string; startsAt?: string; endsAt?: string; deadlineAt?: string },
) {
  const r = mustRound(state, p.roundId);
  if (r.status === "locked" || r.status === "finalized") throw new DomainError("round_locked", "الجولة اتقفلت، مش ممكن تتعدّل.");
  if (p.name !== undefined) r.name = p.name.trim() || r.name;
  if (p.startsAt) r.startsAt = new Date(p.startsAt).toISOString();
  if (p.endsAt) r.endsAt = new Date(p.endsAt).toISOString();
  if (p.deadlineAt) r.deadlineAt = new Date(p.deadlineAt).toISOString();
  if (new Date(r.deadlineAt) > new Date(r.endsAt)) throw new DomainError("bad_deadline", "الموعد النهائي لازم يكون قبل نهاية الجولة.");
  audit(state, ctx, "round.update", "round", r.id, { ...p });
}

export function openRound(state: State, ctx: Ctx, roundId: string) {
  const r = mustRound(state, roundId);
  if (r.status === "open") return;
  if (r.status !== "upcoming") throw new DomainError("round_state", "الجولة دي مش ممكن تتفتح تاني.");
  if (state.rounds.some((x) => x.status === "open")) throw new DomainError("round_open_exists", "فيه جولة مفتوحة بالفعل.");
  r.status = "open";
  audit(state, ctx, "round.open", "round", r.id);
}

export interface LockResult {
  roundId: string;
  alreadyLocked: boolean;
  snapshots: number;
  ineligible: number;
}

/**
 * Idempotent. Locks every team's squad into an immutable snapshot, consumes active chips and
 * banks next round's free transfers. Safe to call repeatedly from a scheduled job.
 */
export function lockRound(state: State, ctx: Ctx, roundId: string, opts: { manual?: boolean } = {}): LockResult {
  const round = mustRound(state, roundId);
  if (round.status === "locked" || round.status === "finalized")
    return { roundId, alreadyLocked: true, snapshots: 0, ineligible: 0 };
  if (round.status !== "open") throw new DomainError("round_state", "الجولة لسه ما اتفتحتش.");
  if (!opts.manual && ctx.now.getTime() < new Date(round.deadlineAt).getTime())
    throw new DomainError("before_deadline", "لسه ما جاش الموعد النهائي.");

  const at = ctx.now.toISOString();
  let snapshots = 0;
  let ineligible = 0;
  for (const team of state.teams) {
    if (team.archived) continue;
    if (state.snapshots.some((s) => s.roundId === round.id && s.teamId === team.id)) continue;
    const act = activeChip(state, team.id, round.id);
    const chip = act?.chip ?? null;
    const squad = workingSquad(team, chip);
    const counted = countedTransfers(state, team.id, round.id);
    const d = deductionFor(counted, team.allowance, chip, state.season.extraTransferPenalty);
    const eligible = !!squad;
    state.snapshots.push({
      id: uid("snap"),
      roundId: round.id,
      teamId: team.id,
      eligible,
      ineligibleReason: eligible ? null : "no_complete_squad",
      squad: squad ? clone(squad) : null,
      chip: eligible ? chip : null,
      freeAvailable: team.allowance,
      transfersCounted: counted,
      deduction: eligible ? d.points : 0,
      playerPrice: state.season.playerPrice,
      cardTemplateVersion: state.season.cardTemplateVersion,
      lockedAt: at,
    });
    snapshots++;
    if (!eligible) {
      ineligible++;
      continue;
    }
    if (act) act.status = "consumed";
    if (chip === "FH") {
      // Permanent squad was never touched; drop the temporary one and release the backup.
      team.tempSquad = null;
      team.tempBank = null;
      const b = state.freeHitBackups.find((x) => x.teamId === team.id && x.roundId === round.id && x.status === "held");
      if (b) b.status = "restored";
    }
    team.allowance = nextAllowance(team.allowance, counted, chip, state.season);
    team.draft = null;
  }
  round.status = "locked";
  round.lockedAt = at;
  round.cardTemplateVersion = state.season.cardTemplateVersion;
  round.playerPrice = state.season.playerPrice;

  const next = sortedRounds(state).find((r) => r.status === "upcoming");
  // the next round opens when it starts (not before): between the deadline and the next start nobody edits squads.
  // A manual lock by an admin opens it right away.
  if (next && !state.rounds.some((r) => r.status === "open") && (opts.manual || ctx.now.getTime() >= new Date(next.startsAt).getTime())) next.status = "open";

  audit(state, ctx, opts.manual ? "round.lock.manual" : "round.lock", "round", round.id, { snapshots, ineligible });
  computeRound(state, round.id);
  return { roundId, alreadyLocked: false, snapshots, ineligible };
}

/** Locks every open round whose deadline has passed. Called lazily and by the cron route. */
export function lockDueRounds(state: State, ctx: Ctx): LockResult[] {
  const out: LockResult[] = [];
  for (const r of sortedRounds(state)) {
    if (r.status === "open" && ctx.now.getTime() >= new Date(r.deadlineAt).getTime()) out.push(lockRound(state, ctx, r.id));
  }
  return out;
}

/** A locked round is finalized automatically this long after it ends (time to enter late attendance). */
export const FINALIZE_GRACE_MS = 24 * 3600_000;

export interface AdvanceResult {
  locked: LockResult[];
  opened: string[];
  finalized: string[];
}

/** True when `advanceRounds` would change something (cheap check for read-only requests). */
export function roundsNeedAdvance(state: State, now: Date): boolean {
  const t = now.getTime();
  const rs = sortedRounds(state);
  if (rs.some((r) => r.status === "open" && t >= new Date(r.deadlineAt).getTime())) return true;
  if (rs.some((r) => r.status === "locked" && t >= new Date(r.endsAt).getTime() + FINALIZE_GRACE_MS)) return true;
  if (!rs.some((r) => r.status === "open")) {
    const next = rs.find((r) => r.status === "upcoming");
    if (next && t >= new Date(next.startsAt).getTime()) return true;
  }
  return false;
}

/**
 * Rounds run themselves, week after week: the next round opens when it starts, a round locks at its deadline
 * and is finalized once it has ended (plus a day for late attendance). Idempotent; called lazily on every request
 * and by the cron route, so nothing depends on an admin pressing buttons.
 */
export function advanceRounds(state: State, ctx: Ctx): AdvanceResult {
  const out: AdvanceResult = { locked: [], opened: [], finalized: [] };
  const t = ctx.now.getTime();
  for (let i = 0; i < 500; i++) {
    const locked = lockDueRounds(state, ctx);
    out.locked.push(...locked);
    let changed = locked.length > 0;
    if (!state.rounds.some((r) => r.status === "open")) {
      const next = sortedRounds(state).find((r) => r.status === "upcoming");
      if (next && t >= new Date(next.startsAt).getTime()) {
        openRound(state, ctx, next.id);
        out.opened.push(next.id);
        changed = true;
      }
    }
    if (!changed) break;
  }
  for (const r of sortedRounds(state)) {
    if (r.status === "locked" && t >= new Date(r.endsAt).getTime() + FINALIZE_GRACE_MS) {
      finalizeRound(state, ctx, r.id);
      out.finalized.push(r.id);
    }
  }
  return out;
}

/**
 * Deterministic and idempotent: replaces this round's computed results.
 * Player points = non-voided participation points + non-voided manual adjustments.
 * "Participated" = at least one non-voided record that counts as participation (adjustments never do).
 */
export function computeRound(state: State, roundId: string) {
  const round = mustRound(state, roundId);
  if (round.status === "upcoming" || round.status === "open") return;

  const occIds = new Set(state.occurrences.filter((o) => o.roundId === roundId).map((o) => o.id));
  const acc = new Map<string, { points: number; participated: boolean }>();
  for (const c of state.children) acc.set(c.id, { points: 0, participated: false });
  for (const rec of state.participation) {
    if (rec.voided || !occIds.has(rec.occurrenceId)) continue;
    const a = acc.get(rec.playerId);
    if (!a) continue;
    a.points += rec.points;
    if (rec.countsAsParticipation) a.participated = true;
  }
  for (const adj of state.adjustments) {
    if (adj.voided || adj.roundId !== roundId) continue;
    const a = acc.get(adj.playerId);
    if (a) a.points += adj.points;
  }

  state.playerResults = state.playerResults.filter((r) => r.roundId !== roundId);
  const pr: PlayerRoundResult[] = [...acc.entries()].map(([playerId, v]) => ({ roundId, playerId, points: v.points, participated: v.participated }));
  state.playerResults.push(...pr);

  state.teamResults = state.teamResults.filter((r) => r.roundId !== roundId);
  const get = (id: string) => acc.get(id) ?? { points: 0, participated: false };
  for (const snap of state.snapshots.filter((s) => s.roundId === roundId)) {
    let row: TeamRoundResult;
    if (!snap.eligible || !snap.squad) {
      row = { roundId, teamId: snap.teamId, eligible: false, starterPoints: 0, captainBonus: 0, benchPoints: 0, deduction: 0, total: 0, multiplier: 1, recipientId: null, recipientRole: null, chip: null };
    } else {
      const sc = scoreTeam(snap.squad, snap.chip, snap.deduction, get);
      row = { roundId, teamId: snap.teamId, eligible: true, ...sc, chip: snap.chip };
    }
    state.teamResults.push(row);
  }
}

/** The round that late squads can still be counted in: the latest one already locked or finalized. */
export function lastClosedRound(state: State): Round | null {
  return [...sortedRounds(state)].reverse().find((r) => r.status === "locked" || r.status === "finalized") ?? null;
}

/** Teams that got nothing in a closed round for lack of a squad, but have a complete one now. */
export function lateSquadTeams(state: State, roundId: string) {
  return state.teams.filter((t) => !t.archived && t.squad && !state.snapshots.some((s) => s.roundId === roundId && s.teamId === t.id && s.eligible));
}

/**
 * A deliberate exception a servant can make: count those teams in the closed round with the squad they have now
 * (no chip, no deduction). Snapshots are never edited: the empty one is replaced by a new one.
 */
export function includeLateSquads(state: State, ctx: Ctx, roundId: string): number {
  const round = mustRound(state, roundId);
  if (round.id !== lastClosedRound(state)?.id) throw new DomainError("round_state", "ده متاح لآخر جولة اتقفلت بس.");
  const teams = lateSquadTeams(state, roundId);
  if (!teams.length) return 0;
  const ids = new Set(teams.map((t) => t.id));
  state.snapshots = state.snapshots.filter((s) => !(s.roundId === roundId && ids.has(s.teamId)));
  for (const team of teams) {
    state.snapshots.push({
      id: uid("snap"),
      roundId,
      teamId: team.id,
      eligible: true,
      ineligibleReason: null,
      squad: clone(team.squad!),
      chip: null,
      freeAvailable: team.allowance,
      transfersCounted: 0,
      deduction: 0,
      playerPrice: round.playerPrice ?? state.season.playerPrice,
      cardTemplateVersion: round.cardTemplateVersion ?? state.season.cardTemplateVersion,
      lockedAt: ctx.now.toISOString(),
    });
  }
  computeRound(state, roundId);
  audit(state, ctx, "round.late_squads", "round", roundId, { teams: teams.map((t) => t.name) });
  return teams.length;
}

export function finalizeRound(state: State, ctx: Ctx, roundId: string) {
  const round = mustRound(state, roundId);
  if (round.status === "finalized") return;
  if (round.status !== "locked") throw new DomainError("round_state", "لازم الجولة تتقفل الأول قبل الاعتماد.");
  computeRound(state, roundId);
  round.status = "finalized";
  round.finalizedAt = ctx.now.toISOString();
  audit(state, ctx, "round.finalize", "round", round.id);
}

export function seasonTotals(state: State): Map<string, { total: number; rounds: number }> {
  const m = new Map<string, { total: number; rounds: number }>();
  for (const t of state.teams) if (!t.archived) m.set(t.id, { total: 0, rounds: 0 });
  for (const r of state.teamResults) {
    if (!r.eligible) continue;
    const e = m.get(r.teamId);
    if (e) {
      e.total += r.total;
      e.rounds++;
    }
  }
  return m;
}

export function diffTeamResults(before: TeamRoundResult[], after: TeamRoundResult[]) {
  const key = (r: TeamRoundResult) => `${r.roundId}:${r.teamId}`;
  const b = new Map(before.map((r) => [key(r), r]));
  const out: { teamId: string; roundId: string; before: number; after: number }[] = [];
  for (const r of after) {
    const old = b.get(key(r));
    if (!old || old.total !== r.total) out.push({ teamId: r.teamId, roundId: r.roundId, before: old?.total ?? 0, after: r.total });
  }
  return out;
}

/** Re-open a finalized round's numbers for correction. Requires an explicit reason; fully audited. */
export function recalcFinalized(state: State, ctx: Ctx, roundId: string, reason: string | undefined) {
  const why = requireReason(reason);
  const round = mustRound(state, roundId);
  if (round.status !== "finalized") throw new DomainError("round_state", "الجولة دي مش معتمدة.");
  const before = clone(state.teamResults);
  computeRound(state, roundId);
  audit(state, ctx, "round.recalculate", "round", roundId, { changed: diffTeamResults(before, state.teamResults).length }, why);
}

/**
 * Creates `count` consecutive rounds in one go. Servants type the first start date and the first deadline
 * (Cairo time); every next round is the same, `everyDays` later. Optionally creates the activity occurrences too.
 */
export function createRoundSeries(
  state: State,
  ctx: Ctx,
  p: { startLocal: string; deadlineLocal: string; count: number; everyDays: number; withOccurrences?: boolean },
): Round[] {
  if (!Number.isInteger(p.count) || p.count < 1 || p.count > 60) throw new DomainError("bad_count", "عدد الجولات من 1 لـ 60.");
  if (!Number.isInteger(p.everyDays) || p.everyDays < 1 || p.everyDays > 60) throw new DomainError("bad_interval", "الفرق بين الجولات من 1 لـ 60 يوم.");
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(p.startLocal) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(p.deadlineLocal)) throw new DomainError("bad_date", "التاريخ غير صحيح.");
  if (p.deadlineLocal < p.startLocal) throw new DomainError("bad_deadline", "الموعد النهائي لازم يكون بعد بداية الجولة.");
  const out: Round[] = [];
  for (let i = 0; i < p.count; i++) {
    const startsAt = cairoLocalToIso(addDaysLocal(p.startLocal, i * p.everyDays));
    const deadlineAt = cairoLocalToIso(addDaysLocal(p.deadlineLocal, i * p.everyDays));
    const nextStart = cairoLocalToIso(addDaysLocal(p.startLocal, (i + 1) * p.everyDays));
    // the round ends just before the next one starts, but never before its own deadline
    const endsAt = new Date(Math.max(new Date(nextStart).getTime() - 60_000, new Date(deadlineAt).getTime())).toISOString();
    out.push(createRound(state, ctx, { name: "", startsAt, endsAt, deadlineAt }));
  }
  if (p.withOccurrences) {
    for (const a of state.activities.filter((x) => x.status === "active")) {
      const rounds = suggestRounds(a.recurrence, state.rounds).filter((r) => out.some((o) => o.id === r.id));
      generateOccurrences(state, ctx, a.id, rounds.map((r) => r.id));
    }
  }
  audit(state, ctx, "round.series", "round", out[0].id, { count: out.length, everyDays: p.everyDays });
  return out;
}
