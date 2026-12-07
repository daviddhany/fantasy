import { DomainError } from "./errors";
import { audit, clone, mustRound, requireReason, seasonStarted, uid } from "./helpers";
import { computeRound } from "./rounds";
import { addDaysLocal, cairoDate, cairoMonth, isoToCairoLocal } from "./time";
import { validateSeason, validateTemplate } from "./settings";
import type {
  ActivityDefinition,
  ActivityOccurrence,
  CardFrame,
  CardStats,
  Child,
  Ctx,
  ParticipationRecord,
  Recurrence,
  Round,
  SeasonSettings,
  State,
} from "./types";

// ---------------------------------------------------------------- season & card template

const LOCKED_AFTER_START: (keyof SeasonSettings)[] = ["budget", "playerPrice", "squadSize", "starters", "subs"];

export function updateSeason(state: State, ctx: Ctx, patch: Partial<SeasonSettings>) {
  const next: SeasonSettings = { ...state.season, ...patch, chips: { ...state.season.chips, ...(patch.chips ?? {}) } };
  next.id = state.season.id;
  next.cardTemplateVersion = state.season.cardTemplateVersion;
  if (seasonStarted(state)) {
    for (const k of LOCKED_AFTER_START) {
      if (next[k] !== state.season[k])
        throw new DomainError(
          "season_active",
          "السعر والميزانية وحجم التشكيلة مقفولين بعد ما الموسم يبدأ. التغيير ده بيتطبق في الموسم الجاي.",
        );
    }
  }
  const issues = validateSeason(next);
  if (issues.length) throw new DomainError(issues[0].code, issues[0].message);
  state.season = next;
  audit(state, ctx, "season.update", "season", next.id, { patch });
}

/** One shared template for every child. Appends a new version; history keeps the old one. */
export function updateCardTemplate(
  state: State,
  ctx: Ctx,
  p: { overall: number; stats: CardStats; frame: CardFrame },
) {
  const issues = validateTemplate(p);
  if (issues.length) throw new DomainError(issues[0].code, issues[0].message);
  const version = Math.max(...state.cardTemplates.map((t) => t.version)) + 1;
  state.cardTemplates.push({ version, overall: p.overall, stats: { ...p.stats }, frame: p.frame, createdAt: ctx.now.toISOString() });
  state.season.cardTemplateVersion = version;
  audit(state, ctx, "card_template.update", "season", state.season.id, { version, ...p });
}

export function currentTemplate(state: State, version = state.season.cardTemplateVersion) {
  return state.cardTemplates.find((t) => t.version === version) ?? state.cardTemplates[state.cardTemplates.length - 1];
}

// ---------------------------------------------------------------- children

/** Next free code for a class, e.g. A-001. Unassigned kids get X-001. */
export function nextChildCode(state: State, classId: string | null, servant = false): string {
  const letter = servant ? "S" : state.classes.find((c) => c.id === classId)?.letter ?? "X";
  const used = state.children.map((c) => c.code).filter((c) => c.startsWith(letter + "-")).map((c) => Number(c.slice(2)) || 0);
  return `${letter}-${String(Math.max(0, ...used) + 1).padStart(3, "0")}`;
}

/** The login username of a child's account. */
export const usernameForCode = (code: string, prefix = "") => (prefix + code.replace("-", "")).toLowerCase();

export function createChild(state: State, ctx: Ctx, p: { displayName: string; avatarPreset?: number; classId?: string | null; isServant?: boolean }): Child {
  const name = p.displayName.trim();
  if (name.length < 2 || name.length > 24) throw new DomainError("child_name", "الاسم لازم يكون من 2 لـ 24 حرف.");
  const isServant = !!p.isServant;
  const classId = isServant ? null : p.classId ?? null;
  if (classId && !state.classes.some((c) => c.id === classId)) throw new DomainError("class_not_found", "الفصل ده مش موجود.");
  const child: Child = {
    id: uid("child"),
    code: nextChildCode(state, classId, isServant),
    classId,
    isServant,
    displayName: name,
    avatarPreset: ((p.avatarPreset ?? state.children.length) % 12 + 12) % 12,
    available: true,
    archived: false,
    photo: { approvedPath: null, pendingPath: null, rev: 0 },
    createdAt: ctx.now.toISOString(),
  };
  state.children.push(child);
  audit(state, ctx, "child.create", "child", child.id, { name });
  return child;
}

