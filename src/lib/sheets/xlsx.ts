import ExcelJS from "exceljs";
import type { Cell, Table } from "./tables";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 3000;

export async function writeWorkbook(sheets: { name: string; rows: Table }[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Champions League";
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31), { views: [{ rightToLeft: true, state: "frozen", xSplit: 2, ySplit: 1 }] });
    for (const r of s.rows) ws.addRow(r.map((c) => (c === null ? "" : c)));
    ws.getRow(1).font = { bold: true };
    ws.columns.forEach((col, i) => {
      const longest = Math.max(...s.rows.map((r) => String(r[i] ?? "").length), 6);
      col.width = Math.min(60, Math.max(8, longest + 2));
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const text = (v: ExcelJS.CellValue): Cell => {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" || typeof v === "boolean") return v;
  if (typeof v === "string") return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("result" in v) return text(v.result as ExcelJS.CellValue);
    if ("text" in v) return String(v.text);
  }
  return String(v);
};

export class WorkbookError extends Error {}

export async function readWorkbook(buf: Buffer): Promise<Record<string, Table>> {
  if (buf.length > MAX_BYTES) throw new WorkbookError("الملف كبير أوي.");
  if (buf.subarray(0, 2).toString() !== "PK") throw new WorkbookError("ده مش ملف إكسل (xlsx).");
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
  } catch {
    throw new WorkbookError("مش قادرين نقرا ملف الإكسل ده.");
  }
  const out: Record<string, Table> = {};
  wb.eachSheet((ws) => {
    if (ws.rowCount > MAX_ROWS) throw new WorkbookError("الملف فيه صفوف كتير أوي.");
    const rows: Table = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cells: Cell[] = [];
      for (let i = 1; i <= row.cellCount; i++) cells.push(text(row.getCell(i).value));
      rows.push(cells);
    });
    out[ws.name] = rows;
  });
  return out;
}
