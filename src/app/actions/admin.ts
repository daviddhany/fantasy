"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { guard } from "@/lib/actions-util";
import {
  CARD_FRAMES,
  DomainError,
  addAdjustment,
  cairoLocalToIso,
  correctRecordPoints,
  createActivity,
  createChild,
  createOccurrence,
  createRound,
  createRoundSeries,
  deleteOrArchiveActivity,
  finalizeRound,
  generateOccurrences,
  addClass,
  addGrade,
  renameGrade,
  deleteGrade,
  setClassGrade,
  deleteClass,
  renameClass,
  resetCompetition,
  deleteTeam,
  deleteChildren,
  canAdminChild,
  adminScope,
  isFullAdmin,
  lockRound,
  moderatePhoto,
  openRound,
  previewChange,
  previewParticipation,
  recalcFinalized,
  recordParticipation,
  removePhoto,
  restoreRecord,
  setChip,
  updateActivity,
  updateCardTemplate,
  updateChild,
  selfRenamedChildren,
  includeLateSquads,
  updateRound,
  updateSeason,
  voidRecord,
  CHIPS,
} from "@/lib/domain";
import { discardAccount } from "@/lib/auth/accounts";
import { generateInviteCode, hashInviteCode } from "@/lib/auth/password";
import { requireAdmin } from "@/lib/auth/session";
import { deletePhotos } from "@/lib/photos/storage";
import { store } from "@/lib/store";

type Admin = Awaited<ReturnType<typeof requireAdmin>>;

/** Every admin action re-checks the admin role on the server; the UI hiding a button is not security. */
async function admin<T>(fn: (v: Admin) => Promise<T>) {
  return guard(async () => {
    const v = await requireAdmin();
    const r = await fn(v);
    revalidatePath("/", "layout");
    return r;
  });
}

/** Global settings (season, rounds, activities, classes) are only for admins without a class scope. */
async function fullAdmin<T>(fn: (v: Admin) => Promise<T>) {
  return admin(async (v) => {
    if (!isFullAdmin(v.state, v.account)) throw new DomainError("forbidden", "ده من صلاحيات المشرف المسؤول عن كل الفصول.");
    return fn(v);
  });
}

/** A class servant may only touch kids of their own classes. */
function assertKids(v: Admin, ids: string[]) {
  for (const id of ids) if (!canAdminChild(v.state, v.account, id)) throw new DomainError("forbidden", "الطفل ده مش من الفصول اللي إنت مسؤول عنها.");
}
function assertClass(v: Admin, classId: string | null | undefined) {
  const scope = adminScope(v.state, v.account);
  if (scope !== null && (!classId || !scope.has(classId))) throw new DomainError("forbidden", "الفصل ده مش من الفصول اللي إنت مسؤول عنها.");
}

const int = (msg = "رقم صحيح") => z.coerce.number({ message: msg }).int(msg);

// ------------------------------------------------------------------ season & shared card

const seasonSchema = z.object({
  name: z.string().trim().min(2).max(60),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  budget: int(),
  playerPrice: int(),
  squadSize: int(),
  starters: int(),
  subs: int(),
  allowSelfSelect: z.boolean(),
  freeTransfersPerRound: int(),
  extraTransferPenalty: int(),
  maxBankedTransfers: int(),
  lateRegistration: z.boolean(),
  photoApproval: z.boolean(),
  maxUploadMb: int(),
  priceStep: int(),
  maxPriceBonus: int(),
  classLeagues: z.boolean(),
  captainIsManager: z.boolean(),
  chips: z.record(z.enum(CHIPS), z.object({ enabled: z.boolean(), usesPerSeason: int() })),
});

export async function saveSeasonAction(input: z.input<typeof seasonSchema>) {
  return fullAdmin(async (v) => {
    const p = seasonSchema.parse(input);
    await store.mutate(v.account.id, (s, ctx) => updateSeason(s, ctx, p as never));
    return true;
  });
}

