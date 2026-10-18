export type AppMode = "supabase" | "test";

/**
 * Production data layer is always Supabase. "test" is an in-memory/file backend used ONLY by the automated
 * test suites (APP_MODE=test) and is hard-disabled when NODE_ENV=production.
 */
export function appMode(): AppMode {
  return process.env.APP_MODE === "test" && process.env.NODE_ENV !== "production" ? "test" : "supabase";
}

export const isTestMode = () => appMode() === "test";

/** Missing / invalid environment configuration (shown as a setup notice, never swallowed). */
export class ConfigError extends Error {}
