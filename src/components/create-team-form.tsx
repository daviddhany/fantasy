"use client";


import { useT } from "@/lib/i18n/client";
import * as React from "react";
import { createMyTeamAction } from "@/app/actions/team";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { ErrorLine, useAction } from "@/components/ui/use-action";
import { BADGE_KEYS, TeamBadge, badgeLabel } from "@/components/team-badge";
import { cn } from "@/lib/utils";

export function CreateTeamForm() {
  const t = useT();
  const { run, pending, error } = useAction();
  const [name, setName] = React.useState("");
  const [badge, setBadge] = React.useState<string>(BADGE_KEYS[0]);
  return (
    <form
      className="panel space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => createMyTeamAction({ name, badge: badge as never }));
      }}
    >
      <h2 className="text-2xl font-black text-accent">{t("يلا نعمل فريقك!")}</h2>
      <p className="text-white/70">{t("اختار اسم لفريقك وشعار. بعد كده تختار 8 من أصحابك.")}</p>
      <div>
        <Label htmlFor="team-name">{t("اسم الفريق")}</Label>
        <Input id="team-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} required placeholder={t("مثلاً: نسور الكنيسة")} />
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-bold text-white/80">{t("الشعار")}</legend>
        <div className="grid grid-cols-4 gap-2">
          {BADGE_KEYS.map((b) => (
            <label key={b} className={cn("flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 p-2 text-xs font-bold", badge === b ? "border-gold-400 bg-gold-400/15" : "border-white/10")}>
              <input type="radio" name="badge" value={b} checked={badge === b} onChange={() => setBadge(b)} className="sr-only" />
              <TeamBadge badge={b} />
              {t(badgeLabel(b))}
            </label>
          ))}
        </div>
      </fieldset>
      <ErrorLine error={error} />
      <Button type="submit" size="lg" className="w-full" disabled={pending || name.trim().length < 2}>
        {pending ? "..." : t("اعمل الفريق")}
      </Button>
    </form>
  );
}
