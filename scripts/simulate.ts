import fs from "node:fs";
import { simulate } from "../tests/support/simulate";

// Runs a 10-week season of two separate competitions and writes a readable report:  npx tsx scripts/simulate.ts
simulate().then((r) => {
  const out: string[] = ["# Two competitions, 10 weeks", ""];
  for (const l of r.leagues) {
    out.push(`## ${l.name}`, `card frame: ${l.frame} | children: ${l.children} | servants: ${l.servants} | teams: ${l.teams} | classes: ${l.classes.join(",")}`, `attendance records: ${l.participationRecords} | transfers: ${l.transfers} | chips: ${JSON.stringify(l.chipsUsed)} | highest price: ${l.priceMax} | deductions: ${l.deductions}`, "");
    out.push("| week | round | present | top team | top points | all teams |", "|---|---|---|---|---|---|");
    for (const w of l.weeks) out.push(`| ${w.week} | ${w.round} | ${w.attendance} | ${w.topTeam} | ${w.topPoints} | ${w.totalPoints} |`);
    out.push("", "| rank | team | manager | points |", "|---|---|---|---|");
    for (const s of l.standings) out.push(`| ${s.rank} | ${s.team} | ${s.manager} | ${s.total} |`);
    out.push("");
  }
  out.push("## Accounts (what each login sees)", "", "| competition | username | role | team | rank | season points | last round | screens |", "|---|---|---|---|---|---|---|---|");
  for (const a of r.accounts) out.push(`| ${a.league} | ${a.username} | ${a.role} | ${a.team} | ${a.rank ?? "-"} | ${a.season} | ${a.lastRound} | ${a.screens} |`);
  out.push("");
  out.push("## Checks", ...r.checks.map((c) => `- [${c.ok ? "x" : " "}] ${c.name}`));
  const text = out.join("\n");
  fs.mkdirSync("shots", { recursive: true });
  fs.writeFileSync("shots/simulation-report.md", text);
  for (const w of r.workbooks) fs.writeFileSync(`shots/${w.file}`, w.buffer);
  console.log(text);
  console.log(`\n${r.checks.filter((c) => c.ok).length}/${r.checks.length} checks passed`);
  process.exit(r.checks.every((c) => c.ok) ? 0 : 1);
});
