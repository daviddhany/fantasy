"use client";

import * as React from "react";
import { resetCompetitionAction } from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { ErrorLine, useAction } from "@/components/ui/use-action";
import { useT } from "@/lib/i18n/client";

const WORD = "تصفير";

/** Danger zone: start a new competition (wipes rounds, attendance and points). */
export function ResetPanel() {
  const t = useT();
  const act = useAction();
  const [word, setWord] = React.useState("");
  const [teams, setTeams] = React.useState(false);
  const [done, setDone] = React.useState(false);
  return (
    <form
      className="panel space-y-3 border-danger/50"
      onSubmit={(e) => {
        e.preventDefault();
        act.run(
          () => resetCompetitionAction({ confirm: word, deleteTeams: teams }),
          () => {
            setDone(true);
            setWord("");
          },
        );
      }}
    >
      <h2 className="text-xl font-black text-danger">{t("مسابقة جديدة (تصفير)")}</h2>
      <p className="text-sm text-white/80">
        {t("بيمسح كل الجولات والحضور والنقط والتحويلات والشيبس، والأسعار بترجع للسعر الأساسي. الأولاد والفصول وحسابات الدخول والصور والأنشطة والإعدادات بتفضل زي ما هي. مفيش رجوع.")}
      </p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={teams} onChange={(e) => setTeams(e.target.checked)} />
        {t("امسح الفرق كمان (الأولاد يبنوا فرقهم من الأول). لو ما اخترتش، الفرق بتفضل بأسمائها وتشكيلاتها بتتفضى.")}
      </label>
      <div>
        <Label htmlFor="reset-word">{t("للتأكيد اكتب: {w}", { w: WORD })}</Label>
        <Input id="reset-word" value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" />
      </div>
      <ErrorLine error={act.error} />
      {done && (
        <p role="status" className="text-sm font-bold text-success">
          {t("اتصفّرت المسابقة. اعمل جولات جديدة من صفحة الجولات.")}
        </p>
      )}
      <Button type="submit" variant="danger" disabled={act.pending || word.trim() !== WORD} data-testid="reset-competition">
        {t("صفّر المسابقة")}
      </Button>
    </form>
  );
}
