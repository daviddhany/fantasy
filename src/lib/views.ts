import {
  CHIP_NAMES_AR,
  canViewChild,
  gradeIdOfChild,
  chipAvailability,
  currentRound,
  currentTemplate,
  editableRound,
  rankRows,
  seasonTotals,
  sortedRounds,
  squadIds,
  visiblePhotoPath,
  activeChip,
  type CardFrame,
  type CardStats,
  type Child,
  type ChipType,
  type Round,
  type SquadState,
  playerPrices,
  type State,
} from "./domain";

// Child-facing view models. These are the ONLY shapes sent to child pages / client components.
// They never contain activity names, attendance, participation flags or individual records.

export interface Viewer {
  accountId: string;
  isAdmin: boolean;
  childIds: string[];
  activeChildId: string | null;
}

export interface SharedCard {
  overall: number;
  stats: CardStats;
  frame: CardFrame;
  price: number;
  version: number;
}

export interface CardVM {
  id: string;
  name: string;
  avatarPreset: number;
  photoUrl: string | null;
  /** only ever the owner/admin sees this; others get false */
  photoPending: boolean;
  /** today's price: the shared base price + a small bonus for players with more finalized points */
  price: number;
  classId: string | null;
  /** true when the photo is a background-removed cut-out (drawn over the card artwork, not in a window) */
  photoCutout: boolean;
  /** fantasy points earned (aggregate). Never affects the shared decorative stats. */
  seasonPoints: number;
  roundPoints: number;
  available: boolean;
}

export function sharedCard(state: State, templateVersion?: number | null, price?: number | null): SharedCard {
  const t = currentTemplate(state, templateVersion ?? undefined);
  return { overall: t.overall, stats: t.stats, frame: t.frame, price: price ?? state.season.playerPrice, version: t.version };
}

export const publishedRounds = (state: State) => sortedRounds(state).filter((r) => r.status === "locked" || r.status === "finalized");

export function latestScoredRound(state: State): Round | null {
  const p = publishedRounds(state);
  return p[p.length - 1] ?? null;
}

function pointsMaps(state: State) {
  const pub = new Set(publishedRounds(state).map((r) => r.id));
  const season = new Map<string, number>();
  const byRound = new Map<string, number>();
  for (const r of state.playerResults) {
    if (!pub.has(r.roundId)) continue;
    season.set(r.playerId, (season.get(r.playerId) ?? 0) + r.points);
    byRound.set(`${r.roundId}:${r.playerId}`, r.points);
  }
  return { season, byRound, prices: playerPrices(state) };
}

export function cardVM(
  state: State,
  viewer: Viewer,
  c: Child,
  maps = pointsMaps(state),
  roundId: string | null = latestScoredRound(state)?.id ?? null,
): CardVM {
  const path = visiblePhotoPath(c, { isAdmin: viewer.isAdmin, ownsChild: viewer.childIds.includes(c.id) });
  return {
    id: c.id,
    name: c.displayName,
    avatarPreset: c.avatarPreset,
    photoUrl: path ? `/api/photos/${c.id}?v=${c.photo.rev}` : null,
    photoCutout: !!path && path.endsWith(".cutout.webp"),
    photoPending: !!c.photo.pendingPath && (viewer.isAdmin || viewer.childIds.includes(c.id)),
    price: maps.prices.get(c.id) ?? state.season.playerPrice,
    classId: c.classId,
    seasonPoints: maps.season.get(c.id) ?? 0,
    roundPoints: roundId ? maps.byRound.get(`${roundId}:${c.id}`) ?? 0 : 0,
    available: c.available,
  };
}

export function allCards(state: State, viewer: Viewer, roundId?: string | null): Record<string, CardVM> {
  const maps = pointsMaps(state);
  const out: Record<string, CardVM> = {};
  for (const c of state.children) if (!c.archived) out[c.id] = cardVM(state, viewer, c, maps, roundId);
  return out;
}

export interface RoundInfo {
  id: string;
  number: number;
  name: string;
  status: Round["status"];
  deadlineAt: string;
  startsAt: string;
  endsAt: string;
  editable: boolean;
}

export const roundInfo = (state: State, r: Round, now: Date): RoundInfo => ({
  id: r.id,
  number: r.number,
  name: r.name,
  status: r.status,
  deadlineAt: r.deadlineAt,
  startsAt: r.startsAt,
  endsAt: r.endsAt,
  editable: r.status === "open" && now.getTime() < new Date(r.deadlineAt).getTime(),
});

