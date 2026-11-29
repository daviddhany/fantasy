import {
  DomainError,
  addClass,
  applyChildrenImport,
  audit,
  planChildrenImport,
  resolveClass,
  resolveGrade,
  syncAttendance,
  usernameForCode,
  type Ctx,
  type State,
  type SyncSummary,
} from "../domain";
import { buildAttendanceTable, buildChildrenTable, buildStandingsTable, buildActivitiesTable, parseAttendanceTable, parseChildrenTable, TAB, type Table } from "./tables";

// Imports kids (with random passwords) and attendance from tables, whatever their origin: an uploaded Excel
// file or a Google Sheet. Dependencies are injected so the logic is testable without Supabase or Google.

export interface PipelineDeps {
  read(): Promise<State>;
  mutate<T>(actor: string | null, fn: (state: State, ctx: Ctx) => T): Promise<T>;
  /** creates the login (Auth user / hash) and returns the id for the account row */
  provision(username: string, password: string): Promise<{ id: string; passwordHash: string }>;
  discard(id: string): Promise<void>;
  makePassword(): string;
}

export interface CredentialRow {
  code: string;
  name: string;
  className: string;
  username: string;
  password: string;
}

export interface ImportReport {
  children: { created: number; updated: number; accountsCreated: number; errors: { row: number; message: string }[] };
  attendance: (SyncSummary & { problems: string[]; ignoredColumns: string[]; unknownRows: string[] }) | null;
  credentials: CredentialRow[];
  problems: string[];
}

export async function importFromTables(deps: PipelineDeps, actor: string | null, input: { children?: Table; attendance?: Table }): Promise<ImportReport> {
  const report: ImportReport = { children: { created: 0, updated: 0, accountsCreated: 0, errors: [] }, attendance: null, credentials: [], problems: [] };

  if (input.children && input.children.length > 0) {
    const parsed = parseChildrenTable(input.children);
    report.problems.push(...parsed.problems);
    if (parsed.rows.length) {
      let s0 = await deps.read();
      // a class name that does not exist yet is created (a typo makes a new class: the report says so)
      const gradeOfClass = new Map<string, string | undefined>();
      for (const r of parsed.rows) if (!gradeOfClass.get(r.classText.trim())) gradeOfClass.set(r.classText.trim(), r.gradeText);
      const unknown = [...new Set(parsed.rows.map((r) => r.classText.trim()).filter((t) => t && !resolveClass(s0, t) && t.length >= 2 && t.length <= 30))];
      if (unknown.length) {
        const made: string[] = [];
        await deps.mutate(actor, (s, ctx) => {
          for (const name of unknown) {
            if (resolveClass(s, name)) continue;
            try {
              addClass(s, ctx, { name, gradeId: resolveGrade(s, gradeOfClass.get(name) ?? "") });
              made.push(name);
            } catch {
              /* too many classes: the rows of that class are reported as errors below */
            }
          }
        });
        for (const name of made) report.problems.push(`اتعمل فصل جديد: ${name}`);
        s0 = await deps.read();
      }
      const plan = planChildrenImport(s0, parsed.rows);
      // a password that is too short is an error to fix, never silently replaced by a random one
      plan.forEach((p, i) => {
        const pw = parsed.rows[i].password;
        if (!p.error && pw && pw.length < 8) p.error = "كلمة السر لازم تكون 8 حروف على الأقل.";
      });
      report.children.errors = plan.filter((p) => p.error).map((p) => ({ row: p.row, message: p.error! }));
      const taken = new Set(s0.accounts.map((a) => a.username));
      const hasAccount = new Set(s0.accounts.filter((a) => a.role === "guardian").flatMap((a) => a.childIds));
      // every kid in the sheet gets a login: new kids, and existing kids that have none yet
      const needs = plan
        .map((p, i) => ({ p, row: parsed.rows[i] }))
        .filter(({ p }) => !p.error && (!p.childId || !hasAccount.has(p.childId)))
        .filter(({ p }) => {
          const ok = !taken.has(usernameForCode(p.code, s0.league.codePrefix));
          if (!ok) report.children.errors.push({ row: p.row, message: `اسم المستخدم ${usernameForCode(p.code, s0.league.codePrefix)} مستخدم قبل كده.` });
          return ok;
        });
      const provisioned = new Map<string, { id: string; passwordHash: string; password: string }>();
      try {
        for (const { p, row } of needs) {
          const password = row.password && row.password.length >= 8 ? row.password : deps.makePassword();
          const a = await deps.provision(usernameForCode(p.code, s0.league.codePrefix), password);
          provisioned.set(p.code, { ...a, password });
        }
        const result = await deps.mutate(actor, (s, ctx) => {
          const { created, updated } = applyChildrenImport(s, ctx, plan);
          const codes = new Map([...created.map((c) => [c.code, c] as const), ...s.children.map((c) => [c.code, c] as const)]);
          for (const [code, cred] of provisioned) {
            const child = codes.get(code);
            if (!child) throw new DomainError("import_conflict", "البيانات اتغيرت وإنت بتستورد. جرّب تاني.");
            s.accounts.push({ id: cred.id, username: usernameForCode(code, s.league.codePrefix), passwordHash: cred.passwordHash, role: "guardian", childIds: [child.id], staffTeamId: null, classIds: [], disabled: false, createdAt: ctx.now.toISOString() });
          }
          audit(s, ctx, "children.import", "league", s.league.id, { created: created.length, updated, accounts: provisioned.size });
          return { created: created.length, updated };
        });
        report.children.created = result.created;
        report.children.updated = result.updated;
        report.children.accountsCreated = provisioned.size;
        const s1 = await deps.read();
        const cls = new Map(s1.classes.map((k) => [k.id, k.name]));
        for (const [code, cred] of provisioned) {
          const c = s1.children.find((x) => x.code === code)!;
          report.credentials.push({ code, name: c.displayName, className: cls.get(c.classId ?? "") ?? "", username: usernameForCode(code, s0.league.codePrefix), password: cred.password });
        }
      } catch (e) {
        for (const c of provisioned.values()) await deps.discard(c.id); // no orphaned logins
        throw e;
      }
    }
  }

  if (input.attendance && input.attendance.length > 0) {
    const s = await deps.read();
    const parsed = parseAttendanceTable(s, input.attendance);
    const summary = await deps.mutate(actor, (st, ctx) => syncAttendance(st, ctx, parsed.marks));
    report.attendance = { ...summary, problems: parsed.problems, ignoredColumns: parsed.ignoredColumns, unknownRows: parsed.unknownRows };
  }
  return report;
}

/** Everything the servants see in the live sheet. `passwords` = passwords currently shown (by child code). */
export function buildSheetTabs(state: State, passwords: Map<string, string> = new Map()): { name: string; rows: Table }[] {
  return [
    { name: TAB.children, rows: buildChildrenTable(state, passwords) },
    { name: TAB.attendance, rows: buildAttendanceTable(state) },
    { name: TAB.standings, rows: buildStandingsTable(state) },
    { name: TAB.activities, rows: buildActivitiesTable(state) },
  ];
}