export function updateChild(
  state: State,
  ctx: Ctx,
  p: { childId: string; displayName?: string; available?: boolean; archived?: boolean; classId?: string | null },
) {
  const c = state.children.find((x) => x.id === p.childId);
  if (!c) throw new DomainError("child_not_found", "البروفايل ده مش موجود.");
  if (p.displayName !== undefined) {
    const n = p.displayName.trim();
    if (n.length < 2 || n.length > 24) throw new DomainError("child_name", "الاسم لازم يكون من 2 لـ 24 حرف.");
    c.displayName = n;
  }
  if (p.available !== undefined) c.available = p.available;
  if (p.archived !== undefined) c.archived = p.archived;
  if (p.classId !== undefined) {
    if (p.classId && !state.classes.some((k) => k.id === p.classId)) throw new DomainError("class_not_found", "الفصل ده مش موجود.");
    c.classId = p.classId;
  }
  audit(state, ctx, "child.update", "child", c.id, { ...p });
}

/**
 * Children whose card name was changed from a child's own account. The original is the last name a servant gave
 * (when the child was added, or a later rename by a servant), read from the audit log.
 */
export function selfRenamedChildren(state: State): { childId: string; current: string; original: string }[] {
  const guardians = new Set(state.accounts.filter((a) => a.role === "guardian").map((a) => a.id));
  const given = new Map<string, string>();
  const bySelf = new Set<string>();
  for (const a of [...state.audit].sort((x, y) => x.at.localeCompare(y.at))) {
    if (a.entity !== "child" || !a.entityId) continue;
    const name = a.action === "child.create" ? a.details.name : a.action === "child.update" ? a.details.displayName : undefined;
    if (typeof name !== "string") continue;
    if (a.actorAccountId && guardians.has(a.actorAccountId)) bySelf.add(a.entityId);
    else {
      given.set(a.entityId, name.trim());
      bySelf.delete(a.entityId);
    }
  }
  return state.children.flatMap((c) => {
    const original = given.get(c.id);
    return bySelf.has(c.id) && original && original !== c.displayName ? [{ childId: c.id, current: c.displayName, original }] : [];
  });
}

export function setAvatarPreset(state: State, ctx: Ctx, childId: string, preset: number) {
  const c = state.children.find((x) => x.id === childId && !x.archived);
  if (!c) throw new DomainError("child_not_found", "البروفايل ده مش موجود.");
  if (!Number.isInteger(preset) || preset < 0 || preset > 11) throw new DomainError("avatar", "الأفاتار ده مش موجود.");
  c.avatarPreset = preset;
  audit(state, ctx, "child.avatar", "child", c.id, { preset });
}

// ---------------------------------------------------------------- photos (state side)

export interface PhotoChange {
  /** storage objects that must be deleted once the new state is committed */
  deletePaths: string[];
}

/** `autoApprove`: a servant uploading for a child never needs to wait for moderation. */
export function applyUploadedPhoto(state: State, ctx: Ctx, childId: string, newPath: string, opts: { autoApprove?: boolean } = {}): PhotoChange {
  const c = state.children.find((x) => x.id === childId && !x.archived);
  if (!c) throw new DomainError("child_not_found", "البروفايل ده مش موجود.");
  const del: string[] = [];
  const moderate = state.season.photoApproval && !opts.autoApprove;
  if (moderate) {
    if (c.photo.pendingPath) del.push(c.photo.pendingPath);
    c.photo.pendingPath = newPath;
  } else {
    if (c.photo.approvedPath) del.push(c.photo.approvedPath);
    if (c.photo.pendingPath) del.push(c.photo.pendingPath);
    c.photo.approvedPath = newPath;
    c.photo.pendingPath = null;
  }
  c.photo.rev++;
  audit(state, ctx, "photo.upload", "child", c.id, { pending: moderate });
  return { deletePaths: del };
}

export function removePhoto(state: State, ctx: Ctx, childId: string): PhotoChange {
  const c = state.children.find((x) => x.id === childId);
  if (!c) throw new DomainError("child_not_found", "البروفايل ده مش موجود.");
  const del = [c.photo.approvedPath, c.photo.pendingPath].filter((x): x is string => !!x);
  c.photo = { approvedPath: null, pendingPath: null, rev: c.photo.rev + 1 };
  audit(state, ctx, "photo.remove", "child", c.id);
  return { deletePaths: del };
}

