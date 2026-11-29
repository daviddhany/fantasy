"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { chooseLeagueAction, createLeagueAction } from "@/app/actions/leagues";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { ErrorLine } from "@/components/ui/use-action";
import { useT } from "@/lib/i18n/client";

const TONES = ["from-candy-pink to-candy-violet", "from-pitch-500 to-candy-cyan", "from-candy-orange to-candy-pink"];

export function ChooseClient({ leagues, canCreate }: { leagues: { id: string; name: string }[]; canCreate: boolean }) {
  const t = useT();
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const [name, setName] = React.useState("");
  const enter = (id: string) =>
    start(async () => {
      const r = await chooseLeagueAction(id);
      if (!r.ok) return setError(r.error);
      router.push("/admin");
      router.refresh();
    });
  return (
    <div className="space-y-4">
      {leagues.map((l, i) => (
        <button
          key={l.id}
          type="button"
          disabled={pending}
          data-testid={`league-${i}`}
          onClick={() => enter(l.id)}
          className={`tile font-display flex min-h-24 w-full items-center justify-center rounded-[28px] border-2 border-white/30 bg-gradient-to-b ${TONES[i % TONES.length]} px-5 text-2xl font-black text-pure`}
        >
          {t.data(l.name)}
        </button>
      ))}
      {canCreate && leagues.length < 2 && (
        <form
          className="panel space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            start(async () => {
              const r = await createLeagueAction({ name });
              if (!r.ok) return setError(r.error);
              router.push("/admin");
              router.refresh();
            });
          }}
        >
          <Label htmlFor="league-name">{t("مسابقة جديدة (مثلاً: مسابقة سنة سادسة)")}</Label>
          <Input id="league-name" value={name} onChange={(e) => setName(e.target.value)} required />
          <Button type="submit" disabled={pending}>
            {t("إنشاء المسابقة")}
          </Button>
        </form>
      )}
      <ErrorLine error={error} />
    </div>
  );
}
