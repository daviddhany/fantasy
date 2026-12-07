import Link from "next/link";
import { notFound } from "next/navigation";
import { PhotoUploader } from "@/components/photo-uploader";
import { PlayerCard } from "@/components/player-card";
import { ProfileEditor } from "@/components/profile-editor";
import { requireAdmin } from "@/lib/auth/session";
import { canAdminChild } from "@/lib/domain";
import { getT } from "@/lib/i18n/server";
import { cardVM, sharedCard, type Viewer } from "@/lib/views";

export const dynamic = "force-dynamic";

/** Servant view of one child: name, avatar, photo and team identity can all be set here. */
export default async function ChildAdminPage({ params }: { params: Promise<{ id: string }> }) {
  const t = await getT();
  const v = await requireAdmin();
  const { id } = await params;
  const child = v.state.children.find((c) => c.id === id);
  if (!child || !canAdminChild(v.state, v.account, child.id)) notFound();
  const viewer: Viewer = { accountId: v.account.id, isAdmin: true, childIds: [], activeChildId: null };
  const vm = cardVM(v.state, viewer, child);
  const shared = sharedCard(v.state);
  const team = v.state.teams.find((x) => x.managerChildId === child.id && !x.archived);
  return (
    <div className="space-y-4">
      <Link href="/admin/children" className="text-sm font-bold text-accent underline">
        {t("رجوع للأولاد")}
      </Link>
      <h2 className="text-2xl font-black">{child.displayName}</h2>
      <div className="grid gap-5 md:grid-cols-[14rem_1fr]">
        <div className="mx-auto w-56 self-start">
          <PlayerCard player={vm} shared={shared} points={vm.seasonPoints} />
        </div>
        <div className="space-y-4">
          <ProfileEditor canRename key={child.id + child.displayName + (team?.name ?? "")} childId={child.id} name={child.displayName} team={team ? { id: team.id, name: team.name, badge: team.badge } : null} />
          <PhotoUploader childId={child.id} player={vm} shared={shared} maxMb={v.state.season.maxUploadMb} photoApproval={false} hasPhoto={!!(child.photo.approvedPath || child.photo.pendingPath)} />
        </div>
      </div>
    </div>
  );
}
