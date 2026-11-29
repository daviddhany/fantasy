import { appMode } from "../config";
import type { Ctx, State } from "../domain";
import { getPgStore } from "./pg-store";

/**
 * Single entry point for data access: Supabase Postgres via DATABASE_URL (one transaction per mutation).
 * APP_MODE=test (never in production) swaps in a local file store used only by the automated tests.
 *
 * Several competitions (leagues) can live side by side, fully separated. Inside a web request the competition is the one
 * chosen in the `cl_league` cookie (validated against the account's memberships by the session layer); everywhere else
 * (cron jobs, scripts) the caller passes it explicitly, and without any choice the oldest competition is used.
 */
const local = () => import("../testing/local-store");

export const LEAGUE_COOKIE = "cl_league";

/** The competition chosen for this request (undefined outside a request or when none was chosen). */
async function requestLeague(): Promise<string | undefined> {
  try {
    const { cookies } = await import("next/headers");
    return (await cookies()).get(LEAGUE_COOKIE)?.value || undefined;
  } catch {
    return undefined;
  }
}

export interface LeagueInfo {
  id: string;
  name: string;
}

export const store = {
  ping: async (): Promise<void> => {
    if (appMode() === "test") await (await local()).readState();
    else await (await getPgStore()).ping();
  },
  read: async (leagueId?: string): Promise<State> => {
    const lid = leagueId ?? (await requestLeague());
    return appMode() === "test" ? (await local()).readState(new Date(), lid) : (await getPgStore()).read(new Date(), lid);
  },
  mutate: async <T>(actor: string | null, fn: (state: State, ctx: Ctx) => T, now?: Date, leagueId?: string): Promise<T> => {
    const lid = leagueId ?? (await requestLeague());
    return appMode() === "test" ? (await local()).mutate(actor, fn, now, lid) : (await getPgStore()).mutate(actor, fn, now, lid);
  },
  /** All competitions, oldest first. */
  listLeagues: async (): Promise<LeagueInfo[]> => (appMode() === "test" ? (await local()).listLeagues() : (await getPgStore()).listLeagues()),
  /** Ids of the competitions an account can enter (oldest first). Test mode may also match by username. */
  leaguesFor: async (match: { id?: string; username?: string }): Promise<string[]> => {
    if (appMode() === "test") return (await local()).leaguesFor(match);
    return match.id ? (await getPgStore()).leaguesFor(match.id) : [];
  },
  createLeague: async (state: State): Promise<void> => (appMode() === "test" ? (await local()).createLeague(state) : (await getPgStore()).createLeague(state)),
};
