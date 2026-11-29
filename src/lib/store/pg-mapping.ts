import type { Account, ChipType, SquadState, State } from "../domain/types";

// Maps the engine's State to/from the normalised Postgres schema (supabase/migrations).
// The engine stays the single source of truth for rules; this layer only (de)serialises.

export type Row = Record<string, unknown>;
export type Rows = Record<string, Row[]>;

export interface TableDef {
  name: string;
  pk: string[];
  jsonb?: string[];
  /** "changed" rows are deleted + re-inserted (avoids transient unique-index violations) */
  replace?: boolean;
}

/** Parents first. Deletes run in reverse order, inserts in this order. */
export const TABLES: TableDef[] = [
  { name: "leagues", pk: ["id"] },
  { name: "grades", pk: ["id"] },
  { name: "classes", pk: ["id"] },
  { name: "staff_teams", pk: ["id"] },
  { name: "staff_team_classes", pk: ["team_id", "class_id"] },
  { name: "staff_team_grades", pk: ["team_id", "grade_id"] },
  { name: "profiles", pk: ["id"] },
  { name: "league_memberships", pk: ["league_id", "user_id"] },
  { name: "membership_classes", pk: ["league_id", "user_id", "class_id"] },
  { name: "membership_grades", pk: ["league_id", "user_id", "grade_id"] },
  { name: "seasons", pk: ["id"], jsonb: ["chip_rules"] },
  { name: "season_card_templates", pk: ["season_id", "version"] },
  { name: "children", pk: ["id"] },
  { name: "guardian_child_links", pk: ["user_id", "child_id"] },
  { name: "child_invites", pk: ["id"] },
  { name: "season_players", pk: ["season_id", "child_id"] },
  { name: "player_photo_uploads", pk: ["storage_path"] },
  { name: "fantasy_teams", pk: ["id"] },
  { name: "team_squad_members", pk: ["team_id", "scope", "child_id"], replace: true },
  { name: "team_drafts", pk: ["team_id"], jsonb: ["squad"] },
  { name: "rounds", pk: ["id"] },
  { name: "round_squad_snapshots", pk: ["id"] },
  { name: "round_squad_snapshot_members", pk: ["snapshot_id", "child_id"] },
  { name: "transfers", pk: ["id"] },
  { name: "activity_definitions", pk: ["id"] },
  { name: "activity_versions", pk: ["activity_id", "version"] },
  { name: "activity_occurrences", pk: ["id"] },
  { name: "participation_records", pk: ["id"] },
  { name: "score_adjustments", pk: ["id"] },
  { name: "chip_activations", pk: ["id"] },
  { name: "free_hit_backups", pk: ["id"], jsonb: ["squad"] },
  { name: "player_round_results", pk: ["round_id", "child_id"] },
  { name: "player_round_flags", pk: ["round_id", "child_id"] },
  { name: "team_round_results", pk: ["round_id", "team_id"] },
  { name: "audit_logs", pk: ["id"], jsonb: ["details"] },
  { name: "idempotency_keys", pk: ["key"], jsonb: ["result"] },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuidOrNull = (v: string | null | undefined) => (v && UUID.test(v) ? v : null);
const iso = (v: unknown): string => new Date(v as string).toISOString();
const isoOrNull = (v: unknown): string | null => (v ? iso(v) : null);

function squadRows(teamOrSnap: Row, squad: SquadState | null): Row[] {
  if (!squad) return [];
  const mk = (child_id: string, slot: "starter" | "sub", position: number): Row => ({
    ...teamOrSnap,
    child_id,
    slot,
    position,
    is_captain: slot === "starter" && child_id === squad.captainId,
    is_vice: slot === "starter" && child_id === squad.viceId,
  });
  return [...squad.starters.map((id, i) => mk(id, "starter", i + 1)), ...squad.subs.map((id, i) => mk(id, "sub", squad.starters.length + i + 1))];
}

export function toRows(s: State): Rows {
  const L = s.league.id;
  const S = s.season;
  const r: Rows = Object.fromEntries(TABLES.map((t) => [t.name, [] as Row[]]));
  // the column only exists after migration 0014, so a league without a prefix never mentions it
  r.leagues.push({ id: L, name: s.league.name, ...(s.league.codePrefix ? { code_prefix: s.league.codePrefix } : {}) });
  for (const a of s.accounts) {
    r.profiles.push({ id: a.id, display_name: a.username, username: a.username, created_at: a.createdAt });
    r.league_memberships.push({ league_id: L, user_id: a.id, role: a.role, disabled: a.disabled, staff_team_id: a.staffTeamId });
    for (const k of a.classIds) r.membership_classes.push({ league_id: L, user_id: a.id, class_id: k });
    for (const k of a.gradeIds ?? []) r.membership_grades.push({ league_id: L, user_id: a.id, grade_id: k });
    for (const c of a.childIds) r.guardian_child_links.push({ user_id: a.id, child_id: c });
  }
  r.seasons.push({
    id: S.id,
    league_id: L,
    name: S.name,
    starts_on: S.startDate,
    ends_on: S.endDate,
    budget: S.budget,
    player_price: S.playerPrice,
    squad_size: S.squadSize,
    starters: S.starters,
    subs: S.subs,
    allow_self_select: S.allowSelfSelect,
    free_transfers_per_round: S.freeTransfersPerRound,
    extra_transfer_penalty: S.extraTransferPenalty,
    max_banked_transfers: S.maxBankedTransfers,
    chip_rules: S.chips,
    late_registration: S.lateRegistration,
    photo_approval: S.photoApproval,
    max_upload_mb: S.maxUploadMb,
    card_template_version: S.cardTemplateVersion,
    price_step: S.priceStep,
    max_price_bonus: S.maxPriceBonus,
    class_leagues: S.classLeagues,
    captain_is_manager: S.captainIsManager,
    sheet_id: S.sheetId,
    sheet_synced_at: S.sheetSyncedAt,
  });
  for (const g of s.staffTeams) {
    r.staff_teams.push({ id: g.id, league_id: L, name: g.name });
    for (const k of g.classIds) r.staff_team_classes.push({ team_id: g.id, class_id: k });
    for (const k of g.gradeIds ?? []) r.staff_team_grades.push({ team_id: g.id, grade_id: k });
  }
  for (const g of s.grades) r.grades.push({ id: g.id, league_id: L, name: g.name, level: g.level, position: g.position });
  for (const k of s.classes) r.classes.push({ id: k.id, league_id: L, grade_id: k.gradeId, name: k.name, letter: k.letter, position: k.position });
  for (const t of s.cardTemplates)
    r.season_card_templates.push({ season_id: S.id, version: t.version, overall: t.overall, pac: t.stats.pac, sho: t.stats.sho, pas: t.stats.pas, dri: t.stats.dri, def: t.stats.def, phy: t.stats.phy, frame: t.frame, created_at: t.createdAt });
  for (const c of s.children) {
    r.children.push({ id: c.id, league_id: L, code: c.code, class_id: c.classId, is_servant: c.isServant, display_name: c.displayName, avatar_preset: c.avatarPreset, approved_photo_path: c.photo.approvedPath, photo_rev: c.photo.rev, archived: c.archived, created_at: c.createdAt });
    r.season_players.push({ season_id: S.id, child_id: c.id, available: c.available });
    if (c.photo.pendingPath) r.player_photo_uploads.push({ child_id: c.id, storage_path: c.photo.pendingPath, status: "pending" });
  }
  for (const i of s.invites)
    r.child_invites.push({ id: i.id, child_id: i.childId, code_hash: i.codeHash, expires_at: i.expiresAt, used_at: i.usedAt, created_by: uuidOrNull(i.createdBy), created_at: i.createdAt });
  for (const t of s.teams) {
    r.fantasy_teams.push({ id: t.id, season_id: S.id, manager_child_id: t.managerChildId, name: t.name, badge: t.badge, allowance: t.allowance, bank: t.bank, temp_bank: t.tempBank, archived: t.archived, created_at: t.createdAt });
    r.team_squad_members.push(...squadRows({ team_id: t.id, scope: "permanent" }, t.squad), ...squadRows({ team_id: t.id, scope: "freehit" }, t.tempSquad));
    if (t.draft) r.team_drafts.push({ team_id: t.id, squad: t.draft });
  }
  for (const x of s.rounds)
    r.rounds.push({ id: x.id, season_id: S.id, number: x.number, name: x.name, starts_at: x.startsAt, ends_at: x.endsAt, deadline_at: x.deadlineAt, status: x.status, locked_at: x.lockedAt, finalized_at: x.finalizedAt, card_template_version: x.cardTemplateVersion, player_price: x.playerPrice });
  for (const n of s.snapshots) {
    r.round_squad_snapshots.push({ id: n.id, round_id: n.roundId, team_id: n.teamId, eligible: n.eligible, ineligible_reason: n.ineligibleReason, chip: n.chip, free_available: n.freeAvailable, transfers_counted: n.transfersCounted, deduction: n.deduction, player_price: n.playerPrice, card_template_version: n.cardTemplateVersion, locked_at: n.lockedAt });
    r.round_squad_snapshot_members.push(...squadRows({ snapshot_id: n.id }, n.squad));
  }
  for (const t of s.transfers)
    r.transfers.push({ id: t.id, team_id: t.teamId, round_id: t.roundId, out_child_id: t.outId, in_child_id: t.inId, scope: t.scope, status: t.status, idem_key: t.idemKey, created_at: t.at });
  for (const a of s.activities) r.activity_definitions.push({ id: a.id, league_id: L, name: a.name, points: a.points, recurrence: a.recurrence, counts_as_participation: a.countsAsParticipation, child_visible: a.childVisible, status: a.status, version: a.version });
  for (const v of s.activityVersions) r.activity_versions.push({ activity_id: v.activityId, version: v.version, name: v.name, points: v.points, counts_as_participation: v.countsAsParticipation, created_at: v.createdAt });
  for (const o of s.occurrences) r.activity_occurrences.push({ id: o.id, activity_id: o.activityId, round_id: o.roundId, occurs_on: o.date, title: o.title, instructions: o.instructions, published: o.published, points_override: o.pointsOverride });
  for (const p of s.participation)
    r.participation_records.push({ id: p.id, occurrence_id: p.occurrenceId, child_id: p.playerId, points: p.points, activity_version: p.activityVersion, counts_as_participation: p.countsAsParticipation, created_by: uuidOrNull(p.createdBy), created_at: p.createdAt, voided_at: p.voided?.at ?? null, voided_reason: p.voided?.reason ?? null, voided_by: uuidOrNull(p.voided?.by) });
  for (const a of s.adjustments) r.score_adjustments.push({ id: a.id, round_id: a.roundId, child_id: a.playerId, points: a.points, reason: a.reason, created_by: uuidOrNull(a.createdBy), created_at: a.createdAt, voided: a.voided });
  for (const c of s.chipActivations) r.chip_activations.push({ id: c.id, team_id: c.teamId, round_id: c.roundId, chip: c.chip, status: c.status, created_at: c.at });
  for (const b of s.freeHitBackups) r.free_hit_backups.push({ id: b.id, team_id: b.teamId, round_id: b.roundId, allowance: b.allowance, bank: b.bank, squad: b.squad, status: b.status });
  for (const p of s.playerResults) {
    r.player_round_results.push({ round_id: p.roundId, child_id: p.playerId, points: p.points });
    r.player_round_flags.push({ round_id: p.roundId, child_id: p.playerId, participated: p.participated });
  }
  for (const t of s.teamResults)
    r.team_round_results.push({ round_id: t.roundId, team_id: t.teamId, eligible: t.eligible, starter_points: t.starterPoints, captain_bonus: t.captainBonus, bench_points: t.benchPoints, deduction: t.deduction, total: t.total, multiplier: t.multiplier, recipient_id: t.recipientId, recipient_role: t.recipientRole, chip: t.chip });
  for (const a of s.audit) r.audit_logs.push({ id: a.id, league_id: L, at: a.at, actor: uuidOrNull(a.actorAccountId), action: a.action, entity: a.entity, entity_id: a.entityId, reason: a.reason, details: a.details });
  for (const [key, result] of Object.entries(s.idempotency)) r.idempotency_keys.push({ key: `${L}|${key}`, result: result ?? null });
  return r;
}

const cmp = (a: Row, b: Row, k: string) => String(a[k] ?? "").localeCompare(String(b[k] ?? ""));

function squadFrom(rows: Row[]): SquadState | null {
  if (!rows.length) return null;
  const by = (slot: string) => rows.filter((x) => x.slot === slot).sort((a, b) => (a.position as number) - (b.position as number)).map((x) => x.child_id as string);
  return {
    starters: by("starter"),
    subs: by("sub"),
    captainId: (rows.find((x) => x.is_captain)?.child_id as string) ?? null,
    viceId: (rows.find((x) => x.is_vice)?.child_id as string) ?? null,
  };
}

/** Leagues in a stable order (oldest first): the first one is the default competition. */
export function orderedLeagues(r: Rows): Row[] {
  return [...r.leagues].sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || String(a.id).localeCompare(String(b.id)));
}