/** `classId`: only teams whose manager is in that class (null = everyone). */
/** `servants`: the servants' own table instead of the children's. */
export function standingsRows(state: State, mineTeamId: string | null, classId: string | null = null, onlyRoundId: string | null = null, servants = false, gradeId: string | null = null) {
  const totals = seasonTotals(state);
  const latest = onlyRoundId ? publishedRounds(state).find((r) => r.id === onlyRoundId) ?? latestScoredRound(state) : latestScoredRound(state);
  const children = new Map(state.children.map((c) => [c.id, c]));
  const rows = state.teams
    .filter((t) => !t.archived && !!children.get(t.managerChildId)?.isServant === servants && (!classId || children.get(t.managerChildId)?.classId === classId) && (!gradeId || gradeIdOfChild(state, t.managerChildId) === gradeId))
    .map((t) => ({
      id: t.id,
      name: t.name,
      badge: t.badge,
      manager: children.get(t.managerChildId)?.displayName ?? "",
      total: onlyRoundId && latest ? state.teamResults.find((r) => r.roundId === latest.id && r.teamId === t.id)?.total ?? 0 : totals.get(t.id)?.total ?? 0,
      roundTotal: latest ? state.teamResults.find((r) => r.roundId === latest.id && r.teamId === t.id)?.total ?? 0 : 0,
      mine: t.id === mineTeamId,
    }));
  const provisional = publishedRounds(state).some((r) => r.status !== "finalized");
  return { rows: rankRows(rows), provisional, latestRound: latest ? { id: latest.id, name: latest.name, number: latest.number } : null };
}

export function dashboardVM(state: State, viewer: Viewer, now: Date) {
  const child = state.children.find((c) => c.id === viewer.activeChildId) ?? null;
  const team = state.teams.find((t) => t.managerChildId === viewer.activeChildId && !t.archived) ?? null;
  const round = currentRound(state, now);
  const myClass = state.season.classLeagues ? child?.classId ?? null : null;
  const { rows, provisional } = standingsRows(state, team?.id ?? null, myClass, null, !!child?.isServant, child && !child.isServant ? gradeIdOfChild(state, child.id) : null);
  const mine = rows.find((r) => r.row.mine);
  const latest = latestScoredRound(state);
  const chip = team && round ? activeChip(state, team.id, round.id)?.chip ?? null : null;
  const squad = team ? (chip === "FH" ? team.tempSquad ?? team.squad : team.squad) : null;
  const size = state.season.squadSize;
  const challenge = state.occurrences
    .filter((o) => o.published && state.activities.find((a) => a.id === o.activityId && a.childVisible && a.status === "active"))
    .map((o) => ({ o, r: state.rounds.find((x) => x.id === o.roundId)! }))
    .filter(({ r }) => r.status === "open" || r.status === "upcoming")
    .sort((a, b) => a.r.number - b.r.number)[0];
  return {
    childName: child?.displayName ?? "",
    team: team ? { id: team.id, name: team.name, badge: team.badge } : null,
    round: round ? roundInfo(state, round, now) : null,
    roundPoints: mine ? mine.row.roundTotal : 0,
    latestRoundName: latest?.name ?? null,
    seasonPoints: mine?.row.total ?? 0,
    rank: mine?.rank ?? null,
    tied: mine?.tied ?? false,
    teamsCount: rows.length,
    provisional,
    budgetRemaining: team ? (chip === "FH" ? team.tempBank ?? team.bank : team.bank) : state.season.budget,
    className: state.classes.find((k) => k.id === child?.classId)?.name ?? null,
    squadCount: squadIds(squad).length,
    squadSize: size,
    chip,
    challenge: challenge
      ? {
          title: challenge.o.title,
          instructions: challenge.o.instructions,
          date: challenge.o.date,
          roundName: challenge.r.name,
          points: challenge.o.pointsOverride ?? state.activities.find((a) => a.id === challenge.o.activityId)!.points,
        }
      : null,
  };
}

export const CHIP_INFO: Record<ChipType, { name: string; short: string; desc: string }> = {
  FH: { name: CHIP_NAMES_AR.FH, short: "FH", desc: "غيّر فريقك براحتك لجولة واحدة من غير خصم نقاط، وبعدها فريقك الأصلي يرجع زي ما كان." },
  WC: { name: CHIP_NAMES_AR.WC, short: "WC", desc: "غيّر أي عدد من اللاعبين من غير خصم نقاط، والتغييرات بتفضل دايمة." },
  TC: { name: CHIP_NAMES_AR.TC, short: "TC", desc: "القائد بياخد ×3 بدل ×2 في الجولة دي." },
  BB: { name: CHIP_NAMES_AR.BB, short: "BB", desc: "نقاط كل اللاعبين اللي على الدكة بتتضاف لفريقك في الجولة دي." },
};

