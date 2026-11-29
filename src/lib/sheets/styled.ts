import ExcelJS from "exceljs";
import type { ActivityOccurrence, State } from "../domain";
import { TAB, buildActivitiesTable, buildAttendanceTable, buildChildrenTable, buildStandingsTable, type Table } from "./tables";

// The Excel file the servants open every week: colourful, readable at a glance and still importable.
//  - الحضور  : one row per child, one column per session. Green = came / done, red = did not (session already passed),
//              grey = session not due yet. Typing ✓, غ or a number re-colours the cell (conditional formatting).
//  - ملخص   : who is doing well and who needs a follow-up, per activity.
// The cell VALUES of the الأولاد and الحضور tabs are exactly what the importer reads; only the look changes.

const PURPLE = "FF4C1D95";
const PINK = "FFDB2777";
const HEADS = ["FF7C3AED", "FF0891B2", "FFEA580C", "FFDB2777", "FF16A34A", "FF4F46E5", "FF0D9488", "FFB45309"];
const GREEN = { fill: "FF86EFAC", text: "FF14532D" };
const RED = { fill: "FFFECACA", text: "FF991B1B" };
const AMBER = { fill: "FFFDE68A", text: "FF92400E" };
const GRAY = { fill: "FFF1F5F9", text: "FF64748B" };
const WHITE = "FFFFFFFF";
const FONT = "Segoe UI";

const solid = (argb: string): ExcelJS.Fill => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
const thin: Partial<ExcelJS.Borders> = {
  top: { style: "thin", color: { argb: WHITE } },
  bottom: { style: "thin", color: { argb: WHITE } },
  left: { style: "thin", color: { argb: WHITE } },
  right: { style: "thin", color: { argb: WHITE } },
};

function head(row: ExcelJS.Row, argb = PURPLE, height = 30) {
  row.height = height;
  row.eachCell((c) => {
    c.fill = solid(argb);
    c.font = { name: FONT, bold: true, size: 12, color: { argb: WHITE } };
    c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    c.border = thin;
  });
}

function paint(c: ExcelJS.Cell, tone: { fill: string; text: string }, bold = false, size = 12) {
  c.fill = solid(tone.fill);
  c.font = { name: FONT, bold, size, color: { argb: tone.text } };
  c.alignment = { horizontal: "center", vertical: "middle" };
  c.border = thin;
}

const todayCairo = (now: Date) => now.toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
const ratioTone = (r: number) => (r >= 0.8 ? GREEN : r >= 0.5 ? AMBER : RED);

interface Col {
  occ: ActivityOccurrence;
  activityId: string;
  activity: string;
  round: string;
  date: string;
  due: boolean;
  color: string;
  idTag: string;
}

/** The sessions that appear as columns of the attendance tab, decoded from its (importable) header. */
function columnsOf(state: State, table: Table, today: string): Col[] {
  const out: Col[] = [];
  (table[0] ?? []).forEach((h, i) => {
    if (i < 3) return;
    const m = /#([0-9a-f]{8})\s*$/i.exec(String(h));
    const occ = m ? state.occurrences.find((o) => o.id.toLowerCase().startsWith(m[1].toLowerCase())) : undefined;
    if (!occ) return;
    const act = state.activities.find((a) => a.id === occ.activityId);
    const idx = Math.max(0, state.activities.findIndex((a) => a.id === occ.activityId));
    out.push({ occ, activityId: occ.activityId, activity: act?.name ?? "", round: state.rounds.find((r) => r.id === occ.roundId)?.name ?? "", date: occ.date, due: occ.date <= today, color: HEADS[idx % HEADS.length], idTag: m![1] });
  });
  return out;
}

