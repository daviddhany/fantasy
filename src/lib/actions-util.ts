import { ZodError } from "zod";
import { DomainError } from "./domain/errors";
import { getT } from "./i18n/server";
import { PhotoError } from "./photos/process";

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string };

export const ok = <T>(data: T): ActionResult<T> => ({ ok: true, data });

/** Runs a server action body and converts known errors into child-friendly Arabic messages. */
export async function guard<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    // Next.js control-flow errors (redirect / notFound) must pass through
    if (e && typeof e === "object" && "digest" in e) throw e;
    const t = await getT();
    if (e instanceof DomainError) return { ok: false, error: t.msg(e.messageAr) };
    if (e instanceof PhotoError) return { ok: false, error: t.msg(e.messageAr) };
    if (e instanceof ZodError) return { ok: false, error: t.msg(e.issues[0]?.message ?? "البيانات مش صحيحة.") };
    console.error(e);
    return { ok: false, error: t("حصلت مشكلة غير متوقعة، جرّب تاني.") };
  }
}

// Tiny in-memory throttle for login / invite redemption (per key). Production: Supabase Auth rate limits.
const hits = new Map<string, number[]>();
export function throttled(key: string, max = 6, windowMs = 10 * 60_000, now = Date.now()): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > max;
}

/** Failed-login limiter: only FAILURES count, a successful login clears the counter. */
const failures = new Map<string, number[]>();
export const loginLimiter = {
  blocked(key: string, max = 6, windowMs = 10 * 60_000, now = Date.now()): boolean {
    return (failures.get(key) ?? []).filter((t) => now - t < windowMs).length >= max;
  },
  fail(key: string, now = Date.now()) {
    failures.set(key, [...(failures.get(key) ?? []), now]);
  },
  reset(key: string) {
    failures.delete(key);
  },
};