/**
 * Keeps only the rows that belong to ONE league (competition). Every competition is fully separate: its own children,
 * classes, staff, rounds, points, activities, settings and card template. Accounts may belong to several leagues (a super admin).
 */
export function scopeRows(r: Rows, leagueId?: string): Rows {
  const league = orderedLeagues(r).find((l) => l.id === leagueId) ?? orderedLeagues(r)[0];
  const L = league.id;
  const out: Rows = Object.fromEntries(TABLES.map((t) => [t.name, [] as Row[]]));
  const get = (t: string) => r[t] ?? [];
  const ids = (rows: Row[], k = "id") => new Set(rows.map((x) => x[k] as string));
  const by = (t: string, k: string, set: Set<string>) => get(t).filter((x) => set.has(x[k] as string));
  out.leagues = [league];
  out.grades = get("grades").filter((x) => x.league_id === L);
  out.classes = get("classes").filter((x) => x.league_id === L);
  out.staff_teams = get("staff_teams").filter((x) => x.league_id === L);
  const staff = ids(out.staff_teams);
  out.staff_team_classes = by("staff_team_classes", "team_id", staff);
  out.staff_team_grades = by("staff_team_grades", "team_id", staff);
  out.league_memberships = get("league_memberships").filter((x) => x.league_id === L);
  out.membership_classes = get("membership_classes").filter((x) => x.league_id === L);
  out.membership_grades = get("membership_grades").filter((x) => x.league_id === L);
  const users = ids(out.league_memberships, "user_id");
  out.profiles = by("profiles", "id", users);
  out.seasons = get("seasons").filter((x) => x.league_id === L);
  const seasons = ids(out.seasons);
  out.season_card_templates = by("season_card_templates", "season_id", seasons);
  out.children = get("children").filter((x) => x.league_id === L);
  const kids = ids(out.children);
  out.guardian_child_links = by("guardian_child_links", "child_id", kids);
  out.child_invites = by("child_invites", "child_id", kids);
  out.season_players = by("season_players", "season_id", seasons);
  out.player_photo_uploads = by("player_photo_uploads", "child_id", kids);
  out.fantasy_teams = by("fantasy_teams", "season_id", seasons);
  const teams = ids(out.fantasy_teams);
  out.team_squad_members = by("team_squad_members", "team_id", teams);
  out.team_drafts = by("team_drafts", "team_id", teams);
  out.rounds = by("rounds", "season_id", seasons);
  const rounds = ids(out.rounds);
  out.round_squad_snapshots = by("round_squad_snapshots", "round_id", rounds);
  out.round_squad_snapshot_members = by("round_squad_snapshot_members", "snapshot_id", ids(out.round_squad_snapshots));
  out.transfers = by("transfers", "round_id", rounds);
  out.activity_definitions = get("activity_definitions").filter((x) => x.league_id === L);
  const acts = ids(out.activity_definitions);
  out.activity_versions = by("activity_versions", "activity_id", acts);
  out.activity_occurrences = by("activity_occurrences", "activity_id", acts);
  out.participation_records = by("participation_records", "occurrence_id", ids(out.activity_occurrences));
  for (const t of ["score_adjustments", "chip_activations", "free_hit_backups", "player_round_results", "player_round_flags", "team_round_results"]) out[t] = by(t, "round_id", rounds);
  out.audit_logs = get("audit_logs").filter((x) => x.league_id === L);
  // keys are stored as "<league id>|<key>"; keys without a prefix (older data) belong to the oldest competition
  const oldest = orderedLeagues(r)[0].id === L;
  out.idempotency_keys = get("idempotency_keys").filter((k) => (String(k.key).includes("|") ? String(k.key).startsWith(`${L}|`) : oldest));
  return out;
}

