import { provisionAccount, discardAccount } from "../auth/accounts";
import { generatePassword } from "../auth/password";
import { store } from "../store";
import { googleSheets, type SheetsApi } from "./google";
import type { PipelineDeps } from "./pipeline";
import type { State } from "../domain";

/** The pipeline wired to the real store and the real login provider. */
export const pipelineDeps: PipelineDeps = {
  read: () => store.read(),
  mutate: (actor, fn) => store.mutate(actor, fn),
  provision: provisionAccount,
  discard: discardAccount,
  makePassword: () => generatePassword(),
};

export function sheetsFor(state: State): SheetsApi | null {
  return state.season.sheetId ? googleSheets(state.season.sheetId) : null;
}