export function moderatePhoto(state: State, ctx: Ctx, childId: string, approve: boolean): PhotoChange {
  const c = state.children.find((x) => x.id === childId);
  if (!c || !c.photo.pendingPath) throw new DomainError("no_pending", "مفيش صورة منتظرة الموافقة.");
  const del: string[] = [];
  if (approve) {
    if (c.photo.approvedPath) del.push(c.photo.approvedPath);
    c.photo.approvedPath = c.photo.pendingPath;
  } else {
    del.push(c.photo.pendingPath);
  }
  c.photo.pendingPath = null;
  c.photo.rev++;
  audit(state, ctx, approve ? "photo.approve" : "photo.reject", "child", c.id);
  return { deletePaths: del };
}

/** Which stored object may this viewer see? Pending photos are visible to the owner and admins only. */
export function visiblePhotoPath(c: Child, viewer: { isAdmin: boolean; ownsChild: boolean }): string | null {
  if (viewer.isAdmin || viewer.ownsChild) return c.photo.pendingPath ?? c.photo.approvedPath;
  return c.photo.approvedPath;
}

// ---------------------------------------------------------------- activities

export function createActivity(
  state: State,
  ctx: Ctx,
  p: { name: string; points: number; recurrence: Recurrence; countsAsParticipation?: boolean; childVisible?: boolean },
): ActivityDefinition {
  if (!Number.isInteger(p.points) || p.points < 0 || p.points > 100) throw new DomainError("points", "النقاط لازم تكون من 0 لـ 100.");
  const name = p.name.trim();
  if (name.length < 2) throw new DomainError("activity_name", "اكتب اسم للنشاط.");
  const a: ActivityDefinition = {
    id: uid("act"),
    name,
    points: p.points,
    recurrence: p.recurrence,
    countsAsParticipation: p.countsAsParticipation ?? true,
    childVisible: p.childVisible ?? false,
    status: "active",
    version: 1,
  };
  state.activities.push(a);
  state.activityVersions.push({ activityId: a.id, version: 1, name: a.name, points: a.points, countsAsParticipation: a.countsAsParticipation, createdAt: ctx.now.toISOString() });
  audit(state, ctx, "activity.create", "activity", a.id, { name, points: a.points });
  return a;
}

export function updateActivity(
  state: State,
  ctx: Ctx,
  p: {
    activityId: string;
    name?: string;
    points?: number;
    recurrence?: Recurrence;
    countsAsParticipation?: boolean;
    childVisible?: boolean;
    status?: ActivityDefinition["status"];
  },
) {
  const a = state.activities.find((x) => x.id === p.activityId);
  if (!a) throw new DomainError("activity_not_found", "النشاط ده مش موجود.");
  const rulesChanged =
    (p.points !== undefined && p.points !== a.points) ||
    (p.countsAsParticipation !== undefined && p.countsAsParticipation !== a.countsAsParticipation) ||
    (p.name !== undefined && p.name.trim() !== a.name);
  if (p.points !== undefined && (!Number.isInteger(p.points) || p.points < 0 || p.points > 100))
    throw new DomainError("points", "النقاط لازم تكون من 0 لـ 100.");
  if (p.name !== undefined) a.name = p.name.trim() || a.name;
  if (p.points !== undefined) a.points = p.points;
  if (p.recurrence) a.recurrence = p.recurrence;
  if (p.countsAsParticipation !== undefined) a.countsAsParticipation = p.countsAsParticipation;
  if (p.childVisible !== undefined) a.childVisible = p.childVisible;
  if (p.status) a.status = p.status;
  if (rulesChanged) {
    // New rule version. Existing records keep the version (and points) they were awarded under.
    a.version++;
    state.activityVersions.push({ activityId: a.id, version: a.version, name: a.name, points: a.points, countsAsParticipation: a.countsAsParticipation, createdAt: ctx.now.toISOString() });
  }
  audit(state, ctx, "activity.update", "activity", a.id, { ...p, version: a.version });
}

/** Referenced activities are archived rather than deleted so history stays intact. */
export function deleteOrArchiveActivity(state: State, ctx: Ctx, activityId: string): "deleted" | "archived" {
  const a = state.activities.find((x) => x.id === activityId);
  if (!a) throw new DomainError("activity_not_found", "النشاط ده مش موجود.");
  const used = state.occurrences.some((o) => o.activityId === a.id);
  if (used) {
    a.status = "archived";
    audit(state, ctx, "activity.archive", "activity", a.id);
    return "archived";
  }
  state.activities = state.activities.filter((x) => x.id !== a.id);
  state.activityVersions = state.activityVersions.filter((v) => v.activityId !== a.id);
  audit(state, ctx, "activity.delete", "activity", a.id);
  return "deleted";
}

