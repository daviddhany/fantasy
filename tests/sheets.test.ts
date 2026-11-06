import { beforeEach, describe, expect, it } from "vitest";
import {
  addDefaultActivities,
  createOccurrence,
  createRound,
  emptyState,
  finalizeRound,
  lockRound,
  openRound,
  type State,
} from "@/lib/domain";
import { generatePassword } from "@/lib/auth/password";
import { parseSheetId, type SheetsApi } from "@/lib/sheets/google";
import { importFromTables, type PipelineDeps } from "@/lib/sheets/pipeline";
import { clearSheetPasswords, syncWithSheet } from "@/lib/sheets/sync";
import { TAB, buildAttendanceTable, buildChildrenTable, parseAttendanceTable, parseChildrenTable, type Table } from "@/lib/sheets/tables";
import { toRows } from "@/lib/store/pg-mapping";
import { createPgStore, persist } from "@/lib/store/pg-store";
import { readWorkbook, writeWorkbook } from "@/lib/sheets/xlsx";
import { makeTestDb } from "./support/pg";

const NOW = new Date("2026-10-02T10:00:00Z"); // inside round 1, before its deadline

/** In-memory stand-in for a Google Sheet. */
class FakeSheet implements SheetsApi {
  tabs = new Map<string, Table>();
  async readTab(tab: string) {
    return structuredClone(this.tabs.get(tab) ?? []);
  }
  async writeTab(tab: string, rows: Table) {
    this.tabs.set(tab, structuredClone(rows));
  }
}

let store: ReturnType<typeof createPgStore>;
let deps: PipelineDeps;
let provisioned: { username: string; password: string }[];
let discarded: string[];

async function boot() {
  const { db } = await makeTestDb();
  store = createPgStore(db);
  const state: State = emptyState(NOW, { leagueName: "اختبار" });
  addDefaultActivities(state, { now: NOW, actorAccountId: null });
  const ctx = { now: NOW, actorAccountId: null };
  const r1 = createRound(state, ctx, { name: "الجولة 1", startsAt: "2026-10-01T00:00:00Z", endsAt: "2026-10-08T00:00:00Z", deadlineAt: "2026-10-05T12:00:00Z" });
  const r2 = createRound(state, ctx, { name: "الجولة 2", startsAt: "2026-10-08T00:00:00Z", endsAt: "2026-10-15T00:00:00Z", deadlineAt: "2026-10-12T12:00:00Z" });
  openRound(state, ctx, r1.id);
  const liturgy = state.activities.find((a) => a.name.includes("القداس"))!;
  const recitation = state.activities.find((a) => a.name.includes("التسميع"))!;
  createOccurrence(state, ctx, { activityId: liturgy.id, roundId: r1.id });
  createOccurrence(state, ctx, { activityId: recitation.id, roundId: r1.id });
  createOccurrence(state, ctx, { activityId: liturgy.id, roundId: r2.id });
  await db.tx((q) => persist(q, {}, toRows(state)));
  provisioned = [];
  discarded = [];
  deps = {
    read: () => store.load(),
    mutate: (a, fn) => store.mutate(a, fn, NOW),
    provision: async (username, password) => {
      provisioned.push({ username, password });
      return { id: crypto.randomUUID(), passwordHash: "h:" + password };
    },
    discard: async (id) => void discarded.push(id),
    makePassword: () => generatePassword(),
  };
}

beforeEach(boot, 60_000);

const kids: Table = [
  ["الاسم", "الفصل"],
  ["مينا", "A"],
  ["مارك", "الفصل الثاني"],
  ["بولا", "3"],
  ["كيرلس", "A"],
];

