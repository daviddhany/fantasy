import { json } from "@/lib/http";
import { pipelineDepsFor, sheetsFor } from "@/lib/sheets/server";
import { syncWithSheet } from "@/lib/sheets/sync";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Keeps the live Google Sheet and the app in step (see vercel.json). Idempotent; safe to run often.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return json({ error: "unauthorized" }, 401);
  const out = [];
  for (const l of await store.listLeagues()) {
    const sheets = sheetsFor(await store.read(l.id));
    if (!sheets) continue;
    try {
      const r = await syncWithSheet(pipelineDepsFor(l.id), sheets, null);
      out.push({ league: l.name, children: r.import.children, attendance: r.import.attendance });
    } catch (e) {
      console.error("sheet sync failed", l.name, e);
      return json({ ok: false, error: e instanceof Error ? e.message : "failed" }, 500);
    }
  }
  return json(out.length ? { ok: true, leagues: out } : { ok: true, skipped: "no sheet connected" });
}
