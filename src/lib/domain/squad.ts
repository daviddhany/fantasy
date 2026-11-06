import type { Child, ChipType, SeasonSettings, SquadState } from "./types";
import { type Issue, issue } from "./errors";

export function squadIds(s: SquadState | null | undefined): string[] {
  return s ? [...s.starters, ...s.subs] : [];
}

export interface LineupContext {
  settings: SeasonSettings;
  players: Map<string, Child>;
  managerChildId: string;
  managerClassId: string | null;
  /** credits left after this squad is bought (negative = over budget) */
  remainingAfter: number;
  /** the grade of a player (null for servants and children without a class); children only pick their own grade */
  gradeOf?: (id: string) => string | null;
  /** ids already in the squad being edited (not "newly purchased") */
  previousIds: Set<string>;
}

/** Validates a complete squad. Returns every problem found (empty = valid). */
export function validateSquad(sq: SquadState, ctx: LineupContext): Issue[] {
  const { settings: s } = ctx;
  const out: Issue[] = [];
  const all = squadIds(sq);
  const managerIsServant = !!ctx.players.get(ctx.managerChildId)?.isServant;

  if (sq.starters.length !== s.starters)
    out.push(issue("starters_count", `لازم تختار ${s.starters} لاعبين أساسيين بالظبط.`));
  if (sq.subs.length !== s.subs) out.push(issue("subs_count", `لازم تختار ${s.subs} لاعبين على الدكة بالظبط.`));
  if (all.length !== s.squadSize) out.push(issue("squad_size", `حجم التشكيلة لازم يكون ${s.squadSize} لاعبين.`));
  if (new Set(all).size !== all.length) out.push(issue("duplicate_player", "ممنوع تكرار نفس اللاعب في التشكيلة."));

  for (const id of new Set(all)) {
    const p = ctx.players.get(id);
    if (!p || p.archived) {
      out.push(issue("unknown_player", "فيه لاعب مش موجود في الدوري."));
      continue;
    }
    const isNew = !ctx.previousIds.has(id);
    // children pick children, servants pick servants
    if (isNew && p.isServant !== managerIsServant) out.push(issue("other_group", managerIsServant ? "الخدام يختاروا خدام بس." : "الأولاد يختاروا أولاد بس."));
    if (isNew && !p.available && !(s.captainIsManager && id === ctx.managerChildId)) out.push(issue("inactive_player", `${p.displayName} مش متاح للشراء دلوقتي.`));
    if (isNew && ctx.gradeOf && ctx.gradeOf(id) !== ctx.gradeOf(ctx.managerChildId)) out.push(issue("other_grade", "اللاعب ده في سنة تانية."));
    if (isNew && s.classLeagues && ctx.managerClassId && p.classId !== ctx.managerClassId) out.push(issue("other_class", "اللاعب ده في فصل تاني."));
    if (isNew && !s.allowSelfSelect && !s.captainIsManager && id === ctx.managerChildId)
      out.push(issue("self_select", "مش مسموح تختار نفسك في فريقك."));
  }

  if (s.captainIsManager && !managerIsServant) {
    if (!sq.starters.includes(ctx.managerChildId)) out.push(issue("manager_not_starter", "لازم تكون إنت من الأساسيين وإنت القائد."));
    else if (sq.captainId !== ctx.managerChildId) out.push(issue("captain_not_manager", "صاحب الفريق هو اللي لازم يكون القائد (C)."));
  }
  if (!sq.captainId) out.push(issue("captain_missing", "اختار قائد (C)."));
  if (!sq.viceId) out.push(issue("vice_missing", "اختار نائب قائد (VC)."));
  if (sq.captainId && sq.viceId && sq.captainId === sq.viceId)
    out.push(issue("captain_eq_vice", "القائد ونائبه لازم يكونوا لاعبين مختلفين."));
  if (sq.captainId && !sq.starters.includes(sq.captainId)) out.push(issue("captain_bench", "القائد لازم يكون من الأساسيين."));
  if (sq.viceId && !sq.starters.includes(sq.viceId)) out.push(issue("vice_bench", "نائب القائد لازم يكون من الأساسيين."));

  if (ctx.remainingAfter < 0) out.push(issue("over_budget", "تكلفة التشكيلة أكتر من الميزانية."));
  return out;
}

export interface TransferPlan {
  out: string[];
  in: string[];
  pairs: { outId: string; inId: string }[];
  /** transfers that count against the allowance (0 for first squad creation) */
  count: number;
  saleTotal: number;
  purchaseTotal: number;
  remainingBudget: number;
  initial: boolean;
}

/** One incoming player replacing one outgoing player = one transfer. */
export function planTransfers(prev: string[], next: string[], priceOf: (id: string) => number, bankBefore: number, budget: number): TransferPlan {
  const prevSet = new Set(prev);
  const nextSet = new Set(next);
  const out = prev.filter((id) => !nextSet.has(id));
  const inn = next.filter((id) => !prevSet.has(id));
  const initial = prev.length === 0;
  const pairs = initial ? [] : out.map((outId, i) => ({ outId, inId: inn[i] })).filter((p) => p.inId !== undefined);
  const sum = (ids: string[]) => ids.reduce((a, id) => a + priceOf(id), 0);
  const saleTotal = initial ? 0 : sum(out); // sold at today's price
  const purchaseTotal = sum(inn);
  return {
    out,
    in: inn,
    pairs,
    count: initial ? 0 : pairs.length,
    saleTotal,
    purchaseTotal,
    remainingBudget: initial ? budget - purchaseTotal : bankBefore + saleTotal - purchaseTotal,
    initial,
  };
}

export const EXEMPT_CHIPS: ChipType[] = ["FH", "WC"];

export function isTransferExempt(chip: ChipType | null): boolean {
  return chip !== null && EXEMPT_CHIPS.includes(chip);
}

export interface Deduction {
  counted: number;
  freeUsed: number;
  extra: number;
  points: number;
}

/** Points deducted for `counted` ordinary transfers, given the free allowance. */
export function deductionFor(counted: number, freeAvailable: number, chip: ChipType | null, penalty: number): Deduction {
  if (isTransferExempt(chip)) return { counted, freeUsed: 0, extra: 0, points: 0 };
  const freeUsed = Math.min(counted, Math.max(0, freeAvailable));
  const extra = Math.max(0, counted - Math.max(0, freeAvailable));
  return { counted, freeUsed, extra, points: extra * penalty };
}

/**
 * Allowance for the following round.
 * - FH / WC rounds: the saved allowance carries over untouched, nothing new is earned.
 * - Otherwise: unused free transfers are banked and the per-round allowance is added, capped.
 */
export function nextAllowance(freeAvailable: number, counted: number, chip: ChipType | null, s: SeasonSettings): number {
  if (isTransferExempt(chip)) return freeAvailable;
  const left = Math.max(0, freeAvailable - counted);
  return Math.min(s.maxBankedTransfers, left + s.freeTransfersPerRound);
}

/** Row sizes for the pitch, e.g. 5 starters -> [2, 3]. Works for any starter count. */
export function pitchRows(n: number): number[] {
  if (n <= 0) return [];
  const rows = Math.ceil(n / 3);
  const base = Math.floor(n / rows);
  let extra = n - base * rows;
  const sizes = Array<number>(rows).fill(base);
  for (let i = rows - 1; i >= 0 && extra > 0; i--, extra--) sizes[i]++;
  return sizes;
}
