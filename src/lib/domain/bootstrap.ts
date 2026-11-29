import { randomUUID } from "node:crypto";
import { createActivity } from "./admin";
import { DEFAULT_TEMPLATE, defaultSeason } from "./settings";
import type { Ctx, State } from "./types";

/** A brand-new, empty league: one season with default settings and the shared card template. */
export function emptyState(now: Date, opts: { leagueName?: string; leagueId?: string; seasonId?: string } = {}): State {
  const season = defaultSeason(opts.seasonId ?? randomUUID());
  const grades = [
    { id: randomUUID(), name: "سنة خامسة", level: 5, position: 1 },
    { id: randomUUID(), name: "سنة سادسة", level: 6, position: 2 },
  ];
  return {
    schemaVersion: 1,
    league: { id: opts.leagueId ?? randomUUID(), name: opts.leagueName ?? "دوري الأبطال" },
    season,
    cardTemplates: [{ ...DEFAULT_TEMPLATE, createdAt: now.toISOString() }],
    grades,
    classes: ["الفصل الأول", "الفصل الثاني", "الفصل الثالث"].map((name, i) => ({ id: randomUUID(), name, gradeId: grades[0].id, letter: "ABC"[i], position: i + 1 })),
    staffTeams: [],
    children: [],
    accounts: [],
    invites: [],
    teams: [],
    rounds: [],
    activities: [],
    activityVersions: [],
    occurrences: [],
    participation: [],
    adjustments: [],
    transfers: [],
    chipActivations: [],
    freeHitBackups: [],
    snapshots: [],
    playerResults: [],
    teamResults: [],
    idempotency: {},
    audit: [],
  };
}

/** The six standard activities. Names and points are only starting values: admins edit them in the dashboard. */
export function addDefaultActivities(state: State, ctx: Ctx) {
  const mk = (name: string, points: number, recurrence: "weekly" | "fortnightly" | "monthly", childVisible = false) =>
    createActivity(state, ctx, { name, points, recurrence, countsAsParticipation: true, childVisible });
  return {
    liturgy: mk("حضور القداس الإلهي", 5, "weekly"),
    hymns: mk("حضور فصل الألحان", 3, "weekly"),
    bible: mk("حضور اجتماع الكتاب المقدس", 3, "weekly"),
    recitation: mk("التسميع / الحفظ", 4, "weekly"),
    challenge: mk("تحدي كل أسبوعين (حفظ مزمور)", 8, "fortnightly", true),
    confession: mk("متابعة الاعتراف الشهرية", 5, "monthly"),
  };
}

/**
 * A second, completely separate competition (for example school year 6 next to year 5). It starts empty: its own children,
 * classes, rounds, points, settings and card design. Only the super admins are shared (they can enter both competitions).
 */
export function newLeagueState(source: State, now: Date, opts: { name: string; frame?: "royal" | "gold" | "emerald"; gradeLevel?: number; codePrefix?: string }): State {
  const s = emptyState(now, { leagueName: opts.name });
  s.league.codePrefix = opts.codePrefix;
  s.season = { ...source.season, id: s.season.id, sheetId: null, sheetSyncedAt: null };
  s.cardTemplates = [{ ...DEFAULT_TEMPLATE, frame: opts.frame ?? "emerald", createdAt: now.toISOString() }];
  const grade = s.grades.find((g) => g.level === opts.gradeLevel) ?? s.grades[0];
  s.classes.forEach((k) => (k.gradeId = grade.id));
  s.accounts = source.accounts
    .filter((a) => a.role === "superadmin" && !a.disabled)
    .map((a) => ({ id: a.id, username: a.username, passwordHash: a.passwordHash, role: a.role, childIds: [], staffTeamId: null, classIds: [], gradeIds: [], disabled: false, createdAt: a.createdAt }));
  return s;
}
