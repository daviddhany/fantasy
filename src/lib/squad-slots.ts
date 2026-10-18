import type { SquadState } from "./domain/types";

// Pure client-side squad editing helpers. Roles (C / VC) always stay on filled starter slots.

export interface Slots {
  starters: (string | null)[];
  subs: (string | null)[];
  captainId: string | null;
  viceId: string | null;
}

export type Zone = "starters" | "subs";
export interface Pos {
  zone: Zone;
  index: number;
}

const pad = (a: string[], n: number): (string | null)[] => Array.from({ length: n }, (_, i) => a[i] ?? null);

export function fromSquad(sq: SquadState | null, starters: number, subs: number): Slots {
  return normalize({
    starters: pad(sq?.starters ?? [], starters),
    subs: pad(sq?.subs ?? [], subs),
    captainId: sq?.captainId ?? null,
    viceId: sq?.viceId ?? null,
  });
}

/** Compacts empty slots away. Used for drafts; a confirmed squad must be complete. */
export function toSquad(s: Slots): SquadState {
  return {
    starters: s.starters.filter((x): x is string => !!x),
    subs: s.subs.filter((x): x is string => !!x),
    captainId: s.captainId,
    viceId: s.viceId,
  };
}

export const filledIds = (s: Slots): string[] => [...s.starters, ...s.subs].filter((x): x is string => !!x);
export const isComplete = (s: Slots): boolean => s.starters.every(Boolean) && s.subs.every(Boolean) && !!s.captainId && !!s.viceId && s.captainId !== s.viceId;

function normalize(s: Slots): Slots {
  const starters = new Set(s.starters.filter(Boolean));
  let captainId = s.captainId && starters.has(s.captainId) ? s.captainId : null;
  let viceId = s.viceId && starters.has(s.viceId) && s.viceId !== captainId ? s.viceId : null;
  // sensible defaults so a fresh squad is valid as soon as the starters are filled
  const first = s.starters.filter((x): x is string => !!x);
  if (!captainId) captainId = first.find((id) => id !== viceId) ?? null;
  if (!viceId) viceId = first.find((id) => id !== captainId) ?? null;
  return { ...s, captainId, viceId };
}

export function roleOf(s: Slots, id: string | null): "C" | "VC" | null {
  if (!id) return null;
  return id === s.captainId ? "C" : id === s.viceId ? "VC" : null;
}

const get = (s: Slots, p: Pos) => s[p.zone][p.index] ?? null;

/** Swap two slots. A starter leaving the pitch hands its C/VC role to the player coming in. */
export function swap(s: Slots, a: Pos, b: Pos): Slots {
  if (a.zone === b.zone && a.index === b.index) return s;
  const A = get(s, a);
  const B = get(s, b);
  const next: Slots = { ...s, starters: [...s.starters], subs: [...s.subs] };
  next[a.zone][a.index] = B;
  next[b.zone][b.index] = A;
  if (a.zone !== b.zone) {
    const [starterId, benchId] = a.zone === "starters" ? [A, B] : [B, A];
    if (benchId && starterId) {
      if (next.captainId === starterId) next.captainId = benchId;
      else if (next.viceId === starterId) next.viceId = benchId;
    }
  }
  return normalize(next);
}

export function place(s: Slots, p: Pos, id: string | null): Slots {
  const old = get(s, p);
  const next: Slots = { ...s, starters: [...s.starters], subs: [...s.subs] };
  next[p.zone][p.index] = id;
  // the newcomer inherits the role of the player he replaces
  if (old && id) {
    if (next.captainId === old) next.captainId = id;
    if (next.viceId === old) next.viceId = id;
  }
  return normalize(next);
}

export const remove = (s: Slots, p: Pos): Slots => place(s, p, null);

export function setCaptain(s: Slots, id: string): Slots {
  if (!s.starters.includes(id)) return s;
  return normalize({ ...s, captainId: id, viceId: s.viceId === id ? s.captainId : s.viceId });
}

/** With "the owner is the captain": whenever the owner is in the starting five he is the captain. */
export function withManagerCaptain(s: Slots, managerId: string): Slots {
  return s.starters.includes(managerId) && s.captainId !== managerId ? setCaptain(s, managerId) : s;
}

/** A fresh squad starts with its owner as the first starter and captain. */
export function seedManager(s: Slots, managerId: string): Slots {
  if (filledIds(s).includes(managerId)) return withManagerCaptain(s, managerId);
  const i = s.starters.findIndex((x) => !x);
  return i < 0 ? s : withManagerCaptain(place(s, { zone: "starters", index: i }, managerId), managerId);
}

export function setVice(s: Slots, id: string): Slots {
  if (!s.starters.includes(id)) return s;
  return normalize({ ...s, viceId: id, captainId: s.captainId === id ? s.viceId : s.captainId });
}

/** Where a newly bought player goes: first empty starter slot, otherwise first empty bench slot. */
export function firstEmpty(s: Slots): Pos | null {
  const i = s.starters.indexOf(null);
  if (i >= 0) return { zone: "starters", index: i };
  const j = s.subs.indexOf(null);
  return j >= 0 ? { zone: "subs", index: j } : null;
}

export function locate(s: Slots, id: string): Pos | null {
  const i = s.starters.indexOf(id);
  if (i >= 0) return { zone: "starters", index: i };
  const j = s.subs.indexOf(id);
  return j >= 0 ? { zone: "subs", index: j } : null;
}

/** True when the lineup differs from the saved squad. */
export function differs(s: Slots, saved: SquadState | null): boolean {
  const a = toSquad(s);
  const b = saved ?? { starters: [], subs: [], captainId: null, viceId: null };
  return JSON.stringify(a) !== JSON.stringify(b);
}