export function fromRows(all: Rows, leagueId?: string): State {
  const r = scopeRows(all, leagueId);
  const league = r.leagues[0];
  const season = r.seasons.find((x) => x.league_id === league.id) ?? r.seasons[0];
  const sid = season.id as string;
  const links = r.guardian_child_links;
  const memberships = new Map(r.league_memberships.map((m) => [m.user_id as string, m]));
  const accounts: Account[] = r.profiles
    .filter((p) => memberships.has(p.id as string))
    .sort((a, b) => cmp(a, b, "created_at") || cmp(a, b, "id"))
    .map((p) => {
      const m = memberships.get(p.id as string)!;
      return {
        id: p.id as string,
        username: ((p.username ?? p.display_name) as string) ?? "",
        passwordHash: "", // credentials live in Supabase Auth
        role: (m.role === "superadmin" ? "superadmin" : m.role === "admin" ? "admin" : "guardian") as "superadmin" | "admin" | "guardian",
        childIds: links.filter((l) => l.user_id === p.id).map((l) => l.child_id as string),
        staffTeamId: (m.staff_team_id as string) ?? null,
        classIds: r.membership_classes.filter((x) => x.user_id === p.id).map((x) => x.class_id as string),
        gradeIds: r.membership_grades.filter((x) => x.user_id === p.id).map((x) => x.grade_id as string),
        disabled: !!m.disabled,
        createdAt: iso(p.created_at),
      };
    });
  const avail = new Map(r.season_players.filter((x) => x.season_id === sid).map((x) => [x.child_id as string, !!x.available]));
  const pending = new Map(r.player_photo_uploads.filter((x) => x.status === "pending").map((x) => [x.child_id as string, x.storage_path as string]));
  const teamsRows = r.fantasy_teams.filter((t) => t.season_id === sid);
  const members = (key: string, id: string, scope?: string) => r[key === "t" ? "team_squad_members" : "round_squad_snapshot_members"].filter((m) => (key === "t" ? m.team_id === id && m.scope === scope : m.snapshot_id === id));
  const roundIds = new Set(r.rounds.filter((x) => x.season_id === sid).map((x) => x.id as string));
  const drafts = new Map(r.team_drafts.map((d) => [d.team_id as string, d.squad as SquadState]));
  const flags = new Map(r.player_round_flags.map((f) => [`${f.round_id}:${f.child_id}`, !!f.participated]));
  const actIds = new Set(r.activity_definitions.map((a) => a.id as string));

  return {
    schemaVersion: 1,
    league: { id: league.id as string, name: league.name as string, codePrefix: ((league.code_prefix as string) ?? "") || undefined },
    season: {
      id: sid,
      name: season.name as string,
      startDate: season.starts_on as string,
      endDate: season.ends_on as string,
      budget: season.budget as number,
      playerPrice: season.player_price as number,
      squadSize: season.squad_size as number,
      starters: season.starters as number,
      subs: season.subs as number,
      allowSelfSelect: !!season.allow_self_select,
      freeTransfersPerRound: season.free_transfers_per_round as number,
      extraTransferPenalty: season.extra_transfer_penalty as number,
      maxBankedTransfers: season.max_banked_transfers as number,
      chips: season.chip_rules as State["season"]["chips"],
      lateRegistration: !!season.late_registration,
      photoApproval: !!season.photo_approval,
      maxUploadMb: season.max_upload_mb as number,
      cardTemplateVersion: season.card_template_version as number,
      priceStep: (season.price_step as number) ?? 0,
      maxPriceBonus: (season.max_price_bonus as number) ?? 0,
      classLeagues: !!season.class_leagues,
      captainIsManager: season.captain_is_manager === undefined ? true : !!season.captain_is_manager,
      sheetId: (season.sheet_id as string) ?? null,
      sheetSyncedAt: season.sheet_synced_at ? iso(season.sheet_synced_at) : null,
    },
    grades: r.grades.filter((g) => g.league_id === league.id).sort((a, b) => (a.position as number) - (b.position as number)).map((g) => ({ id: g.id as string, name: g.name as string, level: g.level as number, position: g.position as number })),
    classes: r.classes.filter((k) => k.league_id === league.id).sort((a, b) => (a.position as number) - (b.position as number)).map((k) => ({ id: k.id as string, name: k.name as string, gradeId: k.grade_id as string, letter: k.letter as string, position: k.position as number })),
    cardTemplates: r.season_card_templates
      .filter((t) => t.season_id === sid)
      .sort((a, b) => (a.version as number) - (b.version as number))
      .map((t) => ({ version: t.version as number, overall: t.overall as number, stats: { pac: t.pac, sho: t.sho, pas: t.pas, dri: t.dri, def: t.def, phy: t.phy } as never, frame: t.frame as never, createdAt: iso(t.created_at) })),
    children: r.children
      .filter((c) => c.league_id === league.id)
      .sort((a, b) => cmp(a, b, "created_at") || cmp(a, b, "id"))
      .map((c) => ({
        id: c.id as string,
        code: c.code as string,
        classId: (c.class_id as string) ?? null,
        isServant: !!c.is_servant,
        displayName: c.display_name as string,
        avatarPreset: c.avatar_preset as number,
        available: avail.get(c.id as string) ?? true,
        archived: !!c.archived,
        photo: { approvedPath: (c.approved_photo_path as string) ?? null, pendingPath: pending.get(c.id as string) ?? null, rev: c.photo_rev as number },
        createdAt: iso(c.created_at),
      })),
    accounts,
    staffTeams: r.staff_teams.filter((g) => g.league_id === league.id).sort((a, b) => String(a.name).localeCompare(String(b.name))).map((g) => ({ id: g.id as string, name: g.name as string, classIds: r.staff_team_classes.filter((x) => x.team_id === g.id).map((x) => x.class_id as string), gradeIds: r.staff_team_grades.filter((x) => x.team_id === g.id).map((x) => x.grade_id as string) })),
    invites: r.child_invites
      .sort((a, b) => cmp(a, b, "created_at") || cmp(a, b, "id"))
      .map((i) => ({ id: i.id as string, childId: i.child_id as string, codeHash: i.code_hash as string, expiresAt: iso(i.expires_at), usedAt: isoOrNull(i.used_at), createdBy: (i.created_by as string) ?? "", createdAt: iso(i.created_at) })),
    teams: teamsRows
      .sort((a, b) => cmp(a, b, "created_at") || cmp(a, b, "id"))
      .map((t) => ({
        id: t.id as string,
        name: t.name as string,
        badge: t.badge as string,
        managerChildId: t.manager_child_id as string,
        squad: squadFrom(members("t", t.id as string, "permanent")),
        tempSquad: squadFrom(members("t", t.id as string, "freehit")),
        draft: drafts.get(t.id as string) ?? null,
        allowance: t.allowance as number,
        bank: t.bank as number,
        tempBank: (t.temp_bank as number) ?? null,
        archived: !!t.archived,
        createdAt: iso(t.created_at),
      })),
    rounds: r.rounds
      .filter((x) => x.season_id === sid)
      .sort((a, b) => (a.number as number) - (b.number as number))
      .map((x) => ({ id: x.id as string, number: x.number as number, name: x.name as string, startsAt: iso(x.starts_at), endsAt: iso(x.ends_at), deadlineAt: iso(x.deadline_at), status: x.status as never, lockedAt: isoOrNull(x.locked_at), finalizedAt: isoOrNull(x.finalized_at), cardTemplateVersion: (x.card_template_version as number) ?? null, playerPrice: (x.player_price as number) ?? null })),
    activities: r.activity_definitions.map((a) => ({ id: a.id as string, name: a.name as string, points: a.points as number, recurrence: a.recurrence as never, countsAsParticipation: !!a.counts_as_participation, childVisible: !!a.child_visible, status: a.status as never, version: a.version as number })),
    activityVersions: r.activity_versions.map((v) => ({ activityId: v.activity_id as string, version: v.version as number, name: v.name as string, points: v.points as number, countsAsParticipation: !!v.counts_as_participation, createdAt: iso(v.created_at) })),
    occurrences: r.activity_occurrences
      .filter((o) => actIds.has(o.activity_id as string))
      .map((o) => ({ id: o.id as string, activityId: o.activity_id as string, roundId: o.round_id as string, date: o.occurs_on as string, title: o.title as string, instructions: o.instructions as string, published: !!o.published, pointsOverride: (o.points_override as number) ?? null })),
    participation: r.participation_records
      .sort((a, b) => cmp(a, b, "created_at") || cmp(a, b, "id"))
      .map((p) => ({ id: p.id as string, occurrenceId: p.occurrence_id as string, playerId: p.child_id as string, points: p.points as number, activityVersion: p.activity_version as number, countsAsParticipation: !!p.counts_as_participation, createdAt: iso(p.created_at), createdBy: (p.created_by as string) ?? "system", voided: p.voided_at ? { reason: (p.voided_reason as string) ?? "", at: iso(p.voided_at), by: (p.voided_by as string) ?? "system" } : null })),
    adjustments: r.score_adjustments.map((a) => ({ id: a.id as string, roundId: a.round_id as string, playerId: a.child_id as string, points: a.points as number, reason: a.reason as string, createdAt: iso(a.created_at), createdBy: (a.created_by as string) ?? "system", voided: !!a.voided })),
    transfers: r.transfers
      .filter((t) => roundIds.has(t.round_id as string))
      .sort((a, b) => cmp(a, b, "created_at") || cmp(a, b, "id"))
      .map((t) => ({ id: t.id as string, teamId: t.team_id as string, roundId: t.round_id as string, outId: t.out_child_id as string, inId: t.in_child_id as string, scope: t.scope as never, status: t.status as never, idemKey: t.idem_key as string, at: iso(t.created_at) })),
    chipActivations: r.chip_activations.sort((a, b) => cmp(a, b, "created_at") || cmp(a, b, "id")).map((c) => ({ id: c.id as string, teamId: c.team_id as string, roundId: c.round_id as string, chip: c.chip as ChipType, status: c.status as never, at: iso(c.created_at) })),
    freeHitBackups: r.free_hit_backups.map((b) => ({ id: b.id as string, teamId: b.team_id as string, roundId: b.round_id as string, squad: b.squad as SquadState, allowance: b.allowance as number, bank: b.bank as number, status: b.status as never })),
    snapshots: r.round_squad_snapshots.map((n) => ({
      id: n.id as string,
      roundId: n.round_id as string,
      teamId: n.team_id as string,
      eligible: !!n.eligible,
      ineligibleReason: (n.ineligible_reason as string) ?? null,
      squad: squadFrom(members("s", n.id as string)),
      chip: (n.chip as ChipType) ?? null,
      freeAvailable: n.free_available as number,
      transfersCounted: n.transfers_counted as number,
      deduction: n.deduction as number,
      playerPrice: n.player_price as number,
      cardTemplateVersion: n.card_template_version as number,
      lockedAt: iso(n.locked_at),
    })),
    playerResults: r.player_round_results.map((p) => ({ roundId: p.round_id as string, playerId: p.child_id as string, points: p.points as number, participated: flags.get(`${p.round_id}:${p.child_id}`) ?? false })),
    teamResults: r.team_round_results.map((t) => ({ roundId: t.round_id as string, teamId: t.team_id as string, eligible: !!t.eligible, starterPoints: t.starter_points as number, captainBonus: t.captain_bonus as number, benchPoints: t.bench_points as number, deduction: t.deduction as number, total: t.total as number, multiplier: t.multiplier as number, recipientId: (t.recipient_id as string) ?? null, recipientRole: (t.recipient_role as never) ?? null, chip: (t.chip as ChipType) ?? null })),
    idempotency: Object.fromEntries(r.idempotency_keys.map((k) => [String(k.key).replace(`${league.id}|`, ""), k.result])),
    audit: r.audit_logs.sort((a, b) => cmp(a, b, "at") || cmp(a, b, "id")).map((a) => ({ id: a.id as string, at: iso(a.at), actorAccountId: (a.actor as string) ?? null, action: a.action as string, entity: a.entity as string, entityId: (a.entity_id as string) ?? null, reason: (a.reason as string) ?? null, details: (a.details as Record<string, unknown>) ?? {} })),
  };
}
