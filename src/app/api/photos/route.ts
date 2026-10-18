import { applyUploadedPhoto, canManageChildIn, DomainError, removePhoto } from "@/lib/domain";
import { getViewer } from "@/lib/auth/session";
import { json, sameOrigin } from "@/lib/http";
import { PhotoError, processPhoto } from "@/lib/photos/process";
import { deletePhotos, newPhotoPath, putPhoto } from "@/lib/photos/storage";
import { store } from "@/lib/store";
import { getT } from "@/lib/i18n/server";
import type { T } from "@/lib/i18n/core";

export const runtime = "nodejs";

function fail(e: unknown, t: T) {
  if (e instanceof PhotoError) return json({ error: t.msg(e.messageAr), code: e.code }, 422);
  if (e instanceof DomainError) return json({ error: t.msg(e.messageAr), code: e.code }, 400);
  console.error(e);
  return json({ error: t("حصلت مشكلة غير متوقعة"), code: "server" }, 500);
}

export async function POST(req: Request) {
  const t = await getT();
  if (!sameOrigin(req)) return json({ error: t("طلب مرفوض"), code: "csrf" }, 403);
  const v = await getViewer();
  if (!v) return json({ error: t("لازم تسجل دخول"), code: "auth" }, 401);
  const maxBytes = v.state.season.maxUploadMb * 1024 * 1024;
  // Reject oversized bodies before buffering them.
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes + 64 * 1024) return json({ error: t("الصورة كبيرة أوي"), code: "too_large" }, 413);

  let newPath: string | null = null;
  try {
    const form = await req.formData();
    const childId = String(form.get("childId") ?? "");
    const file = form.get("file");
    // Ownership: only a linked manager or an admin may upload for this child profile.
    if (!canManageChildIn(v.state, v.account, childId)) return json({ error: t("مش مسموح"), code: "forbidden" }, 403);
    if (!(file instanceof File)) return json({ error: t("اختار صورة"), code: "no_file" }, 400);
    const cutout = form.get("cutout") === "1";
    const processed = await processPhoto(Buffer.from(await file.arrayBuffer()), { maxBytes, cutout });
    newPath = newPhotoPath(v.state.league.id, childId, cutout);
    await putPhoto(newPath, processed.data);
    const path = newPath;
    const change = await store.mutate(v.account.id, (s, ctx) => applyUploadedPhoto(s, ctx, childId, path, { autoApprove: v.isAdmin }));
    await deletePhotos(change.deletePaths);
    const child = (await store.read()).children.find((c) => c.id === childId)!;
    return json({ ok: true, pending: !!child.photo.pendingPath, rev: child.photo.rev });
  } catch (e) {
    if (newPath) await deletePhotos([newPath]); // never leave orphaned objects behind
    return fail(e, t);
  }
}

export async function DELETE(req: Request) {
  const t = await getT();
  if (!sameOrigin(req)) return json({ error: t("طلب مرفوض"), code: "csrf" }, 403);
  const v = await getViewer();
  if (!v) return json({ error: t("لازم تسجل دخول"), code: "auth" }, 401);
  const childId = new URL(req.url).searchParams.get("childId") ?? "";
  if (!canManageChildIn(v.state, v.account, childId)) return json({ error: t("مش مسموح"), code: "forbidden" }, 403);
  try {
    const change = await store.mutate(v.account.id, (s, ctx) => removePhoto(s, ctx, childId));
    await deletePhotos(change.deletePaths);
    return json({ ok: true });
  } catch (e) {
    return fail(e, t);
  }
}
