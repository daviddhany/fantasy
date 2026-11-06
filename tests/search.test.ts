import { describe, expect, it } from "vitest";
import { searchKey } from "@/lib/utils";

describe("search ignores case and Arabic spelling variants", () => {
  it("finds mina and Mina with either spelling", () => {
    expect(searchKey("Mina")).toBe(searchKey("mina"));
    expect(searchKey("MINA Gerges").includes(searchKey("mina"))).toBe(true);
  });
  it("ignores diacritics and alef/yaa forms", () => {
    expect(searchKey("أنطونيوس")).toBe(searchKey("انطونيوس"));
    expect(searchKey("مِينَا")).toBe(searchKey("مينا"));
    expect(searchKey("موسى")).toBe(searchKey("موسي"));
  });
});
