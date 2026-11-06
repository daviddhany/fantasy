import { DomainError, type Issue } from "./errors";
import {
  activeChip,
  audit,
  clone,
  countedTransfers,
  editableRound,
  idempotent,
  mustTeam,
  playersMap,
  uid,
  workingSquad,
} from "./helpers";
import { CHIP_NAMES_AR } from "./settings";
import { gradeIdOfChild } from "./staff";
import { deductionFor, isTransferExempt, planTransfers, squadIds, validateSquad, type TransferPlan } from "./squad";
import { playerPrices } from "./pricing";
import type { ChipType, Ctx, FantasyTeam, Round, SquadState, State } from "./types";

export const TEAM_BADGES = ["lion", "eagle", "star", "shield", "flame", "crown", "bolt", "cross"] as const;

export function createTeam(state: State, ctx: Ctx, p: { managerChildId: string; name: string; badge: string }): FantasyTeam {
  const name = p.name.trim();
  if (name.length < 2 || name.length > 24) throw new DomainError("team_name", "اسم الفريق لازم يكون من 2 لـ 24 حرف.");
  if (!(TEAM_BADGES as readonly string[]).includes(p.badge)) throw new DomainError("badge", "الشعار ده مش موجود.");
  const child = state.children.find((c) => c.id === p.managerChildId && !c.archived);
  if (!child) throw new DomainError("child_not_found", "البروفايل ده مش موجود.");
  if (state.teams.some((t) => t.managerChildId === p.managerChildId && !t.archived))
    throw new DomainError("team_exists", "عندك فريق بالفعل.");
  if (state.teams.some((t) => !t.archived && t.name.toLowerCase() === name.toLowerCase()))
    throw new DomainError("team_name_taken", "اسم الفريق ده مستخدم، اختار اسم تاني.");
  // the servants share ONE team (made of servants), they do not get one each
  if (child.isServant && state.teams.some((t) => !t.archived && state.children.find((c) => c.id === t.managerChildId)?.isServant))
    throw new DomainError("servants_team_exists", "فيه فريق واحد بس للخدام وهو موجود بالفعل.");
  const team: FantasyTeam = {
    id: uid("team"),
    name,
    badge: p.badge,
    managerChildId: p.managerChildId,
    squad: null,
    tempSquad: null,
    draft: null,
    allowance: state.season.freeTransfersPerRound,
    bank: state.season.budget,
    tempBank: null,
    archived: false,
    createdAt: ctx.now.toISOString(),
  };
  state.teams.push(team);
  audit(state, ctx, "team.create", "team", team.id, { name });
  return team;
}

export function updateTeamIdentity(state: State, ctx: Ctx, p: { teamId: string; name: string; badge: string }) {
  const team = mustTeam(state, p.teamId);
  const name = p.name.trim();
  if (name.length < 2 || name.length > 24) throw new DomainError("team_name", "اسم الفريق لازم يكون من 2 لـ 24 حرف.");
  if (!(TEAM_BADGES as readonly string[]).includes(p.badge)) throw new DomainError("badge", "الشعار ده مش موجود.");
  if (state.teams.some((t) => t.id !== team.id && !t.archived && t.name.toLowerCase() === name.toLowerCase()))
    throw new DomainError("team_name_taken", "اسم الفريق ده مستخدم، اختار اسم تاني.");
  team.name = name;
  team.badge = p.badge;
  audit(state, ctx, "team.update", "team", team.id, { name });
}

function assertCanEdit(state: State, ctx: Ctx, team: FantasyTeam): Round | null {
  const round = editableRound(state, ctx.now);
  if (round) return round;
  // Late registration: a team with no squad yet may build its first squad after a deadline.
  // It is free and only counts from the next round to open.
  if (!team.squad && state.season.lateRegistration) return null;
  throw new DomainError("deadline_passed", "الموعد النهائي خلص، مش ممكن تعدّل دلوقتي.");
}

export interface SquadAnalysis {
  issues: Issue[];
  plan: TransferPlan;
  chip: ChipType | null;
  roundId: string | null;
  freeAvailable: number;
  countedBefore: number;
  countedAfter: number;
  freeUsedNow: number;
  extraNow: number;
  deductionBefore: number;
  deductionAfter: number;
  deductionNow: number;
  exempt: boolean;
  scope: "permanent" | "freehit";
}

