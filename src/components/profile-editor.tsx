"use client";

import * as React from "react";
import { renameChildAction, updateTeamIdentityAction } from "@/app/actions/profile";
import { BADGE_KEYS, TeamBadge, badgeLabel } from "@/components/team-badge";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { ErrorLine, useAction } from "@/components/ui/use-action";
import { useT } from "@/lib/i18n/client";
import { cn } from "@/lib/utils";

/** Edits a child's team identity, and (servants only, canRename) the display name. */
export function ProfileEditor({ childId, name, team, canRename = false }: { canRename?: boolean; childId: string; name: string; team: { id: string; name: string; badge: string } | null }) {
  const t = useT();
  const rename = useAction();
  const teamAct = useAction();
  const [n, setN] = React.useState(name);
  const [tn, setTn] = React.useState(team?.name ?? "");
  const [badge, setBadge] = React.useState(team?.badge ?? BADGE_KEYS[0]);
  const [saved, setSaved] = React.useState<string | null>(null);
  return (
    <div className="space-y-4">
      {canRename && (
      <form
        className="panel space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          setSaved(null);
          rename.run(() => renameChildAction(childId, n), () => setSaved(t("اتحفظ الاسم ✔")));
        }}
      >
        <h2 className="text-lg font-black">{t("الاسم على الكارت")}</h2>
        <div>
          <Label htmlFor="child-name">{t("اسم العرض")}</Label>
          <Input id="child-name" value={n} onChange={(e) => setN(e.target.value)} maxLength={24} required />
        </div>
        <ErrorLine error={rename.error} />
        {saved && <p role="status" className="font-bold text-success">{saved}</p>}
        <Button type="submit" disabled={rename.pending || n.trim() === name}>
          {t("حفظ")}
        </Button>
      </form>
      )}
      {!canRename && saved && <p role="status" className="font-bold text-success">{saved}</p>}

      {team && (
        <form
          className="panel space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setSaved(null);
            teamAct.run(() => updateTeamIdentityAction(team.id, { name: tn, badge: badge as never }), () => setSaved(t("اتحفظ الفريق ✔")));
          }}
        >
          <h2 className="text-lg font-black">{t("هوية الفريق")}</h2>
          <div>
            <Label htmlFor="team-name-edit">{t("اسم الفريق")}</Label>
            <Input id="team-name-edit" value={tn} onChange={(e) => setTn(e.target.value)} maxLength={24} required />
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-bold text-white/80">{t("الشعار")}</legend>
            <div className="grid grid-cols-4 gap-2">
              {BADGE_KEYS.map((b) => (
                <label key={b} className={cn("flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 p-2 text-xs font-bold", badge === b ? "border-gold-400 bg-gold-400/15" : "border-white/10")}>
                  <input type="radio" name="badge-edit" value={b} checked={badge === b} onChange={() => setBadge(b)} className="sr-only" />
                  <TeamBadge badge={b} />
                  {t(badgeLabel(b))}
                </label>
              ))}
            </div>
          </fieldset>
          <ErrorLine error={teamAct.error} />
          <Button type="submit" disabled={teamAct.pending || (tn.trim() === team.name && badge === team.badge)}>
            {t("حفظ")}
          </Button>
        </form>
      )}
    </div>
  );
}
