import { randomUUID } from "node:crypto";
import { appMode } from "../config";
import { hashPassword } from "./password";
import { sbCreateUser, sbDeleteUser, sbSetPassword } from "./supabase-auth";

// Credential handling shared by invitations, imports and admin management.
// Supabase mode: credentials live in Supabase Auth. Test mode: a scrypt hash is stored in the local state.

const supabase = () => appMode() === "supabase";

export interface Provisioned {
  id: string;
  passwordHash: string;
}

/** Creates the login (Auth user / hash) and returns the id to use for the account row. */
export async function provisionAccount(username: string, password: string): Promise<Provisioned> {
  if (supabase()) return { id: await sbCreateUser(username, password), passwordHash: "" };
  return { id: randomUUID(), passwordHash: hashPassword(password) };
}

/** Undo for a provisioned login when the state change that should have used it failed. */
export async function discardAccount(id: string) {
  if (supabase()) await sbDeleteUser(id);
}

/** Sets a new password; returns the hash to store in test mode ("" in Supabase mode). */
export async function setPassword(id: string, password: string): Promise<string> {
  if (supabase()) {
    await sbSetPassword(id, password);
    return "";
  }
  return hashPassword(password);
}
