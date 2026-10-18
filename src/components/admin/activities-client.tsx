"use client";


import { useT } from "@/lib/i18n/client";
import * as React from "react";
import { addActivityAction, addOccurrenceAction, editActivityAction, generateOccurrencesAction, removeActivityAction } from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import { Check, Input, Label, Select } from "@/components/ui/input";
import { ActionButton, ErrorLine, useAction } from "@/components/ui/use-action";

export interface ActivityRow {
  id: string;
  name: string;
  points: number;
  recurrence: "weekly" | "fortnightly" | "monthly" | "custom";
  countsAsParticipation: boolean;
  childVisible: boolean;
  status: "active" | "disabled" | "archived";
  version: number;
  occurrences: { id: string; roundName: string; date: string; title: string }[];
}
export interface RoundOpt {
  id: string;
  name: string;
}

const REC: Record<string, string> = { weekly: "أسبوعي", fortnightly: "كل أسبوعين", monthly: "شهري", custom: "مخصص" };
const ST: Record<string, string> = { active: "شغال", disabled: "موقوف", archived: "مؤرشف" };

function ActivityEditor({ a, rounds }: { a: ActivityRow; rounds: RoundOpt[] }) {
  const t = useT();
  const save = useAction();
  const occ = useAction();
  const base = { name: a.name, points: a.points, recurrence: a.recurrence, countsAsParticipation: a.countsAsParticipation, childVisible: a.childVisible };
  const [f, setF] = React.useState(base);
  const [round, setRound] = React.useState(rounds[0]?.id ?? "");
  const dirty = JSON.stringify(f) !== JSON.stringify(base);
  return (
    <article className="panel space-y-3" data-testid={`activity-${a.name}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-black">
          {t.data(a.name)} <span className="text-xs font-semibold text-white/50">{t("نسخة القاعدة")} {a.version}</span>
        </h3>
        <span className="pill bg-white/10">{t(ST[a.status])}</span>
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        <div className="md:col-span-2">
          <Label htmlFor={`n-${a.id}`}>{t("الاسم")}</Label>
          <Input id={`n-${a.id}`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </div>
        <div>
          <Label htmlFor={`p-${a.id}`}>{t("النقاط")}</Label>
          <Input id={`p-${a.id}`} type="number" min={0} max={100} value={f.points} onChange={(e) => setF({ ...f, points: Number(e.target.value) })} />
        </div>
        <div>
          <Label htmlFor={`r-${a.id}`}>{t("التكرار")}</Label>
          <Select id={`r-${a.id}`} value={f.recurrence} onChange={(e) => setF({ ...f, recurrence: e.target.value as ActivityRow["recurrence"] })}>
            {Object.entries(REC).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </Select>
        </div>
        <Check label={t("يُحسب كمشاركة لأهلية القائد")} checked={f.countsAsParticipation} onChange={(e) => setF({ ...f, countsAsParticipation: e.target.checked })} />
        <Check label={t("ظاهر للأولاد (تحدي منشور)")} checked={f.childVisible} onChange={(e) => setF({ ...f, childVisible: e.target.checked })} />
      </div>
      {dirty && <p className="text-sm text-warn">{t("تعديل النقاط أو الاسم بيعمل نسخة قاعدة جديدة. السجلات القديمة بتفضل بنقاطها.")}</p>}
      <ErrorLine error={save.error} />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!dirty || save.pending} onClick={() => save.run(() => editActivityAction({ activityId: a.id, ...f }))}>
          {t("حفظ")}
        </Button>
        {a.status === "active" ? (
          <ActionButton size="sm" variant="secondary" action={() => editActivityAction({ activityId: a.id, status: "disabled" })}>
            {t("إيقاف")}
          </ActionButton>
        ) : (
          <ActionButton size="sm" variant="green" action={() => editActivityAction({ activityId: a.id, status: "active" })}>
            {t("تشغيل")}
          </ActionButton>
        )}
        <ActionButton size="sm" variant="ghost" confirmText={t("لو النشاط عليه سجلات هيتأرشف مش هيتمسح. متأكد؟")} action={() => removeActivityAction(a.id)}>
          {t("حذف / أرشفة")}
        </ActionButton>
      </div>
      <div className="border-t border-white/10 pt-3">
        <h4 className="mb-2 font-extrabold">{t("المواعيد المجدولة (")}{a.occurrences.length})</h4>
        <p className="mb-2 text-xs text-white/60">{t("التكرار بيعمل مواعيد فقط، مفيش حضور ولا نقاط بتتسجل أوتوماتيك.")}</p>
        <ul className="mb-3 flex flex-wrap gap-2 text-xs">
          {a.occurrences.map((o) => (
            <li key={o.id} className="pill bg-white/10">
              {t.data(o.roundName)} · {o.date}
            </li>
          ))}
        </ul>
        <ErrorLine error={occ.error} />
        <div className="flex flex-wrap items-end gap-2">
          <ActionButton size="sm" variant="secondary" action={() => generateOccurrencesAction(a.id)} disabled={a.status !== "active"}>
            {t("اعمل مواعيد حسب التكرار")}
          </ActionButton>
          <div className="w-44">
            <Label htmlFor={`o-${a.id}`}>{t("موعد في جولة")}</Label>
            <Select id={`o-${a.id}`} value={round} onChange={(e) => setRound(e.target.value)}>
              {rounds.map((r) => (
                <option key={r.id} value={r.id}>
                  {t.data(r.name)}
                </option>
              ))}
            </Select>
          </div>
          <Button size="sm" variant="secondary" disabled={occ.pending || a.status !== "active"} onClick={() => occ.run(() => addOccurrenceAction({ activityId: a.id, roundId: round }))}>
            {t("أضف موعد")}
          </Button>
        </div>
      </div>
    </article>
  );
}

export function ActivitiesClient({ activities, rounds }: { activities: ActivityRow[]; rounds: RoundOpt[] }) {
  const t = useT();
  const add = useAction();
  const [f, setF] = React.useState({ name: "", points: 3, recurrence: "weekly" as ActivityRow["recurrence"], countsAsParticipation: true, childVisible: false });
  return (
    <div className="space-y-4">
      <form
        className="panel grid gap-3 md:grid-cols-6"
        onSubmit={(e) => {
          e.preventDefault();
          add.run(
            () => addActivityAction(f),
            () => setF({ ...f, name: "" }),
          );
        }}
      >
        <h2 className="text-lg font-black md:col-span-6">{t("نشاط جديد")}</h2>
        <div className="md:col-span-2">
          <Label htmlFor="na-name">{t("الاسم")}</Label>
          <Input id="na-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
        </div>
        <div>
          <Label htmlFor="na-pts">{t("النقاط")}</Label>
          <Input id="na-pts" type="number" min={0} max={100} value={f.points} onChange={(e) => setF({ ...f, points: Number(e.target.value) })} />
        </div>
        <div>
          <Label htmlFor="na-rec">{t("التكرار")}</Label>
          <Select id="na-rec" value={f.recurrence} onChange={(e) => setF({ ...f, recurrence: e.target.value as ActivityRow["recurrence"] })}>
            {Object.entries(REC).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </Select>
        </div>
        <Check label={t("يُحسب كمشاركة")} checked={f.countsAsParticipation} onChange={(e) => setF({ ...f, countsAsParticipation: e.target.checked })} />
        <Check label={t("ظاهر للأولاد")} checked={f.childVisible} onChange={(e) => setF({ ...f, childVisible: e.target.checked })} />
        <div className="md:col-span-6">
          <ErrorLine error={add.error} />
          <Button type="submit" disabled={add.pending}>
            {t("أضف النشاط")}
          </Button>
        </div>
      </form>
      {activities.map((a) => (
        <ActivityEditor key={a.id} a={a} rounds={rounds} />
      ))}
    </div>
  );
}