const stat = int().pipe(z.number().min(1, "من 1 لـ 99").max(99, "من 1 لـ 99"));
const templateSchema = z.object({
  overall: stat,
  stats: z.object({ pac: stat, sho: stat, pas: stat, dri: stat, def: stat, phy: stat }),
  frame: z.enum(CARD_FRAMES),
});

export async function saveTemplateAction(input: z.input<typeof templateSchema>) {
  return fullAdmin(async (v) => {
    const p = templateSchema.parse(input);
    await store.mutate(v.account.id, (s, ctx) => updateCardTemplate(s, ctx, p));
    return true;
  });
}

// ------------------------------------------------------------------ children & access

export async function addChildAction(displayName: string, classId?: string | null, isServant = false) {
  return admin(async (v) => {
    if (isServant && !isFullAdmin(v.state, v.account)) throw new DomainError("forbidden", "ده من صلاحيات المشرف المسؤول عن كل الفصول.");
    if (!isServant) assertClass(v, classId);
    const name = z.string().trim().min(2, "الاسم قصير").max(24, "الاسم طويل").parse(displayName);
    await store.mutate(v.account.id, (s, ctx) => createChild(s, ctx, { displayName: name, classId: classId || null, isServant }).id);
    return true;
  });
}

export async function editChildAction(input: { childId: string; displayName?: string; available?: boolean; archived?: boolean; classId?: string | null }) {
  return admin(async (v) => {
    assertKids(v, [input.childId]);
    if (input.classId !== undefined) assertClass(v, input.classId);
    await store.mutate(v.account.id, (s, ctx) => updateChild(s, ctx, input));
    return true;
  });
}

/** Puts back the original name of every listed child who renamed themselves. */
export async function restoreChildNamesAction(childIds: string[]) {
  return admin(async (v) => {
    assertKids(v, childIds);
    const wanted = new Set(childIds);
    await store.mutate(v.account.id, (s, ctx) => {
      for (const r of selfRenamedChildren(s)) if (wanted.has(r.childId)) updateChild(s, ctx, { childId: r.childId, displayName: r.original });
    });
    return true;
  });
}

/** Counts teams whose squad was completed after the lock. Changes the standings, so full admins only. */
export async function includeLateSquadsAction(roundId: string) {
  return admin(async (v) => {
    if (!isFullAdmin(v.state, v.account)) throw new DomainError("forbidden", "ده من صلاحيات المشرف المسؤول عن كل الفصول.");
    await store.mutate(v.account.id, (s, ctx) => includeLateSquads(s, ctx, roundId));
    return true;
  });
}

/** Returns the one-time code ONCE. Only its SHA-256 is stored. */
export async function createInviteAction(childId: string) {
  return admin(async (v) => {
    assertKids(v, [childId]);
    const code = generateInviteCode();
    const codeHash = hashInviteCode(code);
    await store.mutate(v.account.id, (s, ctx) => {
      const c = s.children.find((x) => x.id === childId && !x.archived);
      if (!c) throw new DomainError("child_not_found", "البروفايل ده مش موجود.");
      s.invites.filter((i) => i.childId === childId && !i.usedAt).forEach((i) => (i.expiresAt = ctx.now.toISOString())); // one live code per child
      s.invites.push({ id: randomUUID(), childId, codeHash, expiresAt: new Date(ctx.now.getTime() + 7 * 86400_000).toISOString(), usedAt: null, createdBy: v.account.id, createdAt: ctx.now.toISOString() });
      s.audit.push({ id: randomUUID(), at: ctx.now.toISOString(), actorAccountId: v.account.id, action: "invite.create", entity: "child", entityId: childId, reason: null, details: {} });
    });
    return { code };
  });
}

export async function setAccountDisabledAction(accountId: string, disabled: boolean) {
  return admin(async (v) => {
    assertKids(v, v.state.accounts.find((x) => x.id === accountId)?.childIds ?? []);
    await store.mutate(v.account.id, (s, ctx) => {
      const a = s.accounts.find((x) => x.id === accountId);
      if (!a || a.role !== "guardian") throw new DomainError("forbidden", "مش ممكن تعدّل الحساب ده.");
      a.disabled = disabled;
      s.audit.push({ id: randomUUID(), at: ctx.now.toISOString(), actorAccountId: v.account.id, action: disabled ? "account.disable" : "account.enable", entity: "account", entityId: accountId, reason: null, details: {} });
    });
    return true;
  });
}

