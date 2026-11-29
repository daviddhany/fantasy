import { rankRows, seasonTotals, sortedRounds, usernameForCode, type AttendanceMark, type ImportRow, type State } from "../domain";

// Pure table (rows x cells) builders and parsers shared by the Excel export/import and the Google Sheet sync.

export type Cell = string | number | boolean | null;
export type Table = Cell[][];

export const TAB = {
  children: "الأولاد",
  attendance: "الحضور",
  standings: "الترتيب",
  activities: "الأنشطة",
} as const;

const H = {
  code: ["الكود", "كود", "code"],
  name: ["الاسم", "اسم", "اسم الطفل", "name"],
  class: ["الفصل", "فصل", "class"],
  grade: ["السنة", "سنة", "الصف", "المرحلة", "grade", "year"],
  username: ["اسم المستخدم", "username", "user"],
  password: ["كلمة السر", "كلمة المرور", "الباسورد", "باسورد", "الرقم السري", "الرقم السرى", "password", "pass", "pwd"],
};

const norm = (v: Cell) => String(v ?? "").trim();
/** Header text without notes in brackets: "Password (birthday)" and "Class(osra)" mean "password" and "class". */
const headerKey = (v: Cell) => norm(v).replace(/[(（\[][^)）\]]*[)）\]]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const col = (header: Cell[], names: string[]) => header.findIndex((h) => names.includes(headerKey(h)));

// ------------------------------------------------------------------ children

export interface ChildCredential {
  username: string;
  password: string;
}

/** Children tab. The password column only ever holds passwords that were just generated (or kept by the sheet). */
export function buildChildrenTable(state: State, passwords: Map<string, string> = new Map()): Table {
  const accountByChild = new Map(state.accounts.filter((a) => a.role === "guardian").flatMap((a) => a.childIds.map((c) => [c, a] as const)));
  const cls = new Map(state.classes.map((k) => [k.id, k]));
  const rows = state.children
    .filter((c) => !c.archived && !c.isServant)
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((c) => [c.code, c.displayName, cls.get(c.classId ?? "")?.name ?? "", accountByChild.get(c.id)?.username ?? usernameForCode(c.code, state.league.codePrefix), passwords.get(c.code) ?? ""]);
  return [["الكود", "الاسم", "الفصل", "اسم المستخدم", "كلمة السر"], ...rows];
}

export interface ParsedChildren {
  rows: (ImportRow & { password?: string })[];
  problems: string[];
}

export function parseChildrenTable(table: Table): ParsedChildren {
  const header = table[0] ?? [];
  const iName = col(header, H.name);
  const iClass = col(header, H.class);
  const iCode = col(header, H.code);
  const iGrade = col(header, H.grade);
  const iPass = col(header, H.password);
  if (iName < 0) return { rows: [], problems: ["مفيش عمود \"الاسم\" في الشيت."] };
  const problems: string[] = [];
  // a column we do not understand (e.g. a differently spelled "password") must never be ignored silently
  const known = new Set(Object.values(H).flat());
  for (const h of header) if (norm(h) && !known.has(headerKey(h))) problems.push(`العمود "${norm(h)}" مش معروف وهيتجاهل. استخدم: الاسم، الفصل، كلمة السر.`);
  const rows: ParsedChildren["rows"] = [];
  for (const r of table.slice(1)) {
    const name = norm(r[iName]);
    if (!name) continue; // blank line
    rows.push({ name, classText: iClass >= 0 ? norm(r[iClass]) : "", gradeText: iGrade >= 0 ? norm(r[iGrade]) : undefined, code: iCode >= 0 && norm(r[iCode]) ? norm(r[iCode]) : undefined, password: iPass >= 0 && norm(r[iPass]) ? norm(r[iPass]) : undefined });
  }
  return { rows, problems };
}

// ------------------------------------------------------------------ attendance matrix

const ID_SUFFIX = /#([0-9a-f]{8})\s*$/i;

export function occurrenceHeader(state: State, occurrenceId: string): string {
  const o = state.occurrences.find((x) => x.id === occurrenceId)!;
  const r = state.rounds.find((x) => x.id === o.roundId)!;
  const a = state.activities.find((x) => x.id === o.activityId)!;
  return `${r.name} | ${a.name} | ${o.date} #${o.id.slice(0, 8)}`;
}