/** Suggests which rounds a recurrence maps to. Recurrence only schedules; it never awards points. */
export function suggestRounds(recurrence: Recurrence, rounds: Round[]): Round[] {
  const rs = [...rounds].sort((a, b) => a.number - b.number);
  if (recurrence === "weekly") return rs;
  if (recurrence === "fortnightly") return rs.filter((_, i) => i % 2 === 0);
  if (recurrence === "monthly") {
    const seen = new Set<string>();
    return rs.filter((r) => {
      const m = cairoMonth(r.startsAt);
      if (seen.has(m)) return false;
      seen.add(m);
      return true;
    });
  }
  return [];
}

export function createOccurrence(
  state: State,
  ctx: Ctx,
  p: { activityId: string; roundId: string; date?: string; title?: string; instructions?: string; published?: boolean; pointsOverride?: number | null },
): ActivityOccurrence {
  const a = state.activities.find((x) => x.id === p.activityId);
  if (!a || a.status !== "active") throw new DomainError("activity_inactive", "النشاط ده مش شغال.");
  const round = mustRound(state, p.roundId);
  const date = p.date ?? cairoDate(round.startsAt);
  if (state.occurrences.some((o) => o.activityId === a.id && o.roundId === round.id && o.date === date))
    throw new DomainError("occurrence_exists", "الموعد ده متسجل قبل كده لنفس النشاط والجولة.");
  const occ: ActivityOccurrence = {
    id: uid("occ"),
    activityId: a.id,
    roundId: round.id,
    date,
    title: (p.title ?? a.name).trim(),
    instructions: (p.instructions ?? "").trim(),
    published: a.childVisible ? p.published ?? true : false,
    pointsOverride: p.pointsOverride ?? null,
  };
  state.occurrences.push(occ);
  audit(state, ctx, "occurrence.create", "occurrence", occ.id, { activityId: a.id, roundId: round.id });
  return occ;
}

/**
 * The day an activity of a round is scored on: the day after the squad deadline (Thursday 23:59 -> Friday), so the
 * points of the week come from Friday to Saturday night. Never later than the day the round ends.
 */
export function scoringDate(round: { deadlineAt: string; endsAt: string }): string {
  const next = addDaysLocal(isoToCairoLocal(round.deadlineAt), 1).slice(0, 10);
  return next > cairoDate(round.endsAt) ? cairoDate(round.deadlineAt) : next;
}

export function generateOccurrences(state: State, ctx: Ctx, activityId: string, roundIds?: string[]): ActivityOccurrence[] {
  const a = state.activities.find((x) => x.id === activityId);
  if (!a) throw new DomainError("activity_not_found", "النشاط ده مش موجود.");
  const target = roundIds ? state.rounds.filter((r) => roundIds.includes(r.id)) : suggestRounds(a.recurrence, state.rounds);
  const created: ActivityOccurrence[] = [];
  for (const r of target) {
    if (state.occurrences.some((o) => o.activityId === a.id && o.roundId === r.id)) continue;
    created.push(createOccurrence(state, ctx, { activityId: a.id, roundId: r.id, date: scoringDate(r) }));
  }
  return created;
}

// ---------------------------------------------------------------- participation

function occurrenceRound(state: State, occId: string) {
  const occ = state.occurrences.find((o) => o.id === occId);
  if (!occ) throw new DomainError("occurrence_not_found", "الموعد ده مش موجود.");
  return { occ, round: mustRound(state, occ.roundId) };
}

function guardRound(round: Round, confirmFinalized: boolean | undefined, reason: string | undefined) {
  if (round.status === "finalized") {
    if (!confirmFinalized) throw new DomainError("finalized_confirm", "الجولة معتمدة. لازم تأكد التصحيح وتكتب السبب.");
    requireReason(reason);
  }
}

export interface RecordPreviewRow {
  playerId: string;
  points: number;
  duplicate: boolean;
}

