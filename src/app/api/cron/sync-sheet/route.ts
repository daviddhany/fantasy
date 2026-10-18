import { json } from "@/lib/http";
import { pipelineDeps, sheetsFor } from "@/lib/sheets/server";
import { syncWithSheet } from "@/lib/sheets/sync";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Keeps the live Google Sheet and the app in step (see vercel.json). Idempotent; safe to run often.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return json({ error: "unauthorized" }, 401);
  const sheets = sheetsFor(await store.read());
  if (!sheets) return json({ ok: true, skipped: "no sheet connected" });
  try {
    const r = await syncWithSheet(pipelineDeps, sheets, null);
    return json({ ok: true, children: r.import.children, attendance: r.import.attendance });
  } catch (e) {
    console.error("sheet sync failed", e);
    return json({ ok: false, error: e instanceof Error ? e.message : "failed" }, 500);
  }
}