function addAttendance(wb: ExcelJS.Workbook, state: State, passwordsUnused: unknown, today: string): { cols: Col[]; table: Table } {
  const table = buildAttendanceTable(state);
  const ws = wb.addWorksheet(TAB.attendance, { views: [{ rightToLeft: true, state: "frozen", xSplit: 3, ySplit: 1, zoomScale: 100 }], properties: { tabColor: { argb: "FF16A34A" } } });
  const cols = columnsOf(state, table, today);
  const rows = table.slice(1);
  const header = ws.addRow(table[0].map(() => ""));
  // the machine-readable id stays in the header text (the importer needs it) but is printed tiny, in the header colour
  [1, 2, 3].forEach((n, i) => (header.getCell(n).value = String(table[0][i])));
  cols.forEach((c, i) => {
    header.getCell(4 + i).value = {
      richText: [
        { text: `${c.round}\n`, font: { name: FONT, bold: true, size: 12, color: { argb: WHITE } } },
        { text: `${c.activity}\n`, font: { name: FONT, bold: true, size: 11, color: { argb: WHITE } } },
        { text: c.date, font: { name: FONT, size: 9, color: { argb: "FFF5F3FF" } } },
        { text: ` #${c.idTag}`, font: { name: FONT, size: 5, color: { argb: c.color } } },
      ],
    };
  });
  head(header, PURPLE, 96);
  cols.forEach((c, i) => (header.getCell(4 + i).fill = solid(c.color)));
  for (const r of rows) {
    const row = ws.addRow(r.map((v) => (v === null ? "" : v)));
    row.height = 26;
    [1, 2, 3].forEach((n) => {
      const cell = row.getCell(n);
      cell.font = { name: FONT, size: n === 2 ? 12 : 10, bold: n === 2, color: { argb: "FF1E1B4B" } };
      cell.alignment = { horizontal: n === 2 ? "right" : "center", vertical: "middle" };
      cell.fill = solid("FFF5F3FF");
      cell.border = thin;
    });
    cols.forEach((c, i) => {
      const cell = row.getCell(4 + i);
      const v = r[3 + i];
      if (v === "✓") paint(cell, GREEN, true, 16);
      else if (typeof v === "number") paint(cell, GREEN, true, 13);
      else if (c.due) paint(cell, RED, true, 12); // the session already took place and the child was not marked
      else paint(cell, GRAY);
    });
  }
  // totals line: how many came to each session (column A stays empty, so the importer ignores this row)
  if (cols.length) {
    const total = ws.addRow(["", "عدد الحاضرين", "", ...cols.map((_, i) => rows.filter((r) => r[3 + i] === "✓" || typeof r[3 + i] === "number").length)]);
    total.height = 28;
    total.eachCell((cell, n) => {
      cell.font = { name: FONT, bold: true, size: 12, color: { argb: WHITE } };
      cell.fill = solid(n <= 3 ? PURPLE : PINK);
      cell.alignment = { horizontal: "center", vertical: "middle" };
    });
  }
  ws.getColumn(1).width = 9;
  ws.getColumn(2).width = 26;
  ws.getColumn(3).width = 14;
  cols.forEach((_, i) => (ws.getColumn(4 + i).width = 17));
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 3 + cols.length } };
  ws.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  // typing in Excel re-colours the cell: ✓ or a number = done (green), غ = absent (red)
  if (cols.length && rows.length) {
    const ref = `D2:${ws.getColumn(3 + cols.length).letter}${rows.length + 1}`;
    const style = (t: { fill: string; text: string }) => ({ fill: { type: "pattern" as const, pattern: "solid" as const, bgColor: { argb: t.fill } }, font: { bold: true, color: { argb: t.text } } });
    ws.addConditionalFormatting({
      ref,
      rules: [
        { type: "cellIs", operator: "equal", formulae: ['"✓"'], priority: 1, style: style(GREEN) },
        { type: "cellIs", operator: "greaterThan", formulae: ["0"], priority: 2, style: style(GREEN) },
        { type: "cellIs", operator: "equal", formulae: ['"غ"'], priority: 3, style: style(RED) },
        { type: "cellIs", operator: "equal", formulae: ['"-"'], priority: 4, style: style(RED) },
      ],
    });
  }
  return { cols, table };
}