export function previewParticipation(state: State, occurrenceId: string, playerIds: string[]): RecordPreviewRow[] {
  const { occ } = occurrenceRound(state, occurrenceId);
  const a = state.activities.find((x) => x.id === occ.activityId)!;
  const pts = occ.pointsOverride ?? a.points;
  return [...new Set(playerIds)].map((playerId) => ({
    playerId,
    points: pts,
    duplicate: state.participation.some((r) => r.occurrenceId === occurrenceId && r.playerId === playerId),
  }));
}

/** Bulk-safe: never creates two records for the same (occurrence, player). */
export function recordParticipation(
  state: State,
  ctx: Ctx,
  p: { occurrenceId: string; playerIds: string[]; confirmFinalized?: boolean; reason?: string },
): { created: number; skipped: string[] } {
  const { occ, round } = occurrenceRound(state, p.occurrenceId);
  if (round.status === "upcoming") throw new DomainError("round_upcoming", "الجولة لسه ما بدأتش.");
  guardRound(round, p.confirmFinalized, p.reason);
  const a = state.activities.find((x) => x.id === occ.activityId)!;
  if (a.status !== "active") throw new DomainError("activity_inactive", "النشاط ده مش شغال.");
  const pts = occ.pointsOverride ?? a.points;
  const known = new Set(state.children.filter((c) => !c.archived).map((c) => c.id));
  let created = 0;
  const skipped: string[] = [];
  for (const playerId of new Set(p.playerIds)) {
    if (!known.has(playerId)) throw new DomainError("unknown_player", "فيه لاعب مش موجود.");
    if (state.participation.some((r) => r.occurrenceId === occ.id && r.playerId === playerId)) {
      skipped.push(playerId);
      continue;
    }
    const rec: ParticipationRecord = {
      id: uid("rec"),
      occurrenceId: occ.id,
      playerId,
      points: pts,
      activityVersion: a.version,
      countsAsParticipation: a.countsAsParticipation,
      createdAt: ctx.now.toISOString(),
      createdBy: ctx.actorAccountId ?? "system",
      voided: null,
    };
    state.participation.push(rec);
    created++;
  }
  audit(state, ctx, "participation.record", "occurrence", occ.id, { created, skipped: skipped.length }, p.reason ?? null);
  computeRound(state, round.id);
  return { created, skipped };
}

function mustRecord(state: State, id: string) {
  const rec = state.participation.find((r) => r.id === id);
  if (!rec) throw new DomainError("record_not_found", "السجل ده مش موجود.");
  const { round } = occurrenceRound(state, rec.occurrenceId);
  return { rec, round };
}

export function voidRecord(state: State, ctx: Ctx, p: { recordId: string; reason: string; confirmFinalized?: boolean }) {
  const reason = requireReason(p.reason);
  const { rec, round } = mustRecord(state, p.recordId);
  guardRound(round, p.confirmFinalized, reason);
  if (rec.voided) return;
  rec.voided = { reason, at: ctx.now.toISOString(), by: ctx.actorAccountId ?? "system" };
  audit(state, ctx, "participation.void", "record", rec.id, { points: rec.points }, reason);
  computeRound(state, round.id);
}

export function restoreRecord(state: State, ctx: Ctx, p: { recordId: string; reason: string; confirmFinalized?: boolean }) {
  const reason = requireReason(p.reason);
  const { rec, round } = mustRecord(state, p.recordId);
  guardRound(round, p.confirmFinalized, reason);
  rec.voided = null;
  audit(state, ctx, "participation.restore", "record", rec.id, {}, reason);
  computeRound(state, round.id);
}

export function correctRecordPoints(
  state: State,
  ctx: Ctx,
  p: { recordId: string; points: number; reason: string; confirmFinalized?: boolean },
) {
  const reason = requireReason(p.reason);
  if (!Number.isInteger(p.points) || p.points < 0 || p.points > 100) throw new DomainError("points", "النقاط لازم تكون من 0 لـ 100.");
  const { rec, round } = mustRecord(state, p.recordId);
  guardRound(round, p.confirmFinalized, reason);
  const old = rec.points;
  rec.points = p.points;
  audit(state, ctx, "participation.correct", "record", rec.id, { old, new: p.points }, reason);
  computeRound(state, round.id);
}