// ------------------------------------------------------------------ activities

const activitySchema = z.object({
  name: z.string().trim().min(2, "اكتب اسم النشاط"),
  points: int().pipe(z.number().min(0).max(100)),
  recurrence: z.enum(["weekly", "fortnightly", "monthly", "custom"]),
  countsAsParticipation: z.boolean(),
  childVisible: z.boolean(),
});

export async function addActivityAction(input: z.input<typeof activitySchema>) {
  return fullAdmin(async (v) => {
    const p = activitySchema.parse(input);
    await store.mutate(v.account.id, (s, ctx) => createActivity(s, ctx, p).id);
    return true;
  });
}

export async function editActivityAction(input: { activityId: string } & Partial<z.input<typeof activitySchema>> & { status?: "active" | "disabled" | "archived" }) {
  return fullAdmin(async (v) => {
    const { activityId, ...rest } = input;
    const p = activitySchema.partial().extend({ status: z.enum(["active", "disabled", "archived"]).optional() }).parse(rest);
    await store.mutate(v.account.id, (s, ctx) => updateActivity(s, ctx, { activityId, ...p }));
    return true;
  });
}

export async function removeActivityAction(activityId: string) {
  return fullAdmin(async (v) => store.mutate(v.account.id, (s, ctx) => deleteOrArchiveActivity(s, ctx, activityId)));
}

export async function addOccurrenceAction(input: { activityId: string; roundId: string; title?: string; instructions?: string; date?: string }) {
  return fullAdmin(async (v) => {
    await store.mutate(v.account.id, (s, ctx) => createOccurrence(s, ctx, input).id);
    return true;
  });
}

export async function generateOccurrencesAction(activityId: string) {
  return fullAdmin(async (v) => store.mutate(v.account.id, (s, ctx) => generateOccurrences(s, ctx, activityId).length));
}

// ------------------------------------------------------------------ participation & corrections

const recSchema = z.object({
  occurrenceId: z.string(),
  playerIds: z.array(z.string()).max(200),
  confirmFinalized: z.boolean().optional(),
  reason: z.string().max(300).optional(),
});

export async function previewParticipationAction(input: z.input<typeof recSchema>) {
  return admin(async (v) => {
    const p = recSchema.parse(input);
    assertKids(v, p.playerIds);
    const s = await store.read();
    const rows = previewParticipation(s, p.occurrenceId, p.playerIds);
    const impact = previewChange(s, (d) =>
      recordParticipation(d, { now: new Date(), actorAccountId: null }, { ...p, confirmFinalized: true, reason: p.reason || "preview" }),
    );
    return { rows, impact };
  });
}

export async function recordParticipationAction(input: z.input<typeof recSchema>) {
  return admin(async (v) => {
    const p = recSchema.parse(input);
    assertKids(v, p.playerIds);
    return store.mutate(v.account.id, (s, ctx) => recordParticipation(s, ctx, p));
  });
}

const fixSchema = z.object({
  recordId: z.string(),
  kind: z.enum(["void", "restore", "points"]),
  points: int().optional(),
  reason: z.string().trim().min(3, "اكتب سبب واضح (3 حروف على الأقل)").max(300),
  confirmFinalized: z.boolean().optional(),
});

function applyFix(d: Parameters<Parameters<typeof store.mutate>[1]>[0], ctx: Parameters<Parameters<typeof store.mutate>[1]>[1], p: z.output<typeof fixSchema>) {
  if (p.kind === "void") voidRecord(d, ctx, p);
  else if (p.kind === "restore") restoreRecord(d, ctx, p);
  else correctRecordPoints(d, ctx, { recordId: p.recordId, points: p.points ?? 0, reason: p.reason, confirmFinalized: p.confirmFinalized });
}

