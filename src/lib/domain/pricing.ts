import type { State } from "./types";

/**
 * Current price of every player. The base price is shared; players who earned more (finalized) fantasy points
 * cost slightly more: +1 credit per `priceStep` points, up to `maxPriceBonus`. The decorative card stats never change.
 * Prices only move when a round is finalized, so they are stable while teams are being built.
 */
export function playerPrices(state: State): Map<string, number> {
  const finalized = new Set(state.rounds.filter((r) => r.status === "finalized").map((r) => r.id));
  const points = new Map<string, number>();
  for (const r of state.playerResults) if (finalized.has(r.roundId)) points.set(r.playerId, (points.get(r.playerId) ?? 0) + r.points);
  const { playerPrice, priceStep, maxPriceBonus } = state.season;
  return new Map(
    state.children.map((c) => {
      const bonus = priceStep > 0 ? Math.min(maxPriceBonus, Math.floor(Math.max(0, points.get(c.id) ?? 0) / priceStep)) : 0;
      return [c.id, playerPrice + bonus];
    }),
  );
}