export function addAdjustment(
  state: State,
  ctx: Ctx,
  p: { roundId: string; playerId: string; points: number; reason: string; confirmFinalized?: boolean },
) {
  const reason = requireReason(p.reason);
  const round = mustRound(state, p.roundId);
  if (round.status === "upcoming") throw new DomainError("round_state", "الجولة لسه ما بدأتش.");
  guardRound(round, p.confirmFinalized, reason);
  if (!Number.isInteger(p.points) || Math.abs(p.points) > 100) throw new DomainError("points", "النقاط لازم تكون من -100 لـ 100.");
  if (!state.children.some((c) => c.id === p.playerId)) throw new DomainError("unknown_player", "فيه لاعب مش موجود.");
  state.adjustments.push({ id: uid("adj"), roundId: p.roundId, playerId: p.playerId, points: p.points, reason, createdAt: ctx.now.toISOString(), createdBy: ctx.actorAccountId ?? "system", voided: false });
  audit(state, ctx, "adjustment.add", "round", p.roundId, { playerId: p.playerId, points: p.points }, reason);
  computeRound(state, round.id);
}

/** Dry-run: applies `change` to a clone and reports which team round totals would move. */
export function previewChange(state: State, change: (draft: State) => void) {
  const draft = clone(state);
  const before = clone(state.teamResults);
  change(draft);
  const key = (r: { roundId: string; teamId: string }) => `${r.roundId}:${r.teamId}`;
  const b = new Map(before.map((r) => [key(r), r.total]));
  return draft.teamResults
    .filter((r) => (b.get(key(r)) ?? 0) !== r.total)
    .map((r) => ({ teamId: r.teamId, roundId: r.roundId, before: b.get(key(r)) ?? 0, after: r.total }));
}

// ---------------------------------------------------------------- classes

export function renameClass(state: State, ctx: Ctx, p: { classId: string; name: string }) {
  const c = state.classes.find((x) => x.id === p.classId);
  if (!c) throw new DomainError("class_not_found", "الفصل ده مش موجود.");
  const name = p.name.trim();
  if (name.length < 2 || name.length > 30) throw new DomainError("class_name", "اسم الفصل لازم يكون من 2 لـ 30 حرف.");
  if (state.classes.some((x) => x.id !== c.id && x.name === name)) throw new DomainError("class_name_taken", "اسم الفصل ده مستخدم.");
  c.name = name;
  audit(state, ctx, "class.rename", "class", c.id, { name });
}

/** Finds a class from what a servant typed in a sheet: its letter (A), number (1), or name. */
export function resolveClass(state: State, text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const lower = t.toLowerCase();
  const byLetter = state.classes.find((c) => c.letter.toLowerCase() === lower);
  if (byLetter) return byLetter.id;
  const byName = state.classes.find((c) => c.name === t || c.name.replace(/^الفصل\s*/, "") === t);
  if (byName) return byName.id;
  if (/^[1-9]$/.test(t)) return [...state.classes].sort((a, b) => a.position - b.position)[Number(t) - 1]?.id ?? null;
  return null;
}

export interface ImportRow {
  name: string;
  classText: string;
  /** optional "year" column (5 / 6 / the grade name): decides the grade of a class that does not exist yet */
  gradeText?: string;
  code?: string;
}
export interface ImportPlanItem {
  row: number;
  name: string;
  classId: string | null;
  /** existing child to update, or null when a new child (and account) will be created */
  childId: string | null;
  code: string;
  error?: string;
}

/** Dry run of a children import: who is created, who is updated, which rows are wrong. Creates nothing. */
export function planChildrenImport(state: State, rows: ImportRow[]): ImportPlanItem[] {
  const sim = structuredClone(state);
  const out: ImportPlanItem[] = [];
  rows.forEach((r, i) => {
    const name = r.name.trim();
    const row = i + 2; // sheet row (header is row 1)
    const classId = resolveClass(sim, r.classText);
    const existing = r.code ? sim.children.find((c) => c.code.toLowerCase() === r.code!.trim().toLowerCase()) : undefined;
    if (name.length < 2 || name.length > 24) return void out.push({ row, name, classId, childId: null, code: "", error: "الاسم لازم يكون من 2 لـ 24 حرف." });
    if (r.classText.trim() && !classId) return void out.push({ row, name, classId: null, childId: null, code: "", error: `الفصل مش معروف: ${r.classText}` });
    if (existing) return void out.push({ row, name, classId: classId ?? existing.classId, childId: existing.id, code: existing.code });
    const code = nextChildCode(sim, classId);
    sim.children.push({ id: "sim-" + i, code, classId, displayName: name } as never);
    out.push({ row, name, classId, childId: null, code });
  });
  return out;
}

