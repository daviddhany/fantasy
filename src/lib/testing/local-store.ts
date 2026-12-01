import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { advanceRounds, roundsNeedAdvance, type Ctx, type State } from "../domain";
import { buildDemoState } from "./demo-data";

// Local, file-backed persistence for the AUTOMATED TEST SUITES ONLY (APP_MODE=test). Data survives restarts (it is written to
// ./.data/state.json) but this is not a production datastore: production uses Supabase.

function assertTestMode() {
  if (process.env.NODE_ENV === "production" || process.env.APP_MODE !== "test") throw new Error("The local test store is disabled outside APP_MODE=test.");
}

export const DATA_DIR = process.env.TEST_DATA_DIR ?? path.join(process.cwd(), ".data");
const FILE = path.join(DATA_DIR, "state.json");

let chain: Promise<unknown> = Promise.resolve();
/** Serialises all reads/writes so concurrent requests cannot corrupt state. */
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

const leagueFile = (id: string) => path.join(DATA_DIR, `league-${id}.json`);

async function load(leagueId?: string): Promise<State> {
  assertTestMode();
  if (leagueId) {
    try {
      return JSON.parse(await readFile(leagueFile(leagueId), "utf8")) as State;
    } catch {
      /* the default competition (state.json) */
    }
  }
  try {
    const s = JSON.parse(await readFile(FILE, "utf8")) as State;
    // a file written by an older version (before classes / servant groups) is test data only: rebuild it
    if (!Array.isArray(s.grades) || !Array.isArray(s.classes) || !Array.isArray(s.staffTeams) || s.season.captainIsManager === undefined || s.children.some((c) => c.isServant === undefined)) throw Object.assign(new Error("stale test data"), { code: "ENOENT" });
    return s;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    const s = buildDemoState(new Date(), process.env.TEST_PASSWORD ?? "test-only-1234");
    await save(s);
    return s;
  }
}

async function save(s: State, isDefault = true) {
  await mkdir(DATA_DIR, { recursive: true });
  const target = isDefault ? FILE : leagueFile(s.league.id);
  const tmp = `${target}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(s));
  await rename(tmp, target);
}

async function defaultId(): Promise<string> {
  return (await load()).league.id;
}

export async function resetTestData(password?: string) {
  assertTestMode();
  return exclusive(async () => {
    // a fresh start also removes the extra competitions created by earlier runs
    try {
      for (const f of (await readdir(DATA_DIR)).filter((x) => x.startsWith("league-") && x.endsWith(".json"))) await rm(path.join(DATA_DIR, f), { force: true });
    } catch {
      /* nothing to clean */
    }
    const s = buildDemoState(new Date(), password ?? process.env.TEST_PASSWORD ?? "test-only-1234");
    await save(s);
    return s;
  });
}

/** Read-only snapshot. Rounds whose deadline passed are locked first (lazy scheduler fallback). */
export function readState(now = new Date(), leagueId?: string): Promise<State> {
  return exclusive(async () => {
    const s = await load(leagueId);
    if (roundsNeedAdvance(s, now)) {
      advanceRounds(s, { now, actorAccountId: null });
      await save(s, s.league.id === (await defaultId()));
    }
    return s;
  });
}

/** All competitions: the default one first, then the others. */
export function listLeagues(): Promise<{ id: string; name: string }[]> {
  return exclusive(async () => {
    assertTestMode();
    const first = await load();
    const out = [{ id: first.league.id, name: first.league.name }];
    let files: string[] = [];
    try {
      files = (await readdir(DATA_DIR)).filter((f) => f.startsWith("league-") && f.endsWith(".json")).sort();
    } catch {
      /* none yet */
    }
    for (const f of files) {
      const s = JSON.parse(await readFile(path.join(DATA_DIR, f), "utf8")) as State;
      out.push({ id: s.league.id, name: s.league.name });
    }
    return out;
  });
}

export async function leaguesFor(match: { id?: string; username?: string }): Promise<string[]> {
  const ids: string[] = [];
  for (const l of await listLeagues()) {
    const s = await readState(new Date(), l.id);
    if (s.accounts.some((a) => !a.disabled && (match.id ? a.id === match.id : a.username === match.username))) ids.push(l.id);
  }
  return ids;
}

export function createLeague(state: State): Promise<void> {
  return exclusive(async () => {
    assertTestMode();
    await save(state, false);
  });
}

/**
 * Transaction: load -> run `fn` on a copy -> persist atomically. If `fn` throws nothing is written.
 */
export function mutate<T>(
  actorAccountId: string | null,
  fn: (state: State, ctx: Ctx) => T,
  now = new Date(),
  leagueId?: string,
): Promise<T> {
  return exclusive(async () => {
    const s = await load(leagueId);
    const isDefault = s.league.id === (await defaultId());
    const ctx: Ctx = { now, actorAccountId };
    advanceRounds(s, ctx);
    const draft = structuredClone(s);
    const result = fn(draft, ctx);
    await save(draft, isDefault);
    return result;
  });
}
