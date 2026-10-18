import { getT } from "@/lib/i18n/server";
import { CreateTeamForm } from "@/components/create-team-form";
import { MarketClient } from "@/components/market-client";
import { requireManager } from "@/lib/auth/session";
import { teamVM, type Viewer } from "@/lib/views";

export const dynamic = "force-dynamic";

export default async function MarketPage() {
  const t = await getT();
  const v = await requireManager();
  if (!v.team) return <CreateTeamForm />;
  const viewer: Viewer = { accountId: v.account.id, isAdmin: v.isAdmin, childIds: v.account.childIds, activeChildId: v.activeChildId };
  const tv = teamVM(v.state, viewer, v.team.id, new Date())!;
  return (
    <div className="space-y-3">
      <h1 className="text-2xl font-black text-accent">{t("سوق اللاعبين")}</h1>
      <MarketClient
        key={tv.chip ?? "none"}
        initial={tv.draft ?? tv.squad}
        saved={tv.squad}
        players={tv.players}
        shared={tv.card}
        settings={tv.settings}
        managerChildId={tv.team.managerChildId}
        managerClassId={tv.classId}
        bank={tv.bank}
        canEdit={tv.editable || tv.lateRegistration}
      />
    </div>
  );
}