export async function previewCorrectionAction(input: z.input<typeof fixSchema>) {
  return admin(async (v) => {
    const p = fixSchema.parse(input);
    assertKids(v, [v.state.participation.find((r) => r.id === p.recordId)?.playerId ?? ""]);
    const s = await store.read();
    return previewChange(s, (d) => applyFix(d, { now: new Date(), actorAccountId: null }, { ...p, confirmFinalized: true }));
  });
}

export async function applyCorrectionAction(input: z.input<typeof fixSchema>) {
  return admin(async (v) => {
    const p = fixSchema.parse(input);
    assertKids(v, [v.state.participation.find((r) => r.id === p.recordId)?.playerId ?? ""]);
    await store.mutate(v.account.id, (s, ctx) => applyFix(s, ctx, p));
    return true;
  });
}

export async function addAdjustmentAction(input: { roundId: string; playerId: string; points: number; reason: string; confirmFinalized?: boolean }) {
  return admin(async (v) => {
    const p = z.object({ roundId: z.string(), playerId: z.string(), points: int(), reason: z.string().trim().transform((r) => r || "نقاط إضافية").pipe(z.string().min(3, "اكتب سبب")), confirmFinalized: z.boolean().optional() }).parse(input);
    assertKids(v, [p.playerId]);
    await store.mutate(v.account.id, (s, ctx) => addAdjustment(s, ctx, p));
    return true;
  });
}

// ------------------------------------------------------------------ rounds

const roundSchema = z.object({
  name: z.string().trim().max(40),
  startsAt: z.string().min(10),
  endsAt: z.string().min(10),
  deadlineAt: z.string().min(10),
});

export async function addRoundAction(input: z.input<typeof roundSchema>) {
  return fullAdmin(async (v) => {
    const p = roundSchema.parse(input);
    await store.mutate(v.account.id, (s, ctx) =>
      createRound(s, ctx, { name: p.name, startsAt: cairoLocalToIso(p.startsAt), endsAt: cairoLocalToIso(p.endsAt), deadlineAt: cairoLocalToIso(p.deadlineAt) }).id,
    );
    return true;
  });
}

export async function editRoundAction(input: { roundId: string } & z.input<typeof roundSchema>) {
  return fullAdmin(async (v) => {
    const { roundId, ...rest } = input;
    const p = roundSchema.parse(rest);
    await store.mutate(v.account.id, (s, ctx) =>
      updateRound(s, ctx, { roundId, name: p.name, startsAt: cairoLocalToIso(p.startsAt), endsAt: cairoLocalToIso(p.endsAt), deadlineAt: cairoLocalToIso(p.deadlineAt) }),
    );
    return true;
  });
}

export async function openRoundAction(roundId: string) {
  return fullAdmin(async (v) => store.mutate(v.account.id, (s, ctx) => openRound(s, ctx, roundId)));
}

export async function lockRoundAction(roundId: string) {
  return fullAdmin(async (v) => store.mutate(v.account.id, (s, ctx) => lockRound(s, ctx, roundId, { manual: true })));
}

export async function finalizeRoundAction(roundId: string) {
  return fullAdmin(async (v) => store.mutate(v.account.id, (s, ctx) => finalizeRound(s, ctx, roundId)));
}

export async function recalcRoundAction(roundId: string, reason: string) {
  return fullAdmin(async (v) => store.mutate(v.account.id, (s, ctx) => recalcFinalized(s, ctx, roundId, reason)));
}

// ------------------------------------------------------------------ teams, photos, demo

export async function deleteTeamAction(teamId: string) {
  return admin(async (v) => {
    assertKids(v, [v.state.teams.find((t) => t.id === teamId)?.managerChildId ?? ""]);
    await store.mutate(v.account.id, (s, ctx) => deleteTeam(s, ctx, teamId));
    revalidatePath("/", "layout");
    return true;
  });
}

export async function adminClearChipAction(teamId: string) {
  return admin(async (v) => {
    assertKids(v, [v.state.teams.find((t) => t.id === teamId)?.managerChildId ?? ""]);
    await store.mutate(v.account.id, (s, ctx) => setChip(s, ctx, { teamId, chip: null }));
    return true;
  });
}

