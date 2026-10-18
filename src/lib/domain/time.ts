export const TZ = "Africa/Cairo";

/** Calendar date (YYYY-MM-DD) of an instant in Cairo. */
export function cairoDate(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

export function cairoMonth(iso: string | Date): string {
  return cairoDate(iso).slice(0, 7);
}

export function formatCairo(iso: string | Date, opts: Intl.DateTimeFormatOptions = {}, locale: "ar" | "en" = "ar"): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "ar-EG", {
    timeZone: TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
    ...opts,
  }).format(d);
}

export function formatCairoDate(iso: string | Date): string {
  return formatCairo(iso, { weekday: undefined, hour: undefined, minute: undefined, year: "numeric" });
}

function tzOffsetMs(d: Date): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(d.getTime() / 1000) * 1000;
}

/** "2026-10-20T20:00" typed in Cairo local time -> UTC ISO string (handles DST). */
export function cairoLocalToIso(local: string): string {
  const [d, t = "00:00"] = local.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const [hh, mm] = t.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, day, hh, mm);
  let guess = wall - tzOffsetMs(new Date(wall));
  guess = wall - tzOffsetMs(new Date(guess));
  return new Date(guess).toISOString();
}

/** UTC ISO -> "YYYY-MM-DDTHH:mm" in Cairo, for <input type="datetime-local">. */
export function isoToCairoLocal(iso: string): string {
  const d = new Date(iso);
  return new Date(d.getTime() + tzOffsetMs(d)).toISOString().slice(0, 16);
}

/** Adds whole days to a Cairo wall-clock string ("2026-10-20T20:00"), keeping the clock time across DST changes. */
export function addDaysLocal(local: string, days: number): string {
  const [d, t = "00:00"] = local.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, day + days));
  return `${dt.toISOString().slice(0, 10)}T${t}`;
}