function addSummary(wb: ExcelJS.Workbook, state: State, cols: Col[], table: Table) {
  const ws = wb.addWorksheet("ملخص", { views: [{ rightToLeft: true, state: "frozen", ySplit: 4 }], properties: { tabColor: { argb: PURPLE } } });
  const due = cols.filter((c) => c.due);
  const acts = [...new Set(due.map((c) => c.activityId))];
  const width = 5 + acts.length;
  const kids = table.slice(1).map((r) => ({ code: String(r[0]), name: String(r[1]), cls: String(r[2]), vals: r.slice(3) }));
  const done = (vals: (string | number | boolean | null)[], idx: number) => vals[idx] === "✓" || typeof vals[idx] === "number";
  const pts = new Map<string, number>();
  const byCode = new Map(state.children.map((c) => [c.code, c]));
  for (const p of state.participation) if (!p.voided) pts.set(p.playerId, (pts.get(p.playerId) ?? 0) + p.points);

  const rowsOut = kids.map((k) => {
    const dueIdx = cols.map((c, i) => (c.due ? i : -1)).filter((i) => i >= 0);
    const doneN = dueIdx.filter((i) => done(k.vals, i)).length;
    const perAct = acts.map((a) => {
      const idx = cols.map((c, i) => (c.activityId === a && c.due ? i : -1)).filter((i) => i >= 0);
      return { done: idx.filter((i) => done(k.vals, i)).length, total: idx.length };
    });
    return { ...k, doneN, total: dueIdx.length, ratio: dueIdx.length ? doneN / dueIdx.length : 0, perAct, points: pts.get(byCode.get(k.code)?.id ?? "") ?? 0 };
  });
  rowsOut.sort((a, b) => b.ratio - a.ratio || a.name.localeCompare(b.name));
  const avg = rowsOut.length ? Math.round((rowsOut.reduce((s, r) => s + r.ratio, 0) / rowsOut.length) * 100) : 0;

  ws.mergeCells(1, 1, 1, width);
  const title = ws.getCell(1, 1);
  title.value = `${state.league.name} · ملخص الحضور والتسميع`;
  title.font = { name: FONT, bold: true, size: 20, color: { argb: WHITE } };
  title.fill = solid(PURPLE);
  title.alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(1).height = 44;
  ws.mergeCells(2, 1, 2, width);
  const sub = ws.getCell(2, 1);
  sub.value = `عدد الأولاد: ${kids.length}   ·   مواعيد حصلت: ${due.length}   ·   متوسط الحضور: ${avg}%`;
  sub.font = { name: FONT, bold: true, size: 13, color: { argb: PURPLE } };
  sub.fill = solid("FFEDE9FE");
  sub.alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(2).height = 28;
  ws.mergeCells(3, 1, 3, width);
  const legend = ws.getCell(3, 1);
  legend.value = "أخضر = ممتاز (٨٠٪ فأكثر)   ·   أصفر = محتاج شوية اهتمام   ·   أحمر = محتاج متابعة";
  legend.font = { name: FONT, size: 10, color: { argb: "FF475569" } };
  legend.alignment = { horizontal: "center" };

  const h = ws.getRow(4);
  [["الاسم"], ["الفصل"], ["حضر"], ["النسبة"], ...acts.map((a) => [state.activities.find((x) => x.id === a)?.name ?? ""]), ["نقاط الحضور"]].forEach((v, i) => (h.getCell(i + 1).value = v[0]));
  // columns: name, class, done/total, %, one per activity, points
  head(h, PURPLE, 42);
  acts.forEach((a, i) => (h.getCell(5 + i).fill = solid(HEADS[Math.max(0, state.activities.findIndex((x) => x.id === a)) % HEADS.length])));
  h.getCell(5 + acts.length).value = "نقاط الحضور";
  h.getCell(5 + acts.length).fill = solid(PINK);

  rowsOut.forEach((r) => {
    const row = ws.addRow([r.name, r.cls, `${r.doneN} / ${r.total}`, r.total ? r.ratio : "", ...r.perAct.map((p) => (p.total ? `${p.done} / ${p.total}` : "-")), r.points]);
    row.height = 24;
    const n = row.getCell(1);
    n.font = { name: FONT, bold: true, size: 12, color: { argb: "FF1E1B4B" } };
    n.fill = solid("FFF5F3FF");
    n.border = thin;
    n.alignment = { horizontal: "right", vertical: "middle" };
    const c2 = row.getCell(2);
    c2.fill = solid("FFF5F3FF");
    c2.font = { name: FONT, size: 11, color: { argb: "FF475569" } };
    c2.alignment = { horizontal: "center", vertical: "middle" };
    c2.border = thin;
    const tone = r.total ? ratioTone(r.ratio) : GRAY;
    paint(row.getCell(3), tone, true);
    paint(row.getCell(4), tone, true);
    row.getCell(4).numFmt = "0%";
    r.perAct.forEach((p, i) => paint(row.getCell(5 + i), p.total ? ratioTone(p.done / p.total) : GRAY, true));
    paint(row.getCell(5 + acts.length), { fill: "FFFCE7F3", text: "FF9D174D" }, true, 13);
  });
  ws.getColumn(1).width = 26;
  ws.getColumn(2).width = 14;
  ws.getColumn(3).width = 12;
  ws.getColumn(4).width = 11;
  acts.forEach((_, i) => (ws.getColumn(5 + i).width = 18));
  ws.getColumn(5 + acts.length).width = 14;
  if (!rowsOut.length) ws.addRow(["لسه مفيش أولاد."]);
}

