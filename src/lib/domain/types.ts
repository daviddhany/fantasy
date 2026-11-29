// Pure domain types. Everything here is JSON-serialisable so the same shapes can be
// persisted by the local demo store and mirrored by the Postgres schema.

export const CHIPS = ["FH", "WC", "TC", "BB"] as const;
export type ChipType = (typeof CHIPS)[number];
export type RoundStatus = "upcoming" | "open" | "locked" | "finalized";

export interface CardStats {
  pac: number;
  sho: number;
  pas: number;
  dri: number;
  def: number;
  phy: number;
}

export const CARD_FRAMES = ["gold", "emerald", "royal"] as const;
export type CardFrame = (typeof CARD_FRAMES)[number];

/** One shared template for the whole season. Versioned: edits append a new version. */
export interface CardTemplate {
  version: number;
  overall: number;
  stats: CardStats;
  frame: CardFrame;
  createdAt: string;
}

export interface ChipRule {
  enabled: boolean;
  usesPerSeason: number;
}

export interface SeasonSettings {
  id: string;
  name: string;
  startDate: string; // YYYY-MM-DD (Africa/Cairo calendar date)
  endDate: string;
  budget: number;
  playerPrice: number;
  squadSize: number;
  starters: number;
  subs: number;
  allowSelfSelect: boolean;
  freeTransfersPerRound: number;
  extraTransferPenalty: number;
  maxBankedTransfers: number;
  chips: Record<ChipType, ChipRule>;
  lateRegistration: boolean;
  photoApproval: boolean;
  maxUploadMb: number;
  cardTemplateVersion: number;
  /** Price rises by 1 credit for every `priceStep` finalized fantasy points, up to `maxPriceBonus` extra. 0 = flat prices. */
  priceStep: number;
  maxPriceBonus: number;
  /** Teams pick friends from their own class and are ranked inside it (an "all classes" view stays available). */
  classLeagues: boolean;
  /** the owner of the team (the child, or the servant) must be in the starting five and be its captain */
  captainIsManager: boolean;
  /** Google Sheet that is kept in sync (id only). */
  sheetId: string | null;
  sheetSyncedAt: string | null;
}

/** A class (الفصل) the kids are split into. */
/** A school year (سنة خامسة / سادسة). Children of one grade see each other; grades never see one another. */
export interface Grade {
  id: string;
  name: string;
  /** the number children know it by (5, 6): used by the Excel import */
  level: number;
  position: number;
}

export interface ClassGroup {
  id: string;
  name: string;
  gradeId: string;
  /** single letter used in codes: A-001 */
  letter: string;
  position: number;
}

export interface ChildPhoto {
  approvedPath: string | null;
  pendingPath: string | null;
  /** bumps on every change so URLs bust caches */
  rev: number;
}

/** A child profile. Selectable as a player; may also own a team (manager). */
export interface Child {
  id: string;
  /** short unique code (A-001), also the login username in lowercase without the dash */
  code: string;
  classId: string | null;
  /** a servant: has a card and attendance like a child, but only servants' teams can pick servants (and servants pick only servants) */
  isServant: boolean;
  displayName: string;
  avatarPreset: number;
  /** false => cannot be newly bought (inactive) */
  available: boolean;
  archived: boolean;
  photo: ChildPhoto;
  createdAt: string;
}

/** A group of servants (فريق الخدام) that is responsible for one or more classes. */
export interface StaffTeam {
  id: string;
  name: string;
  classIds: string[];
  /** whole school years: every class of these grades (including classes added later) */
  gradeIds?: string[];
}

export interface Account {
  id: string;
  username: string;
  passwordHash: string;
  role: "superadmin" | "admin" | "guardian";
  /** guardian_child_links: the ONLY child profiles this account may manage */
  childIds: string[];
  /** servants only: the group they belong to */
  staffTeamId: string | null;
  /** servants only: classes they are responsible for directly (added to their group's classes). Empty + no group = all classes. */
  classIds: string[];
  /** servants only: whole school years they are responsible for (every class of the grade) */
  gradeIds?: string[];
  disabled: boolean;
  createdAt: string;
}

export interface Invite {
  id: string;
  childId: string;
  codeHash: string;
  expiresAt: string;
  usedAt: string | null;
  createdBy: string;
  createdAt: string;
}

export type Recurrence = "weekly" | "fortnightly" | "monthly" | "custom";
export type ActivityStatus = "active" | "disabled" | "archived";

export interface ActivityDefinition {
  id: string;
  name: string;
  points: number;
  recurrence: Recurrence;
  countsAsParticipation: boolean;
  /** Only child-visible activities (the published challenge) may be named in child views. */
  childVisible: boolean;
  status: ActivityStatus;
  version: number;
}

