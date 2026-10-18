import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { appMode } from "../config";
const DATA_DIR = process.env.TEST_DATA_DIR ?? path.join(process.cwd(), ".data"); // local files: automated tests only

// Processed photos only. Private by construction:
//  - test mode: files under ./.data/photos, never under /public, served only by the authorised route
//  - supabase: private bucket "player-photos", written with the service role from the server
const ID = /^[A-Za-z0-9_-]{3,64}$/;

/** Cut-outs (background removed) get a ".cutout.webp" name so every viewer knows how to draw them. */
export function newPhotoPath(leagueId: string, childId: string, cutout = false): string {
  if (!ID.test(leagueId) || !ID.test(childId)) throw new Error("bad id");
  return `${leagueId}/${childId}/${randomUUID()}${cutout ? ".cutout" : ""}.webp`;
}

function localPath(p: string): string {
  const parts = p.split("/");
  if (parts.length !== 3 || !parts.slice(0, 2).every((x) => ID.test(x)) || !/^[0-9a-f-]{36}(\.cutout)?\.webp$/.test(parts[2]))
    throw new Error("bad storage path");
  return path.join(DATA_DIR, "photos", ...parts);
}

async function supabaseAdmin() {
  const { createClient } = await import("@supabase/supabase-js");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY; // server-only, never sent to the browser
  if (!url || !key) throw new Error("Supabase env vars missing");
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function putPhoto(p: string, data: Buffer): Promise<void> {
  if (appMode() !== "test") {
    const { error } = await (await supabaseAdmin()).storage.from("player-photos").upload(p, data, { contentType: "image/webp", upsert: false });
    if (error) throw error;
    return;
  }
  const f = localPath(p);
  await mkdir(path.dirname(f), { recursive: true });
  await writeFile(f, data);
}

export async function getPhoto(p: string): Promise<Buffer | null> {
  try {
    if (appMode() === "supabase") {
      const { data, error } = await (await supabaseAdmin()).storage.from("player-photos").download(p);
      if (error || !data) return null;
      return Buffer.from(await data.arrayBuffer());
    }
    return await readFile(localPath(p));
  } catch {
    return null;
  }
}

/** Best-effort, idempotent deletion of replaced / removed objects (called after the new state is committed). */
export async function deletePhotos(paths: string[]): Promise<void> {
  for (const p of paths) {
    try {
      if (appMode() === "supabase") await (await supabaseAdmin()).storage.from("player-photos").remove([p]);
      else await unlink(localPath(p));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("photo delete failed", p);
    }
  }
}
