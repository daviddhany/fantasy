import { getT } from "@/lib/i18n/server";
import { ProfileEditor } from "@/components/profile-editor";
import { PhotoUploader } from "@/components/photo-uploader";
import { PlayerCard } from "@/components/player-card";
import { requireManager } from "@/lib/auth/session";
import { cardVM, sharedCard, type Viewer } from "@/lib/views";

export const dynamic = "force-dynamic";

export default async function Profile() {
  const t = await getT();
  const v = await requireManager();
  const viewer: Viewer = { accountId: v.account.id, isAdmin: v.isAdmin, childIds: v.account.childIds, activeChildId: v.activeChildId };
  const child = v.state.children.find((c) => c.id === v.activeChildId)!;
  const vm = cardVM(v.state, viewer, child);
  const shared = sharedCard(v.state);
  const status = child.photo.pendingPath ? t("بانتظار موافقة الخادم") : child.photo.approvedPath ? t("معتمدة") : t("من غير صورة (أفاتار)");
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-black text-accent">{t("كارتي")}</h1>
      <div className="mx-auto w-64 animate-floaty motion-reduce:animate-none" data-testid="my-card" data-child-id={child.id}>
        <PlayerCard player={vm} shared={shared} points={vm.seasonPoints} pointsLabel={t("نقاط الموسم")} />
      </div>
      <section className="panel space-y-2 text-sm">
        <h2 className="text-lg font-black">{t("إيه اللي على الكارت؟")}</h2>
        <p>{t("التقييم {n} والإحصائيات (PAC, SHO, PAS…) زي بعض عند كل الأولاد، وشكل بس. مش تقييم ليك أو لأخلاقك أو لحضورك.", { n: shared.overall })}</p>
        <p>{t("نقاط الفانتازي (الدايرة الخضرا) هي اللي بتتغير حسب مشاركتك في الأنشطة، وهي اللي بتتحسب للفرق.")}</p>
        <p>{t("حالة الصورة:")} <b data-testid="photo-status">{status}</b></p>
      </section>
      <ProfileEditor canRename={v.isAdmin} key={child.displayName + (v.team?.name ?? "")} childId={child.id} name={child.displayName} team={v.team ? { id: v.team.id, name: v.team.name, badge: v.team.badge } : null} />
      <PhotoUploader childId={child.id} player={vm} shared={shared} maxMb={v.state.season.maxUploadMb} photoApproval={v.state.season.photoApproval} hasPhoto={!!(child.photo.approvedPath || child.photo.pendingPath)} />
    </div>
  );
}