export function analyseSquadChange(state: State, ctx: Ctx, teamId: string, next: SquadState): SquadAnalysis {
  const team = mustTeam(state, teamId);
  const round = assertCanEdit(state, ctx, team);
  const chip = round ? activeChip(state, team.id, round.id)?.chip ?? null : null;
  const base = workingSquad(team, chip);
  const prev = squadIds(base);
  const s = state.season;
  const players = playersMap(state);
  const prices = playerPrices(state);
  const bankBefore = chip === "FH" ? team.tempBank ?? team.bank : team.bank;
  const plan = planTransfers(prev, squadIds(next), (id) => prices.get(id) ?? s.playerPrice, bankBefore, s.budget);
  const issues = validateSquad(next, {
    settings: s,
    players,
    managerChildId: team.managerChildId,
    managerClassId: players.get(team.managerChildId)?.classId ?? null,
    gradeOf: (id) => gradeIdOfChild(state, id),
    remainingAfter: plan.remainingBudget,
    previousIds: new Set(prev),
  });
  const scope = chip === "FH" ? "freehit" : "permanent";
  const countedBefore = round ? countedTransfers(state, team.id, round.id) : 0;
  const countedAfter = countedBefore + (scope === "permanent" ? plan.count : 0);
  const before = deductionFor(countedBefore, team.allowance, chip, s.extraTransferPenalty);
  const after = deductionFor(countedAfter, team.allowance, chip, s.extraTransferPenalty);
  return {
    issues,
    plan,
    chip,
    roundId: round?.id ?? null,
    freeAvailable: team.allowance,
    countedBefore,
    countedAfter,
    freeUsedNow: after.freeUsed - before.freeUsed,
    extraNow: after.extra - before.extra,
    deductionBefore: before.points,
    deductionAfter: after.points,
    deductionNow: after.points - before.points,
    exempt: isTransferExempt(chip),
    scope,
  };
}

export function saveDraft(state: State, ctx: Ctx, p: { teamId: string; squad: SquadState }) {
  const team = mustTeam(state, p.teamId);
  assertCanEdit(state, ctx, team);
  const ids = squadIds(p.squad);
  if (new Set(ids).size !== ids.length) throw new DomainError("duplicate_player", "ممنوع تكرار نفس اللاعب في التشكيلة.");
  const known = playersMap(state);
  if (ids.some((id) => !known.has(id))) throw new DomainError("unknown_player", "فيه لاعب مش موجود في الدوري.");
  team.draft = clone(p.squad);
}

export interface ConfirmResult {
  teamId: string;
  roundId: string | null;
  transfers: number;
  freeUsed: number;
  extra: number;
  deductionNow: number;
  initial: boolean;
}

/** Confirms a complete squad. Transactional on the in-memory clone; idempotent per key. */
export function confirmSquad(
  state: State,
  ctx: Ctx,
  p: { teamId: string; squad: SquadState; idemKey: string },
): ConfirmResult {
  return idempotent(state, `${p.teamId}:confirm:${p.idemKey}`, () => {
    const team = mustTeam(state, p.teamId);
    const a = analyseSquadChange(state, ctx, p.teamId, p.squad);
    if (a.issues.length) throw new DomainError(a.issues[0].code, a.issues[0].message);
    const at = ctx.now.toISOString();
    if (a.roundId) {
      for (const pair of a.plan.pairs) {
        state.transfers.push({
          id: uid("tr"),
          teamId: team.id,
          roundId: a.roundId,
          outId: pair.outId,
          inId: pair.inId,
          scope: a.scope,
          status: "confirmed",
          idemKey: p.idemKey,
          at,
        });
      }
    }
    const next = clone(p.squad);
    if (a.chip === "FH") {
      team.tempSquad = next;
      team.tempBank = a.plan.remainingBudget;
    } else {
      team.squad = next;
      team.bank = a.plan.remainingBudget;
    }
    team.draft = null;
    audit(state, ctx, a.plan.initial ? "squad.create" : "squad.confirm", "team", team.id, {
      transfers: a.plan.count,
      chip: a.chip,
    });
    return {
      teamId: team.id,
      roundId: a.roundId,
      transfers: a.plan.count,
      freeUsed: a.freeUsedNow,
      extra: a.extraNow,
      deductionNow: a.deductionNow,
      initial: a.plan.initial,
    };
  });
}

// ---------------------------------------------------------------- chips

export interface ChipPreview {
  roundId: string;
  from: ChipType | null;
  to: ChipType | null;
  countedTransfers: number;
  freeAvailable: number;
  deductionNow: number;
  deductionAfter: number;
  voidedFreeHitTransfers: number;
  warnings: string[];
  blocked: string | null;
}

function chipUsed(state: State, teamId: string, chip: ChipType): number {
  return state.chipActivations.filter((a) => a.teamId === teamId && a.chip === chip && a.status === "consumed").length;
}

export function chipAvailability(state: State, teamId: string): Record<ChipType, { enabled: boolean; left: number }> {
  const out = {} as Record<ChipType, { enabled: boolean; left: number }>;
  for (const c of ["FH", "WC", "TC", "BB"] as ChipType[]) {
    const rule = state.season.chips[c];
    out[c] = { enabled: rule.enabled, left: Math.max(0, rule.usesPerSeason - chipUsed(state, teamId, c)) };
  }
  return out;
}

