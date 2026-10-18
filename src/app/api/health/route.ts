import { appMode } from "@/lib/config";
import { json } from "@/lib/http";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";

// Liveness + database check for the hosting platform / uptime monitor. Reveals nothing sensitive.
export async function GET() {
  try {
    await store.ping();
    return json({ ok: true, db: "ok" });
  } catch {
    return json({ ok: false, db: "error", mode: appMode() }, 503);
  }
}
