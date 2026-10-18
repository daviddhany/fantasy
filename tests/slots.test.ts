import { describe, expect, it } from "vitest";
import { differs, firstEmpty, fromSquad, isComplete, locate, place, remove, setCaptain, setVice, swap, toSquad } from "@/lib/squad-slots";

const sq = { starters: ["a", "b", "c", "d", "e"], subs: ["f", "g", "h"], captainId: "a", viceId: "b" };

describe("squad slot editing", () => {
  it("pads empty slots to the configured counts and defaults C/VC once starters exist", () => {
    const s = fromSquad(null, 5, 3);
    expect(s.starters).toHaveLength(5);
    expect(isComplete(s)).toBe(false);
    const filled = place(place(s, { zone: "starters", index: 0 }, "x"), { zone: "starters", index: 1 }, "y");
    expect(filled.captainId).toBe("x");
    expect(filled.viceId).toBe("y");
  });

  it("swapping a starter with a substitute hands the C/VC role to the incoming player", () => {
    const s = swap(fromSquad(sq, 5, 3), { zone: "starters", index: 0 }, { zone: "subs", index: 0 });
    expect(s.starters[0]).toBe("f");
    expect(s.subs[0]).toBe("a");
    expect(s.captainId).toBe("f");
    expect(s.viceId).toBe("b");
    expect(isComplete(s)).toBe(true);
    expect(swap(fromSquad(sq, 5, 3), { zone: "starters", index: 3 }, { zone: "subs", index: 1 }).captainId).toBe("a"); // non-role swap
  });

  it("reordering starters keeps roles on the players", () => {
    const s = swap(fromSquad(sq, 5, 3), { zone: "starters", index: 0 }, { zone: "starters", index: 4 });
    expect(s.captainId).toBe("a");
    expect(locate(s, "a")).toEqual({ zone: "starters", index: 4 });
  });

  it("C and VC must differ and stay on starters", () => {
    let s = fromSquad(sq, 5, 3);
    s = setCaptain(s, "b"); // vice becomes the old captain
    expect(s).toMatchObject({ captainId: "b", viceId: "a" });
    s = setVice(s, "b");
    expect(s).toMatchObject({ viceId: "b", captainId: "a" });
    expect(setCaptain(s, "f")).toEqual(s); // bench player cannot be captain
  });

  it("selling a captain clears the role and picks a valid replacement", () => {
    const s = remove(fromSquad(sq, 5, 3), { zone: "starters", index: 0 });
    expect(s.starters[0]).toBeNull();
    expect(s.captainId).not.toBe("a");
    expect(s.captainId).not.toBeNull();
    expect(s.captainId).not.toBe(s.viceId);
    expect(isComplete(s)).toBe(false);
  });

  it("buying fills the first empty starter, then the bench; replacing inherits the role", () => {
    const s = remove(remove(fromSquad(sq, 5, 3), { zone: "starters", index: 2 }), { zone: "subs", index: 1 });
    expect(firstEmpty(s)).toEqual({ zone: "starters", index: 2 });
    const bought = place(s, firstEmpty(s)!, "z");
    expect(firstEmpty(bought)).toEqual({ zone: "subs", index: 1 });
    const replaced = place(fromSquad(sq, 5, 3), { zone: "starters", index: 0 }, "new");
    expect(replaced.captainId).toBe("new");
  });

  it("detects changes against the saved squad and compacts drafts", () => {
    const s = fromSquad(sq, 5, 3);
    expect(differs(s, sq)).toBe(false);
    expect(differs(setCaptain(s, "c"), sq)).toBe(true);
    expect(toSquad(remove(s, { zone: "subs", index: 0 })).subs).toEqual(["g", "h"]);
  });
});
