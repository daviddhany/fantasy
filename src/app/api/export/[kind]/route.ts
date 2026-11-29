import { getViewer } from "@/lib/auth/session";
import { isFullAdmin, seasonTotals } from "@/lib/domain";
import { buildSheetTabs } from "@/lib/sheets/pipeline";
import { writeWorkbook } from "@/lib/sheets/xlsx";
import { buildStyledWorkbook } from "@/lib/sheets/styled";
import type { State } from "@/lib/domain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Admin-only CSV exports. Cells starting with = + - @ are neutralised (CSV/Excel formula injection).
function cell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const csv = (rows: unknown[][]) => "﻿" + rows.map((r) => r.map(cell).join(",")).join("\r\n");

function build(kind: string, s: State): unknown[][] | null {
  const kid = (id: string) => s.children.find((c) => c.id === id)?.displayName ?? id;
  const team = (id: string) => s.teams.find((t) => t.id === id)?.name ?? id;
  const round = (id: string) => s.rounds.find((r) => r.id === id)?.name ?? id;
  switch (kind) {
    case "children":
      return [["id", "name", "available", "archived", "has_account"], ...s.children.map((c) => [c.id, c.displayName, c.available, c.archived, s.accounts.some((a) => a.childIds.includes(c.id))])];
    case "standings": {
      const t = seasonTotals(s);
      return [["team", "manager", "season_total", "rounds_scored"], ...s.teams.map((x) => [x.name, kid(x.managerChildId), t.get(x.id)?.total ?? 0, t.get(x.id)?.rounds ?? 0])];
    }
    case "team-results":
      return [["round", "team", "starters", "captain_bonus", "bench", "deduction", "total", "chip", "eligible"], ...s.teamResults.map((r) => [round(r.roundId), team(r.teamId), r.starterPoints, r.captainBonus, r.benchPoints, r.deduction, r.total, r.chip ?? "", r.eligible])];
    case "participation": // PRIVATE attendance data - admin only
      return [["round", "activity", "player", "points", "rule_version", "counts_as_participation", "voided", "void_reason"], ...s.participation.map((p) => {
        const o = s.occurrences.find((x) => x.id === p.occurrenceId)!;
        return [round(o.roundId), s.activities.find((a) => a.id === o.activityId)?.name ?? "", kid(p.playerId), p.points, p.activityVersion, p.countsAsParticipation, !!p.voided, p.voided?.reason ?? ""];
      })];
    case "transfers":
      return [["round", "team", "out", "in", "scope", "status", "at"], ...s.transfers.map((t) => [round(t.roundId), team(t.teamId), kid(t.outId), kid(t.inId), t.scope, t.status, t.at])];
    case "audit":
      return [["at", "actor", "action", "entity", "entity_id", "reason"], ...s.audit.map((a) => [a.at, a.actorAccountId ?? "system", a.action, a.entity, a.entityId ?? "", a.reason ?? ""])];
    default:
      return null;
  }
}

export async function GET(_req: Request, ctx: { params: Promise<{ kind: string }> }) {
  const v = await getViewer();
  if (!v?.isAdmin || !isFullAdmin(v.state, v.account)) return new Response("Forbidden", { status: 403 });
  const { kind } = await ctx.params;
  if (kind === "workbook" || kind === "template") {
    // Excel: everything the servants work with (kids, attendance matrix, standings, activities). Never contains passwords.
    const tabs = buildSheetTabs(v.state);
    const rows = kind === "template" ? [{ name: tabs[0].name, rows: [["الاسم", "الفصل"], ["مينا", "A"], ["مارك", "B"], ["بولا", "C"]] }] : tabs;
    // the workbook is the colourful one (green = done, red = not); the empty template stays plain
    const buf = kind === "template" ? await writeWorkbook(rows) : await buildStyledWorkbook(v.state);
    return new Response(new Uint8Array(buf), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${kind === "template" ? "kids-template" : "league-data"}.xlsx"`, "cache-control": "no-store" } });
  }
  const rows = build(kind, v.state);
  if (!rows) return new Response("Not found", { status: 404 });
  return new Response(csv(rows), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${kind}.csv"`,
      "cache-control": "no-store",
    },
  });
}
