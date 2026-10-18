"use server";

import { revalidatePath } from "next/cache";
import { guard } from "@/lib/actions-util";
import { DomainError, audit } from "@/lib/domain";
import { requireFullAdmin } from "@/lib/auth/session";
import { parseSheetId, serviceAccountEmail } from "@/lib/sheets/google";
import { importFromTables, type ImportReport } from "@/lib/sheets/pipeline";
import { pipelineDeps, sheetsFor } from "@/lib/sheets/server";
import { clearSheetPasswords, syncWithSheet } from "@/lib/sheets/sync";
import { TAB } from "@/lib/sheets/tables";
import { readWorkbook, writeWorkbook, WorkbookError } from "@/lib/sheets/xlsx";
import { store } from "@/lib/store";

// Excel / Google Sheet data exchange. Admin only (every action re-checks the role on the server).

export interface ImportSummary {
  created: number;
  updated: number;
  accounts: number;
  attendance: { created: number; restored: number; updated: number; voided: number; skippedFinalized: number; skippedUpcoming: number; skippedInactive: number } | null;
  /** Arabic messages (the screen translates them) */
  problems: { row?: number; message: string }[];
  /** base64 xlsx with the new logins (Code, Name, Class, Username, Password) - only in the Excel flow */
  credentialsXlsx: string | null;
}

function summarize(r: ImportReport): ImportSummary {
  const a = r.attendance;
  return {
    created: r.children.created,
    updated: r.children.updated,
    accounts: r.children.accountsCreated,
    attendance: a ? { created: a.created, restored: a.restored, updated: a.updated, voided: a.voided, skippedFinalized: a.skippedFinalized, skippedUpcoming: a.skippedUpcoming, skippedInactive: a.skippedInactive } : null,
    problems: [...r.problems.map((message) => ({ message })), ...r.children.errors, ...(a?.problems ?? []).map((message) => ({ message }))],
    credentialsXlsx: null,
  };
}

export async function saveSheetAction(input: string) {
  return guard(async () => {
    const v = await requireFullAdmin();
    const raw = input.trim();
    const id = raw ? parseSheetId(raw) : null;
    if (raw && !id) throw new DomainError("bad_sheet", "رابط الشيت مش صحيح. انسخ الرابط كامل من المتصفح.");
    await store.mutate(v.account.id, (s, ctx) => {
      s.season.sheetId = id;
      audit(s, ctx, "sheet.connect", "season", s.season.id, { connected: !!id });
    });
    revalidatePath("/admin/data");
    return { serviceEmail: serviceAccountEmail() };
  });
}

/** Pull -> apply -> push. Used by the button and by the scheduled job. */
export async function syncSheetAction() {
  return guard(async () => {
    const v = await requireFullAdmin();
    const state = await store.read();
    const sheets = sheetsFor(state);
    if (!sheets) throw new DomainError("no_sheet", "اربط شيت جوجل الأول.");
    const report = await syncWithSheet(pipelineDeps, sheets, v.account.id);
    revalidatePath("/admin", "layout");
    return summarize(report.import);
  });
}

export async function clearSheetPasswordsAction() {
  return guard(async () => {
    await requireFullAdmin();
    const sheets = sheetsFor(await store.read());
    if (!sheets) throw new DomainError("no_sheet", "اربط شيت جوجل الأول.");
    await clearSheetPasswords(pipelineDeps, sheets);
    return true;
  });
}

const pick = (wb: Record<string, unknown[][]>, names: string[]) => {
  const key = Object.keys(wb).find((k) => names.includes(k.toLowerCase()));
  return key ? (wb[key] as never) : undefined;
};

export async function importExcelAction(formData: FormData) {
  return guard(async () => {
    const v = await requireFullAdmin();
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw new DomainError("no_file", "اختار ملف إكسل.");
    let wb;
    try {
      wb = await readWorkbook(Buffer.from(await file.arrayBuffer()));
    } catch (e) {
      if (e instanceof WorkbookError) throw new DomainError("bad_workbook", e.message);
      throw e;
    }
    const children = pick(wb, [TAB.children, "children", "kids"]) ?? Object.values(wb)[0];
    const attendance = pick(wb, [TAB.attendance, "attendance"]);
    const report = await importFromTables(pipelineDeps, v.account.id, { children, attendance });
    const summary = summarize(report);
    if (report.credentials.length) {
      const rows = [["الكود", "الاسم", "الفصل", "اسم المستخدم", "كلمة السر"], ...report.credentials.map((c) => [c.code, c.name, c.className, c.username, c.password])];
      summary.credentialsXlsx = (await writeWorkbook([{ name: "كلمات السر", rows }])).toString("base64");
    }
    revalidatePath("/admin", "layout");
    return summary;
  });
}
