import { hashPassword } from "../auth/password";
import { addDefaultActivities, emptyState } from "../domain/bootstrap";
import { uid } from "../domain/helpers";
import {
  confirmSquad,
  createChild,
  createOccurrence,
  createRound,
  createTeam,
  finalizeRound,
  lockRound,
  openRound,
  recordParticipation,
  setChip,
  type Ctx,
  type SquadState,
  type State,
} from "../domain";

/** The demo data is built in fast-forward: the next round is opened right after each lock. */
function openNext(state: State) {
  const next = [...state.rounds].sort((a, b) => a.number - b.number).find((r) => r.status === "upcoming");
  if (next && !state.rounds.some((r) => r.status === "open")) next.status = "open";
}

export const LEAGUE_ID = "00000000-0000-4000-8000-000000000001";
export const SEASON_ID = "00000000-0000-4000-8000-000000000002";
const NAMES = [
  "مينا", "مارك", "يوسف", "كيرلس", "بيشوي", "أنطونيوس", "مريم", "مارتينا", "ماريان", "إيريني",
  "ريماس", "فيلوباتير", "جورج", "بولا", "ديفيد", "مايكل", "نورهان", "كرستين", "سمعان", "دانيال",
];
const USERNAMES = ["mina", "mark", "youssef", "kyrillos", "bishoy", "antonios", "mariam", "martina"];
const TEAM_NAMES = ["نسور الكنيسة", "أسود الإيمان", "نجوم الفرح", "درع القديسين", "شعلة الأمل", "تاج المحبة", "برق الخدمة", "صليب النصر"];
const BADGES = ["eagle", "lion", "star", "shield", "flame", "crown", "bolt", "cross"];

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAY = 86_400_000;

/**
 * Builds the development demo by driving the real engine with a simulated clock, so every
 * snapshot, ledger row and result is exactly what production code would have produced.
 */