/** Immutable history of scoring rules. Participation records point at (activityId, version). */
export interface ActivityVersion {
  activityId: string;
  version: number;
  name: string;
  points: number;
  countsAsParticipation: boolean;
  createdAt: string;
}

export interface ActivityOccurrence {
  id: string;
  activityId: string;
  roundId: string;
  date: string; // YYYY-MM-DD
  title: string;
  instructions: string;
  published: boolean;
  /** extra points that apply to just this occurrence, null = use rule points */
  pointsOverride: number | null;
}

export interface ParticipationRecord {
  id: string;
  occurrenceId: string;
  playerId: string;
  points: number;
  activityVersion: number;
  countsAsParticipation: boolean;
  createdAt: string;
  createdBy: string;
  voided: { reason: string; at: string; by: string } | null;
}

/** Manual adjustment. Never counts as participation. */
export interface ScoreAdjustment {
  id: string;
  roundId: string;
  playerId: string;
  points: number;
  reason: string;
  createdAt: string;
  createdBy: string;
  voided: boolean;
}

export interface Round {
  id: string;
  number: number;
  name: string;
  startsAt: string; // UTC ISO
  endsAt: string;
  deadlineAt: string;
  status: RoundStatus;
  lockedAt: string | null;
  finalizedAt: string | null;
  /** frozen when the round locks, so history shows the context it was played in */
  cardTemplateVersion: number | null;
  playerPrice: number | null;
}

export interface SquadState {
  starters: string[];
  subs: string[];
  captainId: string | null;
  viceId: string | null;
}

export interface FantasyTeam {
  id: string;
  name: string;
  badge: string;
  managerChildId: string;
  /** permanent squad; null until first confirmed */
  squad: SquadState | null;
  /** Free Hit working squad (null unless FH is active) */
  tempSquad: SquadState | null;
  /** server-side saved, unconfirmed edits */
  draft: SquadState | null;
  /** free transfers available in the current editable round */
  allowance: number;
  /** credits left for the permanent squad / the Free Hit squad */
  bank: number;
  tempBank: number | null;
  archived: boolean;
  createdAt: string;
}

export interface TransferEntry {
  id: string;
  teamId: string;
  roundId: string;
  outId: string;
  inId: string;
  scope: "permanent" | "freehit";
  status: "confirmed" | "voided";
  idemKey: string;
  at: string;
}

export interface ChipActivation {
  id: string;
  teamId: string;
  roundId: string;
  chip: ChipType;
  status: "active" | "cancelled" | "consumed";
  at: string;
}

export interface FreeHitBackup {
  id: string;
  teamId: string;
  roundId: string;
  squad: SquadState;
  allowance: number;
  bank: number;
  status: "held" | "restored";
}

export interface RoundSnapshot {
  id: string;
  roundId: string;
  teamId: string;
  eligible: boolean;
  ineligibleReason: string | null;
  squad: SquadState | null;
  chip: ChipType | null;
  freeAvailable: number;
  transfersCounted: number;
  deduction: number;
  playerPrice: number;
  cardTemplateVersion: number;
  lockedAt: string;
}

export interface PlayerRoundResult {
  roundId: string;
  playerId: string;
  points: number;
  participated: boolean;
}

export interface TeamRoundResult {
  roundId: string;
  teamId: string;
  eligible: boolean;
  starterPoints: number;
  captainBonus: number;
  benchPoints: number;
  deduction: number;
  total: number;
  multiplier: number;
  recipientId: string | null;
  recipientRole: "captain" | "vice" | null;
  chip: ChipType | null;
}

export interface AuditLog {
  id: string;
  at: string;
  actorAccountId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  reason: string | null;
  details: Record<string, unknown>;
}

export interface State {
  schemaVersion: 1;
  /** codePrefix: put in front of the usernames of this competition's children (keeps logins unique across competitions) */
  league: { id: string; name: string; codePrefix?: string };
  season: SeasonSettings;
  cardTemplates: CardTemplate[];
  grades: Grade[];
  classes: ClassGroup[];
  staffTeams: StaffTeam[];
  children: Child[];
  accounts: Account[];
  invites: Invite[];
  teams: FantasyTeam[];
  rounds: Round[];
  activities: ActivityDefinition[];
  activityVersions: ActivityVersion[];
  occurrences: ActivityOccurrence[];
  participation: ParticipationRecord[];
  adjustments: ScoreAdjustment[];
  transfers: TransferEntry[];
  chipActivations: ChipActivation[];
  freeHitBackups: FreeHitBackup[];
  snapshots: RoundSnapshot[];
  playerResults: PlayerRoundResult[];
  teamResults: TeamRoundResult[];
  idempotency: Record<string, unknown>;
  audit: AuditLog[];
}

export interface Ctx {
  now: Date;
  actorAccountId: string | null;
}
