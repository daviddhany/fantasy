import { appMode } from "../config";
import type { Ctx, State } from "../domain";
import { getPgStore } from "./pg-store";

/**
 * Single entry point for data access: Supabase Postgres via DATABASE_URL (one transaction per mutation).
 * APP_MODE=test (never in production) swaps in a local file store used only by the automated tests.
 */
const local = () => import("../testing/local-store");

export const store = {
  ping: async (): Promise<void> => {
    if (appMode() === "test") await (await local()).readState();
    else await (await getPgStore()).ping();
  },
  read: async (): Promise<State> => (appMode() === "test" ? (await local()).readState() : (await getPgStore()).read()),
  mutate: async <T>(actor: string | null, fn: (state: State, ctx: Ctx) => T, now?: Date): Promise<T> =>
    appMode() === "test" ? (await local()).mutate(actor, fn, now) : (await getPgStore()).mutate(actor, fn, now),
};
