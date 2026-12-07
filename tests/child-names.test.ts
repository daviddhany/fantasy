import { describe, expect, it } from "vitest";
import { selfRenamedChildren, updateChild } from "@/lib/domain";
import { buildDemoState } from "@/lib/testing/demo-data";

describe("names children changed themselves", () => {
  it("finds them, ignores servant renames, and is empty after restoring", () => {
    const s = buildDemoState(new Date("2026-12-01T10:00:00Z"), "x-test-pass-1");
    const admin = s.accounts.find((a) => a.role !== "guardian")!;
    const guardian = s.accounts.find((a) => a.role === "guardian")!;
    const [a, b] = s.children;
    s.audit.push({ id: "c1", at: "2026-01-01T00:00:00Z", actorAccountId: admin.id, action: "child.create", entity: "child", entityId: a.id, reason: null, details: { name: a.displayName } });
    const original = a.displayName;
    const at = (h: number) => ({ actorAccountId: guardian.id, now: new Date(Date.UTC(2026, 11, 2, h)) });
    updateChild(s, at(1), { childId: a.id, displayName: "اسم جديد" });
    updateChild(s, { actorAccountId: admin.id, now: new Date("2026-12-02T02:00:00Z") }, { childId: b.id, displayName: "من الخادم" });
    expect(selfRenamedChildren(s)).toEqual([{ childId: a.id, current: "اسم جديد", original }]);
    updateChild(s, { actorAccountId: admin.id, now: new Date("2026-12-02T03:00:00Z") }, { childId: a.id, displayName: original });
    expect(selfRenamedChildren(s)).toEqual([]);
  });
});
