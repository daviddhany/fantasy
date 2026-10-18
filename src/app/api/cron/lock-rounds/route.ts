import { advanceRounds } from "@/lib/domain";
import { json } from "@/lib/http";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Scheduled job (Vercel Cron, see vercel.json). Idempotent: safe to run every minute or repeatedly.
// Even if this job is late, every mutation re-checks the deadline itself, so nothing slips through.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return json({ error: "unauthorized" }, 401);
  const r = await store.mutate(null, (s, ctx) => advanceRounds(s, ctx));
  return json({ ok: true, locked: r.locked.filter((l) => !l.alreadyLocked).map((l) => l.roundId), opened: r.opened, finalized: r.finalized });
}
