import {
  confirmSquad,
  createActivity,
  createChild,
  createOccurrence,
  createRound,
  createTeam,
  lockRound,
  openRound,
  type ChipType,
  type Ctx,
  type SquadState,
  type State,
} from "@/lib/domain";
import { emptyState } from "@/lib/domain/bootstrap";

export const T0 = new Date("2026-10-01T09:00:00Z");
export const ctxAt = (iso: string | Date, actor: string | null = "acc_admin"): Ctx => ({
  now: typeof iso === "string" ? new Date(iso) : iso,
  actorAccountId: actor,
});

/** 14 children, 2 open rounds worth of calendar, default season (squad 8 = 5 + 3, budget 100, price 10). */
export function world() {
  const state: State = emptyState(T0);
  state.season.captainIsManager = false; // most rules are tested with free captain choice; see tests/captain.test.ts
  const admin = ctxAt(T0);
  const kids = Array.from({ length: 14 }, (_, i) => createChild(state, admin, { displayName: `لاعب ${i + 1}`, avatarPreset: i }));
  const act = createActivity(state, admin, { name: "حضور القداس", points: 5, recurrence: "weekly" });
  const r1 = createRound(state, admin, { name: "ج1", startsAt: "2026-10-01T00:00:00Z", endsAt: "2026-10-08T00:00:00Z", deadlineAt: "2026-10-05T12:00:00Z" });
  const r2 = createRound(state, admin, { name: "ج2", startsAt: "2026-10-08T00:00:00Z", endsAt: "2026-10-15T00:00:00Z", deadlineAt: "2026-10-12T12:00:00Z" });
  const r3 = createRound(state, admin, { name: "ج3", startsAt: "2026-10-15T00:00:00Z", endsAt: "2026-10-22T00:00:00Z", deadlineAt: "2026-10-19T12:00:00Z" });
  openRound(state, admin, r1.id);
  const occ1 = createOccurrence(state, admin, { activityId: act.id, roundId: r1.id });
  const occ2 = createOccurrence(state, admin, { activityId: act.id, roundId: r2.id });
  return { state, admin, kids, act, r1, r2, r3, occ1, occ2 };
}

export const ids = (kids: { id: string }[], from: number, to: number) => kids.slice(from, to).map((k) => k.id);

export function squadOf(kids: { id: string }[], from = 0): SquadState {
  const p = ids(kids, from, from + 8);
  return { starters: p.slice(0, 5), subs: p.slice(5), captainId: p[0], viceId: p[1] };
}

export function teamWithSquad(w: ReturnType<typeof world>, managerIdx = 0, from = 0, key = "k0") {
  const ctx = ctxAt("2026-10-02T10:00:00Z", "acc_x");
  const team = createTeam(w.state, ctx, { managerChildId: w.kids[managerIdx].id, name: `فريق ${managerIdx}`, badge: "star" });
  confirmSquad(w.state, ctx, { teamId: team.id, squad: squadOf(w.kids, from), idemKey: key });
  return team;
}

export function lockR1(w: ReturnType<typeof world>) {
  const out = lockRound(w.state, ctxAt("2026-10-05T12:00:01Z"), w.r1.id);
  // rounds open when they start; these scenarios let squads be edited for round 2 right after the lock
  if (w.r2.status === "upcoming") openRound(w.state, ctxAt("2026-10-05T12:00:02Z"), w.r2.id);
  return out;
}
export type { ChipType };