export function previewChipChange(state: State, ctx: Ctx, teamId: string, to: ChipType | null): ChipPreview {
  const team = mustTeam(state, teamId);
  const round = editableRound(state, ctx.now);
  if (!round) throw new DomainError("deadline_passed", "الموعد النهائي خلص، مش ممكن تغيّر الشيب.");
  const s = state.season;
  const from = activeChip(state, team.id, round.id)?.chip ?? null;
  const counted = countedTransfers(state, team.id, round.id);
  const now = deductionFor(counted, team.allowance, from, s.extraTransferPenalty).points;
  const after = deductionFor(counted, team.allowance, to, s.extraTransferPenalty).points;
  const fhVoid =
    from === "FH" && to !== "FH"
      ? state.transfers.filter((t) => t.teamId === team.id && t.roundId === round.id && t.scope === "freehit" && t.status === "confirmed").length
      : 0;
  const warnings: string[] = [];
  let blocked: string | null = null;
  if (to) {
    const rule = s.chips[to];
    if (!team.squad) blocked = "لازم تأكد تشكيلتك الأول قبل ما تستخدم شيب.";
    else if (!rule.enabled) blocked = "الشيب ده مقفول في الموسم ده.";
    else if (chipUsed(state, team.id, to) >= rule.usesPerSeason) blocked = "استخدمت الشيب ده قبل كده.";
  }
  if (from === "FH" && to !== "FH")
    warnings.push("إلغاء الضربة الحرة هيمسح كل التغييرات المؤقتة، وتشكيلتك الأصلية هترجع زي ما كانت.");
  if (to === "FH") warnings.push("التغييرات في الضربة الحرة مؤقتة لجولة واحدة، وتشكيلتك الأصلية هترجع بعدها.");
  if (to === "WC") warnings.push("تغييرات البطاقة الجامحة بتفضل دايمة وبدون خصم نقاط.");
  if (from === "WC" && to !== "WC" && now !== after)
    warnings.push(`من غير البطاقة الجامحة هيتخصم ${after} نقطة على التحويلات اللي عملتها في الجولة دي.`);
  if (from && from !== to) warnings.push(`الشيب ${CHIP_NAMES_AR[from]} هيتلغي ومش هيتحسب عليك.`);
  return { roundId: round.id, from, to, countedTransfers: counted, freeAvailable: team.allowance, deductionNow: now, deductionAfter: after, voidedFreeHitTransfers: fhVoid, warnings, blocked };
}

function cancelActive(state: State, ctx: Ctx, team: FantasyTeam, round: Round) {
  const act = activeChip(state, team.id, round.id);
  if (!act) return;
  act.status = "cancelled";
  if (act.chip === "FH") {
    // Restore the permanent squad and discard every temporary change.
    team.tempSquad = null;
    team.tempBank = null;
    for (const t of state.transfers)
      if (t.teamId === team.id && t.roundId === round.id && t.scope === "freehit" && t.status === "confirmed") t.status = "voided";
    const backup = state.freeHitBackups.find((b) => b.teamId === team.id && b.roundId === round.id && b.status === "held");
    if (backup) {
      team.squad = clone(backup.squad);
      team.allowance = backup.allowance;
      backup.status = "restored";
    }
  }
  audit(state, ctx, "chip.cancel", "team", team.id, { chip: act.chip, roundId: round.id });
}

/** Activate, cancel (to = null) or switch the chip for the editable round. */
export function setChip(state: State, ctx: Ctx, p: { teamId: string; chip: ChipType | null; idemKey?: string }): ChipPreview {
  return idempotent(state, p.idemKey ? `${p.teamId}:chip:${p.idemKey}` : undefined, () => {
    const team = mustTeam(state, p.teamId);
    const prev = previewChipChange(state, ctx, p.teamId, p.chip);
    if (prev.blocked) throw new DomainError("chip_blocked", prev.blocked);
    const round = editableRound(state, ctx.now)!;
    if (prev.from === p.chip) return prev;
    cancelActive(state, ctx, team, round);
    if (p.chip) {
      state.chipActivations.push({ id: uid("chip"), teamId: team.id, roundId: round.id, chip: p.chip, status: "active", at: ctx.now.toISOString() });
      if (p.chip === "FH") {
        state.freeHitBackups.push({ id: uid("fhb"), teamId: team.id, roundId: round.id, squad: clone(team.squad!), allowance: team.allowance, bank: team.bank, status: "held" });
        team.tempSquad = clone(team.squad!);
        team.tempBank = team.bank;
      }
      audit(state, ctx, "chip.activate", "team", team.id, { chip: p.chip, roundId: round.id });
    }
    return prev;
  });
}
