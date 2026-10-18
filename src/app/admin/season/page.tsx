import { ResetPanel } from "@/components/admin/reset-panel";
import { SeasonForm, TemplateForm } from "@/components/admin/season-forms";
import { requireFullAdmin } from "@/lib/auth/session";
import { currentTemplate, seasonStarted } from "@/lib/domain";

export const dynamic = "force-dynamic";

export default async function SeasonPage() {
  const { state } = await requireFullAdmin();
  const t = currentTemplate(state);
  return (
    <>
      <TemplateForm tpl={{ overall: t.overall, stats: { ...t.stats }, frame: t.frame, version: t.version }} price={state.season.playerPrice} />
      <SeasonForm season={state.season} frozen={seasonStarted(state)} />
      <ResetPanel />
    </>
  );
}
