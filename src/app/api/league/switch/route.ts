import { NextResponse } from "next/server";
import { getSessionAccountId, setLeagueCookie } from "@/lib/auth/session";
import { store } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Points the browser at a competition the signed-in account really belongs to (never trusts the query alone). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const id = await getSessionAccountId();
  const mine = id ? await store.leaguesFor({ id }) : [];
  if (!mine.length) return NextResponse.redirect(new URL("/login", url));
  const to = url.searchParams.get("to") ?? "";
  await setLeagueCookie(mine.includes(to) ? to : mine[0]);
  return NextResponse.redirect(new URL("/", url));
}
