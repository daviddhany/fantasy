// One kids' poster (PNG) per round: npm run posters -- --start 2026-12-07 --rounds 10
// A round runs Monday 00:00 → Thursday 23:59 (the weekly pattern of the app); the points list is in poster-template.html.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
}

const start = new Date(`${arg("start", "2026-12-07")}T12:00:00Z`); // the Monday of round 1
const rounds = Number(arg("rounds", "10"));
const day = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

async function main() {
  const template = fs.readFileSync(path.join(__dirname, "poster-template.html"), "utf8");
  const out = path.join("shots", "posters");
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
  for (let n = 1; n <= rounds; n++) {
    const mon = new Date(start.getTime() + (n - 1) * 7 * 86_400_000);
    const thu = new Date(mon.getTime() + 3 * 86_400_000);
    const html = template
      .replaceAll("{{ROUND}}", String(n))
      .replace("{{START}}", day.format(mon))
      .replace("{{END}}", day.format(thu));
    const file = path.resolve(out, `round-${n}.html`);
    fs.writeFileSync(file, html);
    await page.goto(`file:///${file.replace(/\\/g, "/")}`);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, `round-${n}.png`) });
    fs.unlinkSync(file);
    console.log(`round ${n}: ${day.format(mon)} → ${day.format(thu)}`);
  }
  await browser.close();
}

main();
