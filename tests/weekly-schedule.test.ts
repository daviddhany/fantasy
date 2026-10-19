import { describe, expect, it } from "vitest";
import { addDefaultActivities, advanceRounds, cairoDate, createRoundSeries, emptyState, scoringDate, sortedRounds } from "@/lib/domain";

const cx = (iso: string) => ({ now: new Date(iso), actorAccountId: null });

describe("the usual week: Monday 00:00 start, Thursday 23:59 deadline, points Friday to Saturday night", () => {
  function season() {
    const s = emptyState(new Date("2026-10-01T10:00:00Z"));
    addDefaultActivities(s, cx("2026-10-01T10:00:00Z"));
    // 2026-10-05 is a Monday
    createRoundSeries(s, cx("2026-10-01T10:00:00Z"), { startLocal: "2026-10-05T00:00", deadlineLocal: "2026-10-08T23:59", count: 4, everyDays: 7, withOccurrences: true });
    return s;
  }
  const dayName = (iso: string) => new Date(cairoDate(iso) + "T00:00:00Z").toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });

  it("rounds run Monday to Sunday night with the deadline on Thursday night", () => {
    const rs = sortedRounds(season());
    expect(rs).toHaveLength(4);
    for (const r of rs) {
      expect(dayName(r.startsAt)).toBe("Monday");
      expect(dayName(r.deadlineAt)).toBe("Thursday");
      expect(dayName(r.endsAt)).toBe("Sunday");
    }
  });

  it("activities are scored on Friday of their round", () => {
    const s = season();
    const weekly = s.occurrences.filter((o) => /القداس/.test(s.activities.find((a) => a.id === o.activityId)!.name));
    expect(weekly).toHaveLength(4);
    for (const o of weekly) expect(dayName(o.date)).toBe("Friday");
    const r = sortedRounds(s)[0];
    expect(scoringDate(r)).toBe(weekly[0].date);
  });

  it("squads open Monday 00:00, close Thursday 23:59, stay closed over the weekend, and the next round opens Monday", () => {
    const s = season();
    const [r1, r2] = sortedRounds(s);
    advanceRounds(s, cx("2026-10-04T20:00:00Z")); // Sunday 23:00 in Cairo (UTC+3): nothing is open yet
    expect(r1.status).toBe("upcoming");
    advanceRounds(s, cx("2026-10-05T05:00:00Z")); // Monday morning
    expect(r1.status).toBe("open");
    advanceRounds(s, cx("2026-10-08T22:00:00Z")); // Friday 01:00: Thursday 23:59 has passed
    expect(r1.status).toBe("locked");
    expect(r2.status).toBe("upcoming"); // Friday to Sunday: points are being scored, nobody edits
    advanceRounds(s, cx("2026-10-11T22:00:00Z")); // Monday 01:00 of the next week
    expect(r2.status).toBe("open");
    advanceRounds(s, cx("2026-10-12T22:00:00Z")); // a day after round 1 ended (Sunday 23:59)
    expect(r1.status).toBe("finalized");
  });
});
