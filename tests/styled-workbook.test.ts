import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { recordParticipation, sortedRounds } from "@/lib/domain";
import { buildStyledWorkbook } from "@/lib/sheets/styled";
import { buildAttendanceTable, buildChildrenTable, parseAttendanceTable, parseChildrenTable } from "@/lib/sheets/tables";
import { readWorkbook } from "@/lib/sheets/xlsx";
import { buildDemoState } from "@/lib/testing/demo-data";

// The colourful Excel file must look good AND stay importable (same tab names, headers and cell values).
const now = new Date("2026-11-10T10:00:00Z");
const argb = (c: ExcelJS.Cell) => (c.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb;

describe("styled workbook", () => {
  it("keeps the importable tabs identical to the plain tables and colours done / not done", async () => {
    const s = buildDemoState(now, "pw-test-1234");
    const past = sortedRounds(s).filter((r) => r.status !== "upcoming");
    const occ = s.occurrences.find((o) => past.some((r) => r.id === o.roundId) && o.date <= "2026-11-10")!;
    const kids = s.children.filter((c) => !c.isServant);
    recordParticipation(s, { now, actorAccountId: null }, { occurrenceId: occ.id, playerIds: kids.slice(0, 5).map((c) => c.id), confirmFinalized: true, reason: "test" });

    const buf = await buildStyledWorkbook(s, new Map(), now);
    const tabs = await readWorkbook(buf);
    expect(Object.keys(tabs)).toEqual(["ملخص", "الحضور", "الأولاد", "الترتيب", "الأنشطة"]);

    // importable: reading the styled file gives exactly the same marks / kids as the plain table
    const plain = buildAttendanceTable(s);
    const fromFile = parseAttendanceTable(s, tabs["الحضور"]);
    expect(fromFile.problems).toEqual([]);
    expect(fromFile.ignoredColumns).toEqual([]);
    expect(fromFile.marks).toEqual(parseAttendanceTable(s, plain).marks);
    expect(fromFile.marks.length).toBeGreaterThan(5);
    expect(parseChildrenTable(tabs["الأولاد"]).rows).toEqual(parseChildrenTable(buildChildrenTable(s)).rows);

    // colours: green = came, red = session already passed and not marked, grey = not due yet
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("الحضور")!;
    const colIndex = plain[0].findIndex((h) => String(h).includes(`#${occ.id.slice(0, 8)}`)) + 1;
    const came = plain.findIndex((r, i) => i > 0 && r[colIndex - 1] === "✓");
    const missed = plain.findIndex((r, i) => i > 0 && r[colIndex - 1] === "");
    expect(came).toBeGreaterThan(0);
    expect(missed).toBeGreaterThan(0);
    expect(argb(ws.getCell(came + 1, colIndex))).toBe("FF86EFAC"); // marked present = green
    expect(String(ws.getCell(came + 1, colIndex).value)).toBe("✓");
    expect(argb(ws.getCell(missed + 1, colIndex))).toBe("FFFECACA"); // not marked, the session has passed = red
    const futureCol = plain[0].findIndex((h, i) => i >= 3 && !String(h).includes(`#${occ.id.slice(0, 8)}`)) + 1;
    expect(futureCol).toBeGreaterThan(3);
    // editing in Excel recolours: conditional formatting is on the data range
    expect((ws as unknown as { conditionalFormattings: unknown[] }).conditionalFormattings.length).toBeGreaterThan(0);
    // the summary tab has a title and one row per child
    const summary = wb.getWorksheet("ملخص")!;
    expect(String(summary.getCell(1, 1).value)).toContain("ملخص الحضور");
    expect(summary.rowCount).toBeGreaterThanOrEqual(4 + kids.length);
  });
});