describe("children import with random passwords", () => {
  it("splits kids into the three classes, creates logins and returns the passwords once", async () => {
    const rep = await importFromTables(deps, null, { children: [kids[0], ...kids.slice(1)] });
    expect(rep.children).toMatchObject({ created: 4, updated: 0, accountsCreated: 4, errors: [] });
    const s = await store.load();
    expect(s.children.map((c) => [c.displayName, c.code]).sort()).toEqual([["بولا", "C-001"], ["كيرلس", "A-002"], ["مارك", "B-001"], ["مينا", "A-001"]]);
    expect(s.children.find((c) => c.code === "B-001")!.classId).toBe(s.classes[1].id);
    expect(rep.credentials.map((c) => c.username).sort()).toEqual(["a001", "a002", "b001", "c001"]);
    expect(new Set(rep.credentials.map((c) => c.password)).size).toBe(4); // randomized
    for (const c of rep.credentials) expect(c.password).toMatch(/^[a-zA-Z2-9]{10}$/);
    // the account is linked to exactly its child
    const acc = s.accounts.find((a) => a.username === "a001")!;
    expect(acc.role).toBe("guardian");
    expect(acc.childIds).toEqual([s.children.find((c) => c.code === "A-001")!.id]);
    expect(acc.passwordHash).toBe(""); // the password lives only in the login provider, never in the league data
  });

  it("is idempotent: re-importing with codes updates names/classes and creates no new logins", async () => {
    await importFromTables(deps, null, { children: kids });
    provisioned.length = 0;
    const table = buildChildrenTable(await store.load());
    table[1][1] = "مينا جرجس"; // rename in the sheet
    table[1][2] = "الفصل الثاني"; // and move class
    const rep = await importFromTables(deps, null, { children: table });
    expect(rep.children).toMatchObject({ created: 0, updated: 4, accountsCreated: 0 });
    expect(provisioned).toHaveLength(0);
    const c = (await store.load()).children.find((x) => x.code === "A-001")!;
    expect(c.displayName).toBe("مينا جرجس");
    expect((await store.load()).classes.find((k) => k.id === c.classId)!.letter).toBe("B");
  });

  it("reports wrong rows without creating anything for them, and rolls back logins if the write fails", async () => {
    const rep = await importFromTables(deps, null, { children: [["الاسم", "الفصل"], ["ا", "A"], ["سمعان", "Z"], ["دانيال", "B"]] });
    expect(rep.children.created).toBe(1);
    expect(rep.children.errors.map((e) => e.row)).toEqual([2, 3]);
    expect((await store.load()).children).toHaveLength(1);
    // simulate a conflict after logins were provisioned -> they are discarded
    const failing: PipelineDeps = { ...deps, mutate: async () => { throw new Error("db down"); } };
    await expect(importFromTables(failing, null, { children: [["الاسم", "الفصل"], ["جورج", "A"]] })).rejects.toThrow("db down");
    expect(discarded).toHaveLength(1);
  });

  it("gives existing kids without a login one", async () => {
    const before = await store.mutate(null, (s, ctx) => {
      const c = (s.children.push({ id: crypto.randomUUID(), code: "A-001", classId: s.classes[0].id, isServant: false, displayName: "قديم", avatarPreset: 0, available: true, archived: false, photo: { approvedPath: null, pendingPath: null, rev: 0 }, createdAt: ctx.now.toISOString() }), s.children.at(-1)!);
      return c.id;
    });
    const rep = await importFromTables(deps, null, { children: [["الكود", "الاسم", "الفصل"], ["A-001", "قديم", "A"]] });
    expect(rep.children).toMatchObject({ created: 0, updated: 1, accountsCreated: 1 });
    expect((await store.load()).accounts.find((a) => a.username === "a001")!.childIds).toEqual([before]);
  });

  it("uses the passwords that are in the sheet, in any common spelling of the column", async () => {
    const rep = await importFromTables(deps, null, { children: [["الاسم", "الفصل", "الباسورد"], ["مينا", "A", "mina-pass-2026"], ["مارك", "B", "mark-pass-2026"]] });
    expect(rep.problems).toEqual([]);
    expect(provisioned.map((p) => p.password).sort()).toEqual(["mark-pass-2026", "mina-pass-2026"]);
    expect(rep.credentials.map((c) => c.password).sort()).toEqual(["mark-pass-2026", "mina-pass-2026"]);
  });

  it("never replaces a given password silently: short ones are errors, unknown columns are reported", async () => {
    const rep = await importFromTables(deps, null, { children: [["الاسم", "الفصل", "سر"], ["مينا", "A", "mina-pass-2026"], ["بولا", "C", "123"]] });
    expect(rep.problems.join()).toContain("سر");
    expect(provisioned.some((p) => p.password === "mina-pass-2026")).toBe(false); // an unknown column is not guessed
    const rep2 = await importFromTables(deps, null, { children: [["الاسم", "الفصل", "كلمة السر"], ["مارك", "B", "short"], ["كيرلس", "A", "kyrillos-pass-1"]] });
    expect(rep2.children.created).toBe(1);
    expect(rep2.children.errors).toHaveLength(1);
    expect(provisioned.some((p) => p.password === "kyrillos-pass-1")).toBe(true);
  });

  it("understands headers with notes in brackets, creates a class it does not know, and keeps numeric passwords", async () => {
    const rep = await importFromTables(deps, null, {
      children: [["Name", "Class(osra)", "Password (birthday)"], ["Mina", "Pope kirolous", 14102015], ["Mark", "Pope kirolous", "06122016"], ["Paula", "Pope kirolous", 18042015]],
    });
    expect(rep.problems).toEqual(["اتعمل فصل جديد: Pope kirolous"]);
    expect(rep.children).toMatchObject({ created: 3, accountsCreated: 3, errors: [] });
    expect(provisioned.map((p) => p.password).sort()).toEqual(["06122016", "14102015", "18042015"]);
    const s = await store.load();
    const cls = s.classes.find((k) => k.name === "Pope kirolous")!;
    expect(s.children.every((c) => c.classId === cls.id)).toBe(true);
    // a second upload of the same class does not create it again
    const again = await importFromTables(deps, null, { children: [["Name", "Class(osra)", "Password (birthday)"], ["Peter", "Pope kirolous", "11112015"]] });
    expect(again.problems).toEqual([]);
    expect((await store.load()).classes.filter((k) => k.name === "Pope kirolous")).toHaveLength(1);
  });

  it("a grade column puts a new class in the right school year", async () => {
    const rep = await importFromTables(deps, null, {
      children: [["الاسم", "الفصل", "السنة"], ["مينا", "اسرة ستة", "6"], ["مارك", "اسرة خمسة", "5"], ["بولا", "اسرة ستة", "6"]],
    });
    expect(rep.children).toMatchObject({ created: 3, errors: [] });
    const s = await store.load();
    const g6 = s.grades.find((g) => g.level === 6)!;
    const g5 = s.grades.find((g) => g.level === 5)!;
    expect(s.classes.find((k) => k.name === "اسرة ستة")!.gradeId).toBe(g6.id);
    expect(s.classes.find((k) => k.name === "اسرة خمسة")!.gradeId).toBe(g5.id);
  });

  it("parses Arabic and English headers and ignores blank lines", () => {
    const p = parseChildrenTable([["Name", "Class", "Code", "Password"], ["مينا", "A", "", ""], ["", "", "", ""], ["مارك", "B", "B-001", "secret-pass"]]);
    expect(p.rows).toEqual([
      { name: "مينا", classText: "A", code: undefined, password: undefined },
      { name: "مارك", classText: "B", code: "B-001", password: "secret-pass" },
    ]);
    expect(parseChildrenTable([["x"]]).problems).toHaveLength(1);
  });
});

