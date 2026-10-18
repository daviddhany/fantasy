import type { ChipType, SquadState } from "./types";

export interface PlayerScore {
  points: number;
  participated: boolean;
}

export interface TeamScore {
  starterPoints: number;
  captainBonus: number;
  benchPoints: number;
  deduction: number;
  total: number;
  multiplier: number;
  recipientId: string | null;
  recipientRole: "captain" | "vice" | null;
}

/**
 * total = starters + captain bonus + (bench if BB) - transfer deduction.
 *
 * Captain rule: a captain with qualifying participation gets the multiplier.
 * Otherwise a participating vice-captain gets it. Otherwise nobody does.
 * A zero-point score alone never triggers the fallback - only `participated` matters.
 * Triple Captain uses 3x (two extra copies) and follows the same fallback.
 */
export function scoreTeam(
  squad: SquadState,
  chip: ChipType | null,
  deduction: number,
  get: (playerId: string) => PlayerScore,
): TeamScore {
  const pts = (id: string) => get(id).points;
  const starterPoints = squad.starters.reduce((a, id) => a + pts(id), 0);
  const multiplier = chip === "TC" ? 3 : 2;

  let recipientId: string | null = null;
  let recipientRole: "captain" | "vice" | null = null;
  if (squad.captainId && get(squad.captainId).participated) {
    recipientId = squad.captainId;
    recipientRole = "captain";
  } else if (squad.viceId && get(squad.viceId).participated) {
    recipientId = squad.viceId;
    recipientRole = "vice";
  }
  const captainBonus = recipientId ? pts(recipientId) * (multiplier - 1) : 0;
  const benchPoints = chip === "BB" ? squad.subs.reduce((a, id) => a + pts(id), 0) : 0;
  const total = starterPoints + captainBonus + benchPoints - deduction;
  return { starterPoints, captainBonus, benchPoints, deduction, total, multiplier, recipientId, recipientRole };
}

export interface RankedRow<T> {
  rank: number;
  tied: boolean;
  row: T;
}

/**
 * Standard competition ranking (1, 1, 3). Equal totals share a rank; the display order
 * within a tie is stable (Arabic name, then id) and never changes the shared rank.
 */
export function rankRows<T extends { id: string; name: string; total: number }>(rows: T[]): RankedRow<T>[] {
  const sorted = [...rows].sort(
    (a, b) => b.total - a.total || a.name.localeCompare(b.name, "ar") || a.id.localeCompare(b.id),
  );
  const out: RankedRow<T>[] = [];
  sorted.forEach((row, i) => {
    const rank = i > 0 && sorted[i - 1].total === row.total ? out[i - 1].rank : i + 1;
    out.push({ rank, tied: false, row });
  });
  for (const r of out) r.tied = out.filter((o) => o.rank === r.rank).length > 1;
  return out;
}
