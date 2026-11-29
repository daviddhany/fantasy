import { JWT } from "google-auth-library";
import { ConfigError } from "../config";
import type { Cell, Table } from "./tables";

// Thin Google Sheets client (service account). The servants share their sheet with the service account's
// email address (Editor). Nothing is stored in Google except what the league already shows to its servants.

export interface SheetsApi {
  /** values of a tab; [] when the tab does not exist yet */
  readTab(tab: string): Promise<Table>;
  /** creates the tab if needed, clears its values and writes the table */
  writeTab(tab: string, rows: Table): Promise<void>;
  /** best effort: colours, widths and green/red rules for a tab that was just written (never breaks a sync) */
  style?(tab: string, spec: { kind: "attendance" | "plain"; rows: number; cols: number; frozenCols: number }): Promise<void>;
}

interface Credentials {
  client_email: string;
  private_key: string;
}

export function serviceAccount(): Credentials | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const j = JSON.parse(raw) as Credentials;
    if (!j.client_email || !j.private_key) return null;
    return { client_email: j.client_email, private_key: j.private_key.replace(/\\n/g, "\n") };
  } catch {
    return null;
  }
}

export const serviceAccountEmail = () => serviceAccount()?.client_email ?? null;

/** Accepts a full sheet URL or a bare id. */
export function parseSheetId(input: string): string | null {
  const t = input.trim();
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/.exec(t);
  if (m) return m[1];
  return /^[a-zA-Z0-9_-]{20,}$/.test(t) ? t : null;
}

const colName = (n: number) => {
  let s = "";
  for (let i = n; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
};

export function googleSheets(sheetId: string, fetchImpl: typeof fetch = fetch): SheetsApi {
  const creds = serviceAccount();
  if (!creds) throw new ConfigError("GOOGLE_SERVICE_ACCOUNT_JSON is required to use a Google Sheet.");
  const jwt = new JWT({ email: creds.client_email, key: creds.private_key, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}`;
  const call = async (path: string, init: RequestInit = {}) => {
    const { token } = await jwt.getAccessToken();
    const res = await fetchImpl(base + path, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}`, "content-type": "application/json" } });
    return res;
  };
  const q = (tab: string) => encodeURIComponent(`'${tab.replace(/'/g, "''")}'`);
  const fail = async (what: string, res: Response) => {
    const body = await res.text().catch(() => "");
    if (res.status === 403 || res.status === 404) throw new ConfigError(`Google Sheet: no access (${res.status}). Share the sheet with ${creds.client_email} as Editor. ${what}`);
    throw new Error(`Google Sheets ${what} failed: ${res.status} ${body.slice(0, 200)}`);
  };
  return {
    async readTab(tab) {
      const res = await call(`/values/${q(tab)}?valueRenderOption=FORMATTED_VALUE`);
      if (res.status === 400) return []; // tab does not exist
      if (!res.ok) return fail("read", res);
      const json = (await res.json()) as { values?: Cell[][] };
      return json.values ?? [];
    },
    async writeTab(tab, rows) {
      const add = await call(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: [{ addSheet: { properties: { title: tab, rightToLeft: true } } }] }) });
      if (!add.ok && add.status !== 400) return fail("add tab", add); // 400 = already exists
      const clear = await call(`/values/${q(tab)}:clear`, { method: "POST", body: "{}" });
      if (!clear.ok) return fail("clear", clear);
      if (!rows.length) return;
      const width = Math.max(...rows.map((r) => r.length), 1);
      const range = `${q(tab)}!A1:${colName(width)}${rows.length}`;
      const put = await call(`/values/${range}?valueInputOption=RAW`, { method: "PUT", body: JSON.stringify({ range: decodeURIComponent(range), majorDimension: "ROWS", values: rows.map((r) => r.map((c) => (c === null ? "" : c))) }) });
      if (!put.ok) return fail("write", put);
    },
    async style(tab, spec) {
      const metaRes = await call("?fields=sheets(properties(sheetId,title),conditionalFormats)");
      if (!metaRes.ok) return;
      const meta = (await metaRes.json()) as { sheets?: { properties: { sheetId: number; title: string }; conditionalFormats?: unknown[] }[] };
      const sheet = meta.sheets?.find((s) => s.properties.title === tab);
      if (!sheet) return;
      const sheetId = sheet.properties.sheetId;
      const rgb = (r: number, g: number, b: number) => ({ red: r / 255, green: g / 255, blue: b / 255 });
      const requests: unknown[] = [];
      // the rules are rebuilt on every sync: remove the old ones first so they never pile up
      for (let i = (sheet.conditionalFormats?.length ?? 0) - 1; i >= 0; i--) requests.push({ deleteConditionalFormatRule: { sheetId, index: i } });
      requests.push({ updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1, frozenColumnCount: spec.frozenCols } }, fields: "gridProperties.frozenRowCount,gridProperties.frozenColumnCount" } });
      requests.push({
        repeatCell: {
          range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: spec.cols },
          cell: { userEnteredFormat: { backgroundColor: rgb(76, 29, 149), horizontalAlignment: "CENTER", verticalAlignment: "MIDDLE", wrapStrategy: "WRAP", textFormat: { bold: true, fontSize: 11, foregroundColor: rgb(255, 255, 255) } } },
          fields: "userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,wrapStrategy,textFormat)",
        },
      });
      requests.push({ updateDimensionProperties: { range: { sheetId, dimension: "ROWS", startIndex: 0, endIndex: 1 }, properties: { pixelSize: spec.kind === "attendance" ? 110 : 36 }, fields: "pixelSize" } });
      requests.push({ updateDimensionProperties: { range: { sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: spec.cols }, properties: { pixelSize: spec.kind === "attendance" ? 120 : 130 }, fields: "pixelSize" } });
      if (spec.kind === "attendance" && spec.rows > 1 && spec.cols > spec.frozenCols) {
        const range = { sheetId, startRowIndex: 1, endRowIndex: spec.rows, startColumnIndex: spec.frozenCols, endColumnIndex: spec.cols };
        requests.push({ repeatCell: { range, cell: { userEnteredFormat: { horizontalAlignment: "CENTER", verticalAlignment: "MIDDLE", textFormat: { bold: true, fontSize: 13 } } }, fields: "userEnteredFormat(horizontalAlignment,verticalAlignment,textFormat)" } });
        const rule = (type: string, value: string | null, bg: ReturnType<typeof rgb>, fg: ReturnType<typeof rgb>) => ({
          addConditionalFormatRule: { index: 0, rule: { ranges: [range], booleanRule: { condition: { type, values: value === null ? [] : [{ userEnteredValue: value }] }, format: { backgroundColor: bg, textFormat: { foregroundColor: fg, bold: true } } } } },
        });
        requests.push(rule("TEXT_EQ", "\u2713", rgb(134, 239, 172), rgb(20, 83, 45)));
        requests.push(rule("NUMBER_GREATER", "0", rgb(134, 239, 172), rgb(20, 83, 45)));
        requests.push(rule("TEXT_EQ", "\u063A", rgb(254, 202, 202), rgb(153, 27, 27)));
      }
      const res = await call(":batchUpdate", { method: "POST", body: JSON.stringify({ requests }) });
      if (!res.ok) throw new Error(`Google Sheets style failed: ${res.status}`);
    },
  };
}