describe("attendance from the sheet", () => {
  async function withKids() {
    await importFromTables(deps, null, { children: kids });
    return store.load();
  }
  const cell = (t: Table, code: string, occ: RegExp, value: string | number) => {
    const col = t[0].findIndex((h) => occ.test(String(h)));
    t.find((r) => r[0] === code)![col] = value;
    return t;
  };

  it("builds one column per recordable occurrence and a row per kid", async () => {
    const s = await withKids();
    const t = buildAttendanceTable(s);
    expect(t[0].slice(0, 3)).toEqual(["الكود", "الاسم", "الفصل"]);
    expect(t[0]).toHaveLength(3 + 2); // round 1 has 2 occurrences, round 2 is still upcoming
    expect(t).toHaveLength(1 + 4);
    expect(String(t[0][3])).toMatch(/^الجولة 1 \| .* \| \d{4}-\d{2}-\d{2} #[0-9a-f]{8}$/);
  });

  it("✓ records attendance, numbers set custom points, غ voids, blanks change nothing, twice is a no-op", async () => {
    const s = await withKids();
    let t = buildAttendanceTable(s);
    t = cell(t, "A-001", /القداس/, "✓");
    t = cell(t, "A-002", /القداس/, "✓");
    t = cell(t, "B-001", /القداس/, "✓");
    t = cell(t, "A-001", /التسميع/, 7); // custom points
    const r1 = await importFromTables(deps, null, { attendance: t });
    expect(r1.attendance).toMatchObject({ created: 4, voided: 0, problems: [] });
    const s2 = await store.load();
    const rec = s2.participation.find((p) => p.points === 7)!;
    expect(rec.countsAsParticipation).toBe(true);
    expect(s2.participation).toHaveLength(4);

    const again = await importFromTables(deps, null, { attendance: t });
    expect(again.attendance).toMatchObject({ created: 0, restored: 0, updated: 0, voided: 0 });

    // explicit absent marker voids; clearing a cell to blank does NOT remove anything
    let t2 = cell(structuredClone(t), "A-002", /القداس/, "غ");
    t2 = cell(t2, "B-001", /القداس/, "");
    const r3 = await importFromTables(deps, null, { attendance: t2 });
    expect(r3.attendance).toMatchObject({ voided: 1 });
    const s3 = await store.load();
    expect(s3.participation.filter((p) => !p.voided)).toHaveLength(3);
    // marking again restores the voided record (no duplicate row)
    const r4 = await importFromTables(deps, null, { attendance: t });
    expect(r4.attendance).toMatchObject({ restored: 1, created: 0 });
    expect((await store.load()).participation).toHaveLength(4);
  });

  it("reports marks it cannot read and columns/rows it cannot match", async () => {
    const s = await withKids();
    let t = buildAttendanceTable(s);
    t = cell(t, "A-001", /القداس/, "ممكن");
    t[0].push("عمود متعدل");
    t.push(["Z-999", "مجهول", "", "✓", "✓", ""]);
    const p = parseAttendanceTable(s, t);
    expect(p.problems).toHaveLength(1);
    expect(p.ignoredColumns).toEqual(["عمود متعدل"]);
    expect(p.unknownRows).toEqual(["Z-999"]);
  });

  it("never edits a finalized round from the sheet", async () => {
    await withKids();
    await store.mutate(null, (s, ctx) => {
      const r1 = s.rounds.find((r) => r.number === 1)!;
      lockRound(s, { ...ctx, now: new Date("2026-10-06T00:00:00Z") }, r1.id, { manual: true });
      finalizeRound(s, ctx, r1.id);
    });
    const s = await store.load();
    const t = cell(buildAttendanceTable(s), "A-001", /القداس/, "✓");
    const rep = await importFromTables(deps, null, { attendance: t });
    expect(rep.attendance).toMatchObject({ created: 0, skippedFinalized: 1 });
    expect((await store.load()).participation).toHaveLength(0);
  });
});

describe("live Google Sheet sync", () => {
  it("pulls what servants typed, then pushes the app's data back, keeping passwords until cleared", async () => {
    const sheet = new FakeSheet();
    // 1st sync: empty sheet -> nothing to import, every tab is created
    const first = await syncWithSheet(deps, sheet, null, NOW);
    expect(first.tabs).toEqual([TAB.children, TAB.attendance, TAB.standings, TAB.activities]);
    expect(sheet.tabs.get(TAB.children)![0]).toEqual(["الكود", "الاسم", "الفصل", "اسم المستخدم", "كلمة السر"]);

    // servants type kids into the sheet (name + class only)
    const kidsTab = sheet.tabs.get(TAB.children)!;
    kidsTab.push(["", "مينا", "A", "", ""], ["", "مارك", "B", "", ""], ["", "بولا", "C", "", ""]);
    const second = await syncWithSheet(deps, sheet, null, NOW);
    expect(second.import.children.created).toBe(3);
    const after = sheet.tabs.get(TAB.children)!;
    expect(after).toHaveLength(4);
    const row = after.find((r) => r[1] === "مينا")!;
    expect(row[0]).toBe("A-001");
    expect(row[3]).toBe("a001");
    expect(String(row[4])).toMatch(/^[a-zA-Z2-9]{10}$/); // random password written next to the kid
    const pw = row[4];

    // servants mark attendance in the live sheet
    const att = sheet.tabs.get(TAB.attendance)!;
    att.find((r) => r[0] === "A-001")![3] = "✓";
    att.find((r) => r[0] === "B-001")![3] = 5;
    const third = await syncWithSheet(deps, sheet, null, NOW);
    expect(third.import.attendance).toMatchObject({ created: 2 });
    expect(third.import.children.created).toBe(0);
    expect(sheet.tabs.get(TAB.children)!.find((r) => r[0] === "A-001")![4]).toBe(pw); // password kept
    expect((await store.load()).season.sheetSyncedAt).toBe(NOW.toISOString());
    const standings = sheet.tabs.get(TAB.standings)!;
    expect(standings[0][0]).toBe("الفصل");

    // a fourth sync with no edits changes nothing
    const fourth = await syncWithSheet(deps, sheet, null, NOW);
    expect(fourth.import.attendance).toMatchObject({ created: 0, voided: 0, restored: 0 });

    // after handing out the logins, passwords are removed from the sheet
    await clearSheetPasswords(deps, sheet);
    expect(sheet.tabs.get(TAB.children)!.every((r, i) => i === 0 || r[4] === "")).toBe(true);
    await syncWithSheet(deps, sheet, null, NOW);
    expect(sheet.tabs.get(TAB.children)!.every((r, i) => i === 0 || r[4] === "")).toBe(true);
  });

  it("understands a sheet url or id", () => {
    expect(parseSheetId("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0")).toBe("1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789");
    expect(parseSheetId("1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789")).toBe("1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789");
    expect(parseSheetId("not a sheet")).toBeNull();
  });
});

describe("Excel files", () => {
  it("round-trips a workbook (Arabic text, numbers, several sheets)", async () => {
    const buf = await writeWorkbook([
      { name: TAB.children, rows: [["الكود", "الاسم", "الفصل"], ["A-001", "مينا", "الفصل الأول"]] },
      { name: TAB.attendance, rows: [["الكود", "x"], ["A-001", 7]] },
    ]);
    const wb = await readWorkbook(buf);
    expect(Object.keys(wb)).toEqual([TAB.children, TAB.attendance]);
    expect(wb[TAB.children][1]).toEqual(["A-001", "مينا", "الفصل الأول"]);
    expect(wb[TAB.attendance][1][1]).toBe(7);
  });

  it("rejects files that are not workbooks", async () => {
    await expect(readWorkbook(Buffer.from("name,class\nمينا,A"))).rejects.toThrow();
  });

  it("imports an uploaded workbook end to end", async () => {
    const buf = await writeWorkbook([{ name: TAB.children, rows: [["الاسم", "الفصل"], ["مينا", "A"], ["مارك", "B"]] }]);
    const wb = await readWorkbook(buf);
    const rep = await importFromTables(deps, null, { children: wb[TAB.children] });
    expect(rep.credentials).toHaveLength(2);
    expect(rep.credentials[0]).toMatchObject({ code: "A-001", className: "الفصل الأول", username: "a001" });
  });
});