/** Applies a plan produced by planChildrenImport. Returns the ids of the created children, in plan order. */
export function applyChildrenImport(state: State, ctx: Ctx, plan: ImportPlanItem[]): { created: Child[]; updated: number } {
  const created: Child[] = [];
  let updated = 0;
  for (const it of plan) {
    if (it.error) continue;
    if (it.childId) {
      updateChild(state, ctx, { childId: it.childId, displayName: it.name, classId: it.classId });
      updated++;
    } else {
      const c = createChild(state, ctx, { displayName: it.name, classId: it.classId });
      if (c.code !== it.code) throw new DomainError("import_conflict", "البيانات اتغيرت وإنت بتستورد. جرّب تاني.");
      created.push(c);
    }
  }
  return { created, updated };
}

// ---------------------------------------------------------------- attendance from a sheet

export interface AttendanceMark {
  occurrenceId: string;
  childId: string;
  present: boolean;
  /** custom points typed in the sheet; null = the activity's points */
  points: number | null;
}

export interface SyncSummary {
  created: number;
  restored: number;
  updated: number;
  voided: number;
  skippedFinalized: number;
  skippedUpcoming: number;
  skippedInactive: number;
}

/**
 * A mark in the sheet creates (or restores) the participation record; an EXPLICIT absent mark (غ, -, 0) voids it.
 * A blank cell means "no information" and never removes anything, so records entered in the app are safe. Finalized rounds are never touched by a sync (corrections to
 * those need the explicit, audited correction flow). Idempotent: running it twice changes nothing.
 */
export function syncAttendance(state: State, ctx: Ctx, marks: AttendanceMark[]): SyncSummary {
  const sum: SyncSummary = { created: 0, restored: 0, updated: 0, voided: 0, skippedFinalized: 0, skippedUpcoming: 0, skippedInactive: 0 };
  const reason = "اتعدّل من الشيت";
  const touched = new Set<string>();
  const occs = new Map(state.occurrences.map((o) => [o.id, o]));
  const known = new Set(state.children.filter((c) => !c.archived).map((c) => c.id));
  const bump = new Set<string>();
  for (const m of marks) {
    const occ = occs.get(m.occurrenceId);
    if (!occ || !known.has(m.childId)) continue;
    const round = state.rounds.find((r) => r.id === occ.roundId)!;
    const a = state.activities.find((x) => x.id === occ.activityId)!;
    const key = `${occ.id}:${m.childId}`;
    const rec = state.participation.find((r) => r.occurrenceId === occ.id && r.playerId === m.childId);
    if (round.status === "upcoming") {
      if (m.present || rec) bump.add(`u:${key}`);
      continue;
    }
    if (round.status === "finalized") {
      if (m.present !== !!(rec && !rec.voided)) bump.add(`f:${key}`);
      continue;
    }
    if (a.status !== "active" && m.present && !rec) {
      bump.add(`i:${key}`);
      continue;
    }
    const pts = m.points ?? occ.pointsOverride ?? a.points;
    if (m.present) {
      if (!rec) {
        state.participation.push({ id: uid("rec"), occurrenceId: occ.id, playerId: m.childId, points: pts, activityVersion: a.version, countsAsParticipation: a.countsAsParticipation, createdAt: ctx.now.toISOString(), createdBy: ctx.actorAccountId ?? "system", voided: null });
        sum.created++;
      } else if (rec.voided) {
        rec.voided = null;
        rec.points = pts;
        sum.restored++;
      } else if (m.points !== null && rec.points !== pts) {
        rec.points = pts;
        sum.updated++;
      } else continue;
      touched.add(round.id);
    } else if (rec && !rec.voided) {
      rec.voided = { reason, at: ctx.now.toISOString(), by: ctx.actorAccountId ?? "system" };
      sum.voided++;
      touched.add(round.id);
    }
  }
  for (const k of bump) {
    if (k.startsWith("u:")) sum.skippedUpcoming++;
    else if (k.startsWith("f:")) sum.skippedFinalized++;
    else sum.skippedInactive++;
  }
  for (const id of touched) computeRound(state, id);
  if (sum.created + sum.restored + sum.updated + sum.voided > 0) audit(state, ctx, "attendance.sheet_sync", "league", state.league.id, { ...sum }, reason);
  return sum;
}