/** Rows = kids, columns = the occurrences that can already be recorded (round not "upcoming"). */
export function buildAttendanceTable(state: State): Table {
  const order = new Map(sortedRounds(state).map((r) => [r.id, r]));
  const occs = state.occurrences
    .filter((o) => order.get(o.roundId) && order.get(o.roundId)!.status !== "upcoming" && state.activities.some((a) => a.id === o.activityId))
    .sort((a, b) => order.get(a.roundId)!.number - order.get(b.roundId)!.number || a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const cls = new Map(state.classes.map((k) => [k.id, k]));
  const rec = new Map(state.participation.filter((p) => !p.voided).map((p) => [`${p.occurrenceId}:${p.playerId}`, p]));
  const actPoints = (oid: string) => {
    const o = state.occurrences.find((x) => x.id === oid)!;
    return o.pointsOverride ?? state.activities.find((a) => a.id === o.activityId)!.points;
  };
  const header: Cell[] = ["الكود", "الاسم", "الفصل", ...occs.map((o) => occurrenceHeader(state, o.id))];
  const rows = state.children
    .filter((c) => !c.archived && !c.isServant)
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((c) => [
      c.code,
      c.displayName,
      cls.get(c.classId ?? "")?.name ?? "",
      ...occs.map((o): Cell => {
        const r = rec.get(`${o.id}:${c.id}`);
        if (!r) return "";
        return r.points === actPoints(o.id) ? "✓" : r.points;
      }),
    ]);
  return [header, ...rows];
}

const YES = new Set(["✓", "✔", "x", "yes", "y", "true", "present", "نعم", "حاضر", "ح", "1", "1.0"]);
const NO = new Set(["-", "no", "n", "false", "absent", "لا", "لأ", "غ", "غايب", "غائب", "0", "0.0"]);

export interface ParsedAttendance {
  marks: AttendanceMark[];
  problems: string[];
  /** columns that could not be matched to an occurrence (header edited or occurrence deleted) */
  ignoredColumns: string[];
  unknownRows: string[];
}

export function parseAttendanceTable(state: State, table: Table): ParsedAttendance {
  const out: ParsedAttendance = { marks: [], problems: [], ignoredColumns: [], unknownRows: [] };
  const header = table[0] ?? [];
  const iCode = col(header, H.code);
  if (iCode < 0) return { ...out, problems: ["مفيش عمود \"الكود\" في شيت الحضور."] };
  const cols: { index: number; occurrenceId: string }[] = [];
  header.forEach((h, index) => {
    const m = ID_SUFFIX.exec(norm(h));
    if (!m) {
      if (index > 2 && norm(h)) out.ignoredColumns.push(norm(h));
      return;
    }
    const hits = state.occurrences.filter((o) => o.id.toLowerCase().startsWith(m[1].toLowerCase()));
    if (hits.length === 1) cols.push({ index, occurrenceId: hits[0].id });
    else out.ignoredColumns.push(norm(h));
  });
  const byCode = new Map(state.children.map((c) => [c.code.toLowerCase(), c]));
  table.slice(1).forEach((row, i) => {
    const code = norm(row[iCode]).toLowerCase();
    if (!code) return;
    const child = byCode.get(code);
    if (!child) return void out.unknownRows.push(norm(row[iCode]));
    for (const c of cols) {
      const raw = row[c.index];
      const text = norm(raw).toLowerCase();
      if (text === "") continue; // blank = no information (never removes a record)
      if (YES.has(text)) out.marks.push({ occurrenceId: c.occurrenceId, childId: child.id, present: true, points: null });
      else if (NO.has(text)) out.marks.push({ occurrenceId: c.occurrenceId, childId: child.id, present: false, points: null });
      else if (/^\d+(\.\d+)?$/.test(text) && Number(text) <= 100) out.marks.push({ occurrenceId: c.occurrenceId, childId: child.id, present: true, points: Math.round(Number(text)) });
      else out.problems.push(`الصف ${i + 2}، "${norm(raw)}": مش فاهمين العلامة دي. استخدم ✓ أو رقم نقاط أو سيبها فاضية.`);
    }
  });
  return out;
}

// ------------------------------------------------------------------ read-only exports

export function buildStandingsTable(state: State): Table {
  const totals = seasonTotals(state);
  const kids = new Map(state.children.map((c) => [c.id, c]));
  const out: Table = [["الفصل", "المركز", "الفريق", "المدير", "نقاط الموسم", "جولات محسوبة"]];
  const groups = [...state.classes.map((k) => ({ id: k.id as string | null, name: k.name })), { id: null as string | null, name: "كل الفصول" }];
  for (const g of groups) {
    const teams = state.teams
      .filter((t) => !t.archived && (g.id === null || kids.get(t.managerChildId)?.classId === g.id))
      .map((t) => ({ id: t.id, name: t.name, total: totals.get(t.id)?.total ?? 0, rounds: totals.get(t.id)?.rounds ?? 0, manager: kids.get(t.managerChildId)?.displayName ?? "" }));
    for (const r of rankRows(teams)) out.push([g.name, r.rank, r.row.name, r.row.manager, r.row.total, r.row.rounds]);
  }
  return out;
}

export function buildActivitiesTable(state: State): Table {
  return [
    ["النشاط", "النقاط", "التكرار", "يُحسب كمشاركة", "الحالة", "نسخة القاعدة"],
    ...state.activities.map((a) => [a.name, a.points, a.recurrence, a.countsAsParticipation ? "نعم" : "لأ", a.status, a.version]),
  ];
}
