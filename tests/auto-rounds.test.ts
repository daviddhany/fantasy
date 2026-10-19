import { describe, expect, it } from "vitest";
import { advanceRounds, recordParticipation, resetCompetition, roundsNeedAdvance, playerPrices, updateSeason } from "@/lib/domain";
import { ctxAt, ids, teamWithSquad, world } from "./fixtures";

const status = (w: ReturnType<typeof world>) => w.state.rounds.map((r) => r.status);

describe("rounds run themselves", () => {
  it("locks at the deadline, opens the next round, finalizes a day after the round ends", () => {
    const w = world();
    teamWithSquad(w);
    expect(status(w)).toEqual(["open", "upcoming", "upcoming"]);
    expect(roundsNeedAdvance(w.state, new Date("2026-10-03T00:00:00Z"))).toBe(false);

    const t1 = new Date("2026-10-05T12:00:01Z"); // round 1 deadline passed
    expect(roundsNeedAdvance(w.state, t1)).toBe(true);
    const r1 = advanceRounds(w.state, ctxAt(t1.toISOString()));
    expect(r1.locked).toHaveLength(1);
    expect(status(w)).toEqual(["locked", "upcoming", "upcoming"]); // round 2 starts on Oct 8
    expect(roundsNeedAdvance(w.state, t1)).toBe(false);
    advanceRounds(w.state, ctxAt("2026-10-08T01:00:00Z"));
    expect(status(w)).toEqual(["locked", "open", "upcoming"]);

    // round 1 ended on Oct 8; not final until a day later
    advanceRounds(w.state, ctxAt("2026-10-08T12:00:00Z"));
    expect(status(w)[0]).toBe("locked");
    const r2 = advanceRounds(w.state, ctxAt("2026-10-09T00:00:01Z"));
    expect(r2.finalized).toEqual([w.r1.id]);
    expect(status(w)[0]).toBe("finalized");
  });

  it("catches up after a long silence (several weeks without anyone opening the app)", () => {
    const w = world();
    teamWithSquad(w);
    advanceRounds(w.state, ctxAt("2026-11-30T00:00:00Z"));
    expect(status(w)).toEqual(["finalized", "finalized", "finalized"]);
  });

  it("is idempotent", () => {
    const w = world();
    advanceRounds(w.state, ctxAt("2026-10-20T00:00:00Z"));
    const before = JSON.stringify(w.state.rounds);
    const again = advanceRounds(w.state, ctxAt("2026-10-20T00:00:00Z"));
    expect(again.locked).toHaveLength(0);
    expect(again.finalized).toHaveLength(0);
    expect(JSON.stringify(w.state.rounds)).toBe(before);
  });
});

describe("reset for a new competition", () => {
  function played() {
    const w = world();
    updateSeason(w.state, ctxAt("2026-10-02T00:00:00Z"), { priceStep: 5, maxPriceBonus: 3 });
    teamWithSquad(w);
    advanceRounds(w.state, ctxAt("2026-10-05T12:00:01Z"));
    recordParticipation(w.state, ctxAt("2026-10-06T10:00:00Z"), { occurrenceId: w.occ1.id, playerIds: ids(w.kids, 0, 3) });
    advanceRounds(w.state, ctxAt("2026-10-09T00:00:01Z"));
    return w;
  }

  it("wipes rounds, attendance, points and prices but keeps kids, classes, accounts and activities", () => {
    const w = played();
    expect(Math.max(...playerPrices(w.state).values())).toBeGreaterThan(10);
    const kids = w.state.children.length;
    const activities = w.state.activities.length;
    resetCompetition(w.state, ctxAt("2026-10-10T00:00:00Z"));
    const s = w.state;
    expect([s.rounds, s.occurrences, s.participation, s.snapshots, s.teamResults, s.playerResults, s.transfers].map((a) => a.length)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(s.children).toHaveLength(kids);
    expect(s.activities).toHaveLength(activities);
    expect(s.classes.length).toBeGreaterThan(0);
    expect(new Set(playerPrices(s).values())).toEqual(new Set([s.season.playerPrice]));
    // teams stay but start empty with the full budget
    expect(s.teams).toHaveLength(1);
    expect(s.teams[0].squad).toBeNull();
    expect(s.teams[0].bank).toBe(s.season.budget);
  });

  it("can delete the teams as well", () => {
    const w = played();
    resetCompetition(w.state, ctxAt("2026-10-10T00:00:00Z"), { deleteTeams: true });
    expect(w.state.teams).toHaveLength(0);
  });
});