function addChildren(wb: ExcelJS.Workbook, state: State, passwords: Map<string, string>) {
  const t = buildChildrenTable(state, passwords);
  const ws = wb.addWorksheet(TAB.children, { views: [{ rightToLeft: true, state: "frozen", xSplit: 2, ySplit: 1 }], properties: { tabColor: { argb: "FF0891B2" } } });
  t.forEach((r) => ws.addRow(r.map((c) => (c === null ? "" : c))));
  head(ws.getRow(1), "FF0891B2");
  t.slice(1).forEach((r, i) => {
    const row = ws.getRow(i + 2);
    row.height = 24;
    row.eachCell((c) => {
      c.font = { name: FONT, size: 11, color: { argb: "FF0F172A" } };
      c.fill = solid(i % 2 ? "FFECFEFF" : WHITE);
      c.alignment = { horizontal: "center", vertical: "middle" };
      c.border = thin;
    });
    row.getCell(2).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(2).font = { name: FONT, size: 12, bold: true, color: { argb: "FF0F172A" } };
    if (String(r[4] ?? "")) paint(row.getCell(5), AMBER, true, 11);
  });
  [10, 24, 16, 18, 16].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

function addStandings(wb: ExcelJS.Workbook, state: State) {
  const t = buildStandingsTable(state);
  const ws = wb.addWorksheet(TAB.standings, { views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }], properties: { tabColor: { argb: "FFEAB308" } } });
  t.forEach((r) => ws.addRow(r.map((c) => (c === null ? "" : c))));
  head(ws.getRow(1), "FFB45309");
  const medal = [{ fill: "FFFDE68A", text: "FF78350F" }, { fill: "FFE5E7EB", text: "FF374151" }, { fill: "FFFED7AA", text: "FF7C2D12" }];
  t.slice(1).forEach((r, i) => {
    const row = ws.getRow(i + 2);
    row.height = 24;
    const rank = Number(r[1]);
    row.eachCell((c) => {
      c.font = { name: FONT, size: 11, color: { argb: "FF1F2937" } };
      c.fill = solid(i % 2 ? "FFFFFBEB" : WHITE);
      c.alignment = { horizontal: "center", vertical: "middle" };
      c.border = thin;
    });
    if (rank >= 1 && rank <= 3) paint(row.getCell(2), medal[rank - 1], true, 14);
    row.getCell(5).font = { name: FONT, size: 13, bold: true, color: { argb: "FFB45309" } };
  });
  [16, 9, 26, 22, 14, 14].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

function addActivities(wb: ExcelJS.Workbook, state: State) {
  const t = buildActivitiesTable(state);
  const ws = wb.addWorksheet(TAB.activities, { views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }], properties: { tabColor: { argb: "FFDB2777" } } });
  t.forEach((r) => ws.addRow(r.map((c) => (c === null ? "" : c))));
  head(ws.getRow(1), PINK);
  t.slice(1).forEach((r, i) => {
    const row = ws.getRow(i + 2);
    row.height = 24;
    row.eachCell((c) => {
      c.font = { name: FONT, size: 11, color: { argb: "FF1F2937" } };
      c.fill = solid(i % 2 ? "FFFDF2F8" : WHITE);
      c.alignment = { horizontal: "center", vertical: "middle" };
      c.border = thin;
    });
    row.getCell(1).alignment = { horizontal: "right", vertical: "middle" };
    row.getCell(1).font = { name: FONT, size: 12, bold: true, color: { argb: "FF1F2937" } };
    paint(row.getCell(5), r[4] === "active" ? GREEN : GRAY, true, 11);
  });
  [34, 10, 14, 16, 12, 12].forEach((w, i) => (ws.getColumn(i + 1).width = w));
}

/** The whole workbook, styled. `passwords` = passwords that were just generated (never stored anywhere else). */
export async function buildStyledWorkbook(state: State, passwords: Map<string, string> = new Map(), now = new Date()): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Champions League";
  wb.created = now;
  const today = todayCairo(now);
  // the summary is the first tab people see, but it needs the attendance matrix first
  const tmp = new ExcelJS.Workbook();
  const { cols, table } = addAttendance(tmp, state, null, today);
  addSummary(wb, state, cols, table);
  addAttendance(wb, state, null, today);
  addChildren(wb, state, passwords);
  addStandings(wb, state);
  addActivities(wb, state);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
