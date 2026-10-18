"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { guard } from "@/lib/actions-util";
import {
  CHIPS,
  analyseSquadChange,
  confirmSquad,
  createTeam,
  previewChipChange,
  saveDraft,
  setChip,
  TEAM_BADGES,
  type ChipType,
} from "@/lib/domain";
import { requireManager } from "@/lib/auth/session";
import { store } from "@/lib/store";

// SECURITY: the team (and child) acted on is ALWAYS derived from the authenticated account's linked
// profile on the server. Client-supplied ids are never trusted for ownership.

const squadSchema = z.object({
  starters: z.array(z.string()).max(30),
  subs: z.array(z.string()).max(30),
  captainId: z.string().nullable(),
  viceId: z.string().nullable(),
});

const teamSchema = z.object({
  name: z.string().trim().min(2, "اسم الفريق لازم يكون حرفين على الأقل").max(24, "اسم الفريق طويل (24 حرف كحد أقصى)"),
  badge: z.enum(TEAM_BADGES, { message: "اختار شعار" }),
});

export async function createMyTeamAction(input: z.input<typeof teamSchema>) {
  return guard(async () => {
    const v = await requireManager();
    const p = teamSchema.parse(input);
    await store.mutate(v.account.id, (s, ctx) => createTeam(s, ctx, { managerChildId: v.activeChildId, ...p }));
    revalidatePath("/", "layout");
    return true;
  });
}

export async function previewSquadAction(input: z.input<typeof squadSchema>) {
  return guard(async () => {
    const v = await requireManager();
    if (!v.team) throw new Error("no team");
    const sq = squadSchema.parse(input);
    const s = await store.read();
    const a = analyseSquadChange(s, { now: new Date(), actorAccountId: v.account.id }, v.team.id, sq);
    return {
      issues: a.issues,
      out: a.plan.out,
      in: a.plan.in,
      initial: a.plan.initial,
      transfers: a.plan.count,
      saleTotal: a.plan.saleTotal,
      purchaseTotal: a.plan.purchaseTotal,
      remainingBudget: a.plan.remainingBudget,
      freeAvailable: a.freeAvailable,
      countedBefore: a.countedBefore,
      freeUsedNow: a.freeUsedNow,
      extraNow: a.extraNow,
      deductionNow: a.deductionNow,
      deductionAfter: a.deductionAfter,
      exempt: a.exempt,
      chip: a.chip,
    };
  });
}

export async function saveDraftAction(input: z.input<typeof squadSchema>) {
  return guard(async () => {
    const v = await requireManager();
    if (!v.team) throw new Error("no team");
    const sq = squadSchema.parse(input);
    await store.mutate(v.account.id, (s, ctx) => saveDraft(s, ctx, { teamId: v.team!.id, squad: sq }));
    return true;
  });
}

export async function confirmSquadAction(input: z.input<typeof squadSchema> & { idemKey: string }) {
  return guard(async () => {
    const v = await requireManager();
    if (!v.team) throw new Error("no team");
    const { idemKey, ...rest } = input;
    const sq = squadSchema.parse(rest);
    const key = z.string().min(8).max(80).parse(idemKey);
    const res = await store.mutate(v.account.id, (s, ctx) => confirmSquad(s, ctx, { teamId: v.team!.id, squad: sq, idemKey: key }));
    revalidatePath("/", "layout");
    return res;
  });
}

const chipSchema = z.enum(CHIPS).nullable();

export async function previewChipAction(chip: ChipType | null) {
  return guard(async () => {
    const v = await requireManager();
    if (!v.team) throw new Error("no team");
    const to = chipSchema.parse(chip);
    return previewChipChange(await store.read(), { now: new Date(), actorAccountId: v.account.id }, v.team.id, to);
  });
}

export async function setChipAction(chip: ChipType | null) {
  return guard(async () => {
    const v = await requireManager();
    if (!v.team) throw new Error("no team");
    const to = chipSchema.parse(chip);
    await store.mutate(v.account.id, (s, ctx) => setChip(s, ctx, { teamId: v.team!.id, chip: to }));
    revalidatePath("/", "layout");
    return true;
  });
}

