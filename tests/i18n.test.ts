import { describe, expect, it } from "vitest";
import { EN } from "@/lib/i18n/dict-en";
import { makeT, translateMessage } from "@/lib/i18n/core";
import { extract, normalizeKey } from "./support/i18n-extract";

const found = extract();
const AR = /[\u0600-\u06FF]/;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");

describe("i18n completeness", () => {
  it("every Arabic string in the app has an English entry", () => {
    const have = new Set(Object.keys(EN).map(normalizeKey));
    const missing = [...new Set(found.filter((f) => !have.has(normalizeKey(f.key))).map((f) => `${f.file}: ${f.key}`))];
    expect(missing).toEqual([]);
  });

  it("no Arabic text is printed straight from JSX without t()", () => {
    const raw = found.filter((f) => f.kind === "jsx-text" || f.kind === "jsx-attr").map((f) => `${f.file}: ${f.key}`);
    expect(raw).toEqual([]);
  });

  it("English values are really English and keep their placeholders", () => {
    const allowed = new Set(["العربية", "ع"]);
    for (const [k, v] of Object.entries(EN)) {
      if (!allowed.has(k)) expect(AR.test(v), `${k} -> ${v}`).toBe(false);
      expect(vars(v), k).toBe(vars(k));
    }
  });
});

describe("translation runtime", () => {
  const en = makeT("en");
  const ar = makeT("ar");
  it("interpolates variables in both languages", () => {
    expect(ar("{a} من {b} لاعبين", { a: 3, b: 8 })).toBe("3 من 8 لاعبين");
    expect(en("{a} من {b} لاعبين", { a: 3, b: 8 })).toBe("3 of 8 players");
  });
  it("falls back to the source text for unknown keys", () => {
    expect(en("نص غير موجود")).toBe("نص غير موجود");
  });
  it("translates already-interpolated engine messages", () => {
    expect(translateMessage("en", "لازم تختار 5 لاعبين أساسيين بالظبط.")).toBe("You must pick exactly 5 starters.");
    expect(translateMessage("en", "مينا مش متاح للشراء دلوقتي.")).toBe("مينا isn't available to buy right now.");
    expect(translateMessage("en", "الشيب القائد الثلاثي هيتلغي ومش هيتحسب عليك.")).toBe("The Triple Captain chip will be cancelled and won't count against you.");
    expect(translateMessage("en", "الميزانية (70) مش كفاية لتشكيلة كاملة: محتاجين 80 على الأقل.")).toContain("(70)");
    expect(translateMessage("ar", "أي حاجة")).toBe("أي حاجة");
  });
});
