import { canViewChild, visiblePhotoPath } from "@/lib/domain";
import { getViewer } from "@/lib/auth/session";
import { getPhoto } from "@/lib/photos/storage";

export const runtime = "nodejs";

// Authorised image delivery. Only signed-in league members get bytes; pending photos only reach
// the child's own manager and admins - everyone else gets the previously approved photo (or 404 => avatar).
export async function GET(_req: Request, ctx: { params: Promise<{ childId: string }> }) {
  const { childId } = await ctx.params;
  const v = await getViewer();
  if (!v) return new Response("Unauthorized", { status: 401 });
  const child = v.state.children.find((c) => c.id === childId && !c.archived);
  if (!child || !canViewChild(v.state, v, child.id)) return new Response("Not found", { status: 404 }); // another grade's kids do not exist for you
  const path = visiblePhotoPath(child, { isAdmin: v.isAdmin, ownsChild: v.account.childIds.includes(child.id) });
  if (!path) return new Response("Not found", { status: 404 });
  const bytes = await getPhoto(path);
  if (!bytes) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(bytes), {
    headers: { "content-type": "image/webp", "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" },
  });
}
