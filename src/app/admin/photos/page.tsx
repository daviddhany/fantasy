import { getT } from "@/lib/i18n/server";
import { ModerateButtons, RemovePhotoButton } from "@/components/admin/small-actions";
import { PlayerCard } from "@/components/player-card";
import { requireAdmin } from "@/lib/auth/session";
import { adminScope } from "@/lib/domain";
import { cardVM, sharedCard, type Viewer } from "@/lib/views";

export const dynamic = "force-dynamic";

export default async function PhotosPage() {
  const t = await getT();
  const v = await requireAdmin();
  const s = v.state;
  const viewer: Viewer = { accountId: v.account.id, isAdmin: true, childIds: [], activeChildId: null };
  const shared = sharedCard(s);
  const scope = adminScope(s, v.account);
  const mine = (c: { classId: string | null }) => scope === null || (!!c.classId && scope.has(c.classId));
  const pending = s.children.filter((c) => mine(c) && c.photo.pendingPath);
  const approved = s.children.filter((c) => mine(c) && c.photo.approvedPath && !c.photo.pendingPath);
  const Card = ({ id }: { id: string }) => <div className="w-32"><PlayerCard player={cardVM(s, viewer, s.children.find((c) => c.id === id)!)} shared={shared} variant="compact" /></div>;
  return (
    <>
      <p className="text-sm text-white/70">{t("مراجعة الصور")} {s.season.photoApproval ? t("شغالة: الصورة الجديدة بتظهر لصاحبها فوراً، وللباقي بعد موافقتك.") : t("مقفولة: الصور بتظهر للكل علطول (فعّلها من إعدادات الموسم).")}</p>
      <section className="panel space-y-3" data-testid="pending-photos">
        <h2 className="text-xl font-black text-accent">{t("منتظرة موافقة (")}{pending.length})</h2>
        {pending.length === 0 && <p className="text-white/60">{t("مفيش صور منتظرة.")}</p>}
        {pending.map((c) => (
          <div key={c.id} className="flex flex-wrap items-center gap-4 rounded-2xl bg-navy-900/60 p-3">
            <Card id={c.id} />
            <div className="flex-1">
              <p className="font-extrabold">{c.displayName}</p>
              <div className="mt-2 flex gap-2">
                <ModerateButtons childId={c.id} />
              </div>
            </div>
          </div>
        ))}
      </section>
      <section className="panel space-y-3">
        <h2 className="text-xl font-black text-accent">{t("صور معتمدة (")}{approved.length})</h2>
        <div className="flex flex-wrap gap-4">
          {approved.map((c) => (
            <div key={c.id} className="space-y-2 text-center">
              <Card id={c.id} />
              <RemovePhotoButton childId={c.id} name={c.displayName} />
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