export async function moderatePhotoAction(childId: string, approve: boolean) {
  return admin(async (v) => {
    assertKids(v, [childId]);
    const ch = await store.mutate(v.account.id, (s, ctx) => moderatePhoto(s, ctx, childId, approve));
    await deletePhotos(ch.deletePaths);
    return true;
  });
}

export async function adminRemovePhotoAction(childId: string) {
  return admin(async (v) => {
    assertKids(v, [childId]);
    const ch = await store.mutate(v.account.id, (s, ctx) => removePhoto(s, ctx, childId));
    await deletePhotos(ch.deletePaths);
    return true;
  });
}


export async function renameClassAction(classId: string, name: string) {
  return fullAdmin(async (v) => {
    await store.mutate(v.account.id, (s, ctx) => renameClass(s, ctx, { classId, name }));
    return true;
  });
}

const seriesSchema = z.object({
  startLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "التاريخ غير صحيح."),
  deadlineLocal: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "التاريخ غير صحيح."),
  count: int(),
  everyDays: int(),
  withOccurrences: z.boolean(),
});

/** Many weekly rounds at once (and their activity occurrences): the easy way to set a season up. */
export async function generateRoundsAction(input: z.input<typeof seriesSchema>) {
  return fullAdmin(async (v) => {
    const p = seriesSchema.parse(input);
    return store.mutate(v.account.id, (s, ctx) => createRoundSeries(s, ctx, p).length);
  });
}

export async function addClassAction(name: string, gradeId?: string | null) {
  return fullAdmin(async (v) => {
    await store.mutate(v.account.id, (st, ctx) => addClass(st, ctx, { name, gradeId }));
    return true;
  });
}

export async function deleteClassAction(classId: string) {
  return fullAdmin(async (v) => {
    await store.mutate(v.account.id, (st, ctx) => deleteClass(st, ctx, classId));
    return true;
  });
}

/** Starts a new competition: wipes rounds, attendance and points (see domain/reset.ts). Needs the typed word. */
export async function resetCompetitionAction(input: { confirm: string; deleteTeams: boolean }) {
  return fullAdmin(async (v) => {
    if (input.confirm.trim() !== "تصفير") throw new DomainError("confirm", "اكتب كلمة «تصفير» بالظبط للتأكيد.");
    await store.mutate(v.account.id, (st, ctx) => resetCompetition(st, ctx, { deleteTeams: input.deleteTeams }));
    revalidatePath("/", "layout");
    return true;
  });
}

/** Deletes children without history (see domain/reset.ts). Servants (players) need a full admin. */
export async function deleteChildrenAction(childIds: string[]) {
  return admin(async (v) => {
    if (childIds.length === 0) throw new DomainError("none", "اختار طفل واحد على الأقل.");
    assertKids(v, childIds);
    const r = await store.mutate(v.account.id, (s, ctx) => deleteChildren(s, ctx, childIds));
    for (const id of r.accountIds) await discardAccount(id);
    await deletePhotos(r.photoPaths);
    revalidatePath("/", "layout");
    return { deleted: r.deleted.length, blocked: r.blocked.map((b) => ({ name: b.name, reason: b.reason })) };
  });
}

// ------------------------------------------------------------------ grades (school years)

export async function addGradeAction(input: { name: string; level: number }) {
  return fullAdmin(async (v) => {
    await store.mutate(v.account.id, (st, ctx) => addGrade(st, ctx, input));
    return true;
  });
}

export async function renameGradeAction(gradeId: string, name: string) {
  return fullAdmin(async (v) => {
    await store.mutate(v.account.id, (st, ctx) => renameGrade(st, ctx, gradeId, name));
    return true;
  });
}

export async function deleteGradeAction(gradeId: string) {
  return fullAdmin(async (v) => {
    await store.mutate(v.account.id, (st, ctx) => deleteGrade(st, ctx, gradeId));
    return true;
  });
}

export async function setClassGradeAction(classId: string, gradeId: string) {
  return fullAdmin(async (v) => {
    await store.mutate(v.account.id, (st, ctx) => setClassGrade(st, ctx, classId, gradeId));
    revalidatePath("/", "layout");
    return true;
  });
}
