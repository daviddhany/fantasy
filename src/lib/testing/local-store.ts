import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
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

async function load(): Promise<State> {
  assertTestMode();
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

async function save(s: State) {
  await mkdir(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(s));
  await rename(tmp, FILE);
}

export async function resetTestData(password?: string) {
  assertTestMode();
  return exclusive(async () => {
    const s = buildDemoState(new Date(), password ?? process.env.TEST_PASSWORD ?? "test-only-1234");
    await save(s);
    return s;
  });
}

/** Read-only snapshot. Rounds whose deadline passed are locked first (lazy scheduler fallback). */
export function readState(now = new Date()): Promise<State> {
  return exclusive(async () => {
    const s = await load();
    if (roundsNeedAdvance(s, now)) {
      advanceRounds(s, { now, actorAccountId: null });
      await save(s);
    }
    return s;
  });
}

/**
 * Transaction: load -> run `fn` on a copy -> persist atomically. If `fn` throws nothing is written.
 */
export function mutate<T>(
  actorAccountId: string | null,
  fn: (state: State, ctx: Ctx) => T,
  now = new Date(),
): Promise<T> {
  return exclusive(async () => {
    const s = await load();
    const ctx: Ctx = { now, actorAccountId };
    advanceRounds(s, ctx);
    const draft = structuredClone(s);
    const result = fn(draft, ctx);
    await save(draft);
    return result;
  });
}