export function buildDemoState(real = new Date(), password = "test-only-1234"): State {
  const state = emptyState(real, { leagueName: "دوري أبطال – خامسة ابتدائي", leagueId: LEAGUE_ID, seasonId: SEASON_ID });
  state.season.captainIsManager = false; // the e2e scenarios pick their own captain; the rule itself is unit-tested
  const at = (d: Date, actor: string | null = "acc_admin"): Ctx => ({ now: d, actorAccountId: actor });
  const rand = rng(20261017);

  const t0 = new Date(real.getTime() - 25 * DAY);
  const admin = at(t0);
  state.accounts.push({ id: "acc_admin", username: "admin", passwordHash: hashPassword(password), role: "superadmin", childIds: [], staffTeamId: null, classIds: [], disabled: false, createdAt: t0.toISOString() });

  const kids = NAMES.map((n, i) => createChild(state, admin, { displayName: n, avatarPreset: i }));
  const acts = addDefaultActivities(state, admin);

  // Rounds: three finalized, one open, two upcoming.
  const deadlines = [-22, -15, -8, 3, 10, 17].map((d) => new Date(real.getTime() + d * DAY));
  const rounds = deadlines.map((dl, i) =>
    createRound(state, admin, {
      name: `الجولة ${i + 1}`,
      startsAt: new Date(dl.getTime() - 5 * DAY).toISOString(),
      endsAt: new Date(dl.getTime() + 1 * DAY).toISOString(),
      deadlineAt: dl.toISOString(),
    }),
  );
  // occurrences
  const weekly = [acts.liturgy, acts.hymns, acts.bible, acts.recitation];
  rounds.forEach((r, i) => {
    for (const a of weekly) createOccurrence(state, admin, { activityId: a.id, roundId: r.id });
    if (i % 2 === 0)
      createOccurrence(state, admin, {
        activityId: acts.challenge.id,
        roundId: r.id,
        title: "تحدّي حفظ مزمور ٢٣",
        instructions: "احفظ المزمور ٢٣ كامل وسمّعه لخادمك. الأهم إنك تحاول! ",
      });
  });
  createOccurrence(state, admin, { activityId: acts.confession.id, roundId: rounds[0].id });
  createOccurrence(state, admin, { activityId: acts.confession.id, roundId: rounds[4].id });

  // Teams: eight kids manage a team. Kids 8 and 9 stay un-onboarded for the invitation flow.
  const t1 = new Date(new Date(rounds[0].startsAt).getTime() + DAY);
  openRound(state, at(t1), rounds[0].id);
  const squads: SquadState[] = [];
  const teamIds: string[] = [];
  for (let m = 0; m < 8; m++) {
    const pool = kids.map((k) => k.id);
    const picks: string[] = [];
    while (picks.length < 8) {
      const [x] = pool.splice(Math.floor(rand() * pool.length), 1);
      picks.push(x);
    }
    const sq: SquadState = { starters: picks.slice(0, 5), subs: picks.slice(5), captainId: picks[0], viceId: picks[1] };
    squads.push(sq);
    state.accounts.push({ id: `acc_${USERNAMES[m]}`, username: USERNAMES[m], passwordHash: hashPassword(password), role: "guardian", childIds: [kids[m].id], staffTeamId: null, classIds: [], disabled: false, createdAt: t1.toISOString() });
    const team = createTeam(state, at(t1, `acc_${USERNAMES[m]}`), { managerChildId: kids[m].id, name: TEAM_NAMES[m], badge: BADGES[m] });
    teamIds.push(team.id);
    confirmSquad(state, at(t1, `acc_${USERNAMES[m]}`), { teamId: team.id, squad: sq, idemKey: `seed-${m}-1` });
  }

  const swap = (teamIdx: number, n: number, ctx: Ctx, key: string) => {
    const team = state.teams[teamIdx];
    const cur = JSON.parse(JSON.stringify(team.squad)) as SquadState;
    const have = new Set([...cur.starters, ...cur.subs]);
    const free = kids.map((k) => k.id).filter((id) => !have.has(id));
    for (let i = 0; i < n; i++) {
      const slot = cur.subs[i] ? ["subs", i] : ["starters", 4 - i];
      const arr = slot[0] === "subs" ? cur.subs : cur.starters;
      arr[slot[1] as number] = free[i];
    }
    confirmSquad(state, ctx, { teamId: team.id, squad: cur, idemKey: key });
  };

  const record = (round: number, ctx: Ctx) => {
    const r = rounds[round];
    for (const o of state.occurrences.filter((x) => x.roundId === r.id)) {
      const present = kids.filter(() => rand() < 0.68).map((k) => k.id);
      recordParticipation(state, ctx, { occurrenceId: o.id, playerIds: present });
    }
  };

  // Round 1 -> lock/finalize
  lockRound(state, at(new Date(deadlines[0].getTime() + 60_000)), rounds[0].id);
  openNext(state);
  record(0, at(new Date(deadlines[0].getTime() + DAY)));
  finalizeRound(state, at(new Date(deadlines[0].getTime() + 2 * DAY)), rounds[0].id);

  // Round 2: Free Hit (team 1), Wildcard (team 2), ordinary transfers (team 5)
  const r2 = at(new Date(deadlines[1].getTime() - 3 * DAY), "acc_admin");
  setChip(state, { ...r2, actorAccountId: "acc_mina" }, { teamId: teamIds[0], chip: "FH" });
  swap(0, 3, { ...r2, actorAccountId: "acc_mina" }, "seed-fh");
  setChip(state, { ...r2, actorAccountId: "acc_mark" }, { teamId: teamIds[1], chip: "WC" });
  swap(1, 3, { ...r2, actorAccountId: "acc_mark" }, "seed-wc");
  swap(4, 1, { ...r2, actorAccountId: "acc_bishoy" }, "seed-r2-5");
  lockRound(state, at(new Date(deadlines[1].getTime() + 60_000)), rounds[1].id);
  openNext(state);
  record(1, at(new Date(deadlines[1].getTime() + DAY)));
  finalizeRound(state, at(new Date(deadlines[1].getTime() + 2 * DAY)), rounds[1].id);

  // Round 3: Triple Captain (team 3), Bench Boost (team 4), 3 transfers (team 6 -> 2 banked free + 1 extra = -4)
  const r3 = at(new Date(deadlines[2].getTime() - 3 * DAY));
  setChip(state, { ...r3, actorAccountId: "acc_youssef" }, { teamId: teamIds[2], chip: "TC" });
  setChip(state, { ...r3, actorAccountId: "acc_kyrillos" }, { teamId: teamIds[3], chip: "BB" });
  swap(5, 3, { ...r3, actorAccountId: "acc_antonios" }, "seed-r3-6");
  lockRound(state, at(new Date(deadlines[2].getTime() + 60_000)), rounds[2].id);
  openNext(state);
  record(2, at(new Date(deadlines[2].getTime() + DAY)));
  finalizeRound(state, at(new Date(deadlines[2].getTime() + 2 * DAY)), rounds[2].id);

  // Round 4 is open "now": show the remaining chips pending, a live Free Hit with temporary changes, etc.
  const r4 = at(new Date(real.getTime() - 3_600_000));
  setChip(state, { ...r4, actorAccountId: "acc_bishoy" }, { teamId: teamIds[4], chip: "TC" });
  setChip(state, { ...r4, actorAccountId: "acc_antonios" }, { teamId: teamIds[5], chip: "BB" });
  setChip(state, { ...r4, actorAccountId: "acc_mariam" }, { teamId: teamIds[6], chip: "FH" });
  swap(6, 2, { ...r4, actorAccountId: "acc_mariam" }, "seed-r4-7");
  setChip(state, { ...r4, actorAccountId: "acc_martina" }, { teamId: teamIds[7], chip: "WC" });
  swap(7, 2, { ...r4, actorAccountId: "acc_martina" }, "seed-r4-8");

    return state;
}

/** Gives every account a real UUID (or the id returned by `idFor`, e.g. a Supabase Auth user id). */
export function withAccountIds(state: State, idFor: (a: State["accounts"][number]) => string = () => crypto.randomUUID()): State {
  for (const a of state.accounts) a.id = idFor(a);
  return state;
}
