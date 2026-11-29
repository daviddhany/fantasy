import { importFromTables, buildSheetTabs, type ImportReport, type PipelineDeps } from "./pipeline";
import type { SheetsApi } from "./google";
import { TAB, parseChildrenTable, buildChildrenTable } from "./tables";

export interface SyncReport {
  at: string;
  import: ImportReport;
  tabs: string[];
}

/**
 * Pull first, then push, so nothing typed in the sheet is overwritten:
 *  1. read the Children and Attendance tabs and apply them (new kids get logins with random passwords,
 *     attendance marks become participation records);
 *  2. rewrite every tab from the app's data (new kids' passwords appear in the Password column).
 * Passwords already showing in the sheet are kept until a servant clears them.
 */
export async function syncWithSheet(deps: PipelineDeps, sheets: SheetsApi, actor: string | null, now = new Date()): Promise<SyncReport> {
  const kidsTab = await sheets.readTab(TAB.children);
  const attTab = await sheets.readTab(TAB.attendance);
  const imp = await importFromTables(deps, actor, { children: kidsTab, attendance: attTab });

  const shown = new Map<string, string>();
  for (const r of parseChildrenTable(kidsTab).rows) if (r.code && r.password) shown.set(r.code, r.password);
  for (const c of imp.credentials) shown.set(c.code, c.password);

  const state = await deps.read();
  const tabs = buildSheetTabs(state, shown);
  for (const t of tabs) {
    await sheets.writeTab(t.name, t.rows);
    // colours are a nicety: a failure here must never stop the data from syncing
    try {
      await sheets.style?.(t.name, { kind: t.name === TAB.attendance ? "attendance" : "plain", rows: t.rows.length, cols: Math.max(...t.rows.map((r) => r.length), 1), frozenCols: t.name === TAB.attendance ? 3 : 0 });
    } catch (e) {
      console.error("sheet styling failed", e);
    }
  }
  await deps.mutate(actor, (s) => {
    s.season.sheetSyncedAt = now.toISOString();
  });
  return { at: now.toISOString(), import: imp, tabs: tabs.map((t) => t.name) };
}

/** Removes every password from the sheet (after the logins were handed out). */
export async function clearSheetPasswords(deps: PipelineDeps, sheets: SheetsApi): Promise<void> {
  await sheets.writeTab(TAB.children, buildChildrenTable(await deps.read(), new Map()));
}