export function teamVM(state: State, viewer: Viewer, teamId: string, now: Date) {
  const team = state.teams.find((t) => t.id === teamId && !t.archived);
  if (!team) return null;
  const round = currentRound(state, now);
  const editable = editableRound(state, now);
  const chip = editable ? activeChip(state, team.id, editable.id)?.chip ?? null : null;
  const s = state.season;
  const squad: SquadState | null = chip === "FH" ? team.tempSquad ?? team.squad : team.squad;
  const managerIsServant = !!state.children.find((c) => c.id === team.managerChildId)?.isServant;
  return {
    team: { id: team.id, name: team.name, badge: team.badge, managerChildId: team.managerChildId },
    round: round ? roundInfo(state, round, now) : null,
    editable: !!editable,
    lateRegistration: s.lateRegistration && !team.squad,
    squad,
    permanentSquad: team.squad,
    draft: team.draft,
    chip,
    chips: Object.fromEntries(
      (Object.entries(chipAvailability(state, team.id)) as [ChipType, { enabled: boolean; left: number }][]).map(([k, v]) => [k, { ...v, ...CHIP_INFO[k] }]),
    ) as Record<ChipType, { enabled: boolean; left: number; name: string; short: string; desc: string }>,
    allowance: team.allowance,
    bank: chip === "FH" ? team.tempBank ?? team.bank : team.bank,
    classId: state.children.find((c) => c.id === team.managerChildId)?.classId ?? null,
    settings: {
      classLeagues: s.classLeagues,
      squadSize: s.squadSize,
      starters: s.starters,
      subs: s.subs,
      budget: s.budget,
      price: s.playerPrice,
      allowSelfSelect: s.allowSelfSelect,
      captainIsManager: s.captainIsManager,
      penalty: s.extraTransferPenalty,
      freePerRound: s.freeTransfersPerRound,
      maxBank: s.maxBankedTransfers,
    },
    card: sharedCard(state),
    scoredRoundName: latestScoredRound(state)?.name ?? null,
    // children pick children, servants pick servants: only the manager's own group is on the market
    players: Object.fromEntries(Object.entries(allCards(state, viewer)).filter(([id]) => !!state.children.find((c) => c.id === id)?.isServant === managerIsServant && gradeIdOfChild(state, id) === gradeIdOfChild(state, team.managerChildId))),
  };
}

/** A published, read-only squad for a locked/finalized round, with a child-safe score breakdown. */
export function historyVM(state: State, viewer: Viewer, teamId: string, roundId: string) {
  const round = state.rounds.find((r) => r.id === roundId);
  const team = state.teams.find((t) => t.id === teamId);
  if (!round || !team) return null;
  if (round.status !== "locked" && round.status !== "finalized") return null; // never expose pending selections
  if (!canViewChild(state, viewer, team.managerChildId)) return null; // another grade's team does not exist for you
  const snap = state.snapshots.find((s) => s.roundId === roundId && s.teamId === teamId);
  const res = state.teamResults.find((r) => r.roundId === roundId && r.teamId === teamId);
  if (!snap) return null;
  const cards = allCards(state, viewer, roundId);
  const name = (id: string | null) => (id ? state.children.find((c) => c.id === id)?.displayName ?? "" : null);
  return {
    round: { id: round.id, name: round.name, number: round.number, status: round.status },
    team: { id: team.id, name: team.name, badge: team.badge, manager: name(team.managerChildId) },
    eligible: snap.eligible,
    squad: snap.squad,
    chip: snap.chip,
    card: sharedCard(state, snap.cardTemplateVersion, snap.playerPrice),
    players: cards,
    provisional: round.status !== "finalized",
    breakdown: res && res.eligible
      ? {
          starterPoints: res.starterPoints,
          captainBonus: res.captainBonus,
          multiplier: res.multiplier,
          recipientName: name(res.recipientId),
          recipientRole: res.recipientRole,
          benchPoints: res.benchPoints,
          deduction: res.deduction,
          total: res.total,
        }
      : null,
  };
}

export function challengesVM(state: State) {
  const items = state.occurrences
    .filter((o) => o.published)
    .map((o) => ({ o, a: state.activities.find((x) => x.id === o.activityId), r: state.rounds.find((x) => x.id === o.roundId) }))
    .filter((x) => x.a?.childVisible && x.a.status === "active" && x.r)
    .sort((a, b) => a.r!.number - b.r!.number)
    .map(({ o, a, r }) => ({
      id: o.id,
      title: o.title,
      instructions: o.instructions,
      date: o.date,
      points: o.pointsOverride ?? a!.points,
      roundName: r!.name,
      roundStatus: r!.status,
    }));
  const rounds = sortedRounds(state).map((r) => ({ id: r.id, number: r.number, name: r.name, status: r.status, startsAt: r.startsAt, endsAt: r.endsAt, deadlineAt: r.deadlineAt }));
  return { items, rounds };
}
