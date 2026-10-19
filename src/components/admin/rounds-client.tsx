"use client";


import { useT } from "@/lib/i18n/client";
import * as React from "react";
import { addRoundAction, generateRoundsAction, editRoundAction, finalizeRoundAction, lockRoundAction, openRoundAction, recalcRoundAction } from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { ActionButton, ErrorLine, useAction } from "@/components/ui/use-action";

export interface RoundRow {
  id: string;
  number: number;
  name: string;
  status: "upcoming" | "open" | "locked" | "finalized";
  startsAt: string; // Cairo-local datetime-local value
  endsAt: string;
  deadlineAt: string;
  deadlineLabel: string;
  snapshots: number;
  ineligible: number;
  teamsScored: number;
}

const ST = { upcoming: "جاية", open: "مفتوحة", locked: "مقفولة (مؤقتة)", finalized: "معتمدة" } as const;

function DateFields({ v, set }: { v: { name: string; startsAt: string; endsAt: string; deadlineAt: string }; set: (n: typeof v) => void }) {
  const t = useT();
  return (
    <div className="grid gap-3 md:grid-cols-4">
      <div><Label htmlFor="r-name">{t("الاسم")}</Label><Input id="r-name" value={v.name} onChange={(e) => set({ ...v, name: e.target.value })} /></div>
      <div><Label htmlFor="r-start">{t("البداية (القاهرة)")}</Label><Input id="r-start" type="datetime-local" value={v.startsAt} onChange={(e) => set({ ...v, startsAt: e.target.value })} required /></div>
      <div><Label htmlFor="r-dead">{t("الموعد النهائي (القاهرة)")}</Label><Input id="r-dead" type="datetime-local" value={v.deadlineAt} onChange={(e) => set({ ...v, deadlineAt: e.target.value })} required /></div>
      <div><Label htmlFor="r-end">{t("النهاية (القاهرة)")}</Label><Input id="r-end" type="datetime-local" value={v.endsAt} onChange={(e) => set({ ...v, endsAt: e.target.value })} required /></div>
    </div>
  );
}

function RoundCard({ r }: { r: RoundRow }) {
  const t = useT();
  const edit = useAction();
  const recalc = useAction();
  const [v, setV] = React.useState({ name: r.name, startsAt: r.startsAt, endsAt: r.endsAt, deadlineAt: r.deadlineAt });
  const [reason, setReason] = React.useState("");
  return (
    <article className="panel space-y-3" data-testid={`round-${r.number}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-black">{t.data(r.name)}</h3>
        <span className="pill bg-white/10" data-testid={`round-status-${r.number}`}>{t(ST[r.status])}</span>
      </div>
      <p className="text-sm text-white/70">{t("الموعد النهائي: {when} (توقيت القاهرة)", { when: r.deadlineLabel })}{r.snapshots > 0 ? " · " + t("لقطات: {n} (غير مؤهل: {m})", { n: r.snapshots, m: r.ineligible }) : ""}</p>
      {(r.status === "upcoming" || r.status === "open") && (
        <>
          <DateFields v={v} set={setV} />
          <ErrorLine error={edit.error} />
          <Button size="sm" variant="secondary" disabled={edit.pending} onClick={() => edit.run(() => editRoundAction({ roundId: r.id, ...v }))}>{t("حفظ المواعيد")}</Button>
        </>
      )}
      <div className="flex flex-wrap items-start gap-2">
        {r.status === "upcoming" && <ActionButton size="sm" variant="green" action={() => openRoundAction(r.id)}>{t("افتح الجولة")}</ActionButton>}
        {r.status === "open" && (
          <ActionButton size="sm" variant="danger" confirmText={t("هتقفل الجولة دلوقتي قبل الموعد النهائي وتتسجل لقطة لكل الفرق. متأكد؟")} action={() => lockRoundAction(r.id)}>
            {t("اقفل دلوقتي (يدوي)")}
          </ActionButton>
        )}
        {r.status === "locked" && (
          <ActionButton size="sm" variant="primary" confirmText={t("اعتماد الجولة بيخلي النتايج نهائية (التصحيح بعدها بسبب مسجّل). تمام؟")} action={() => finalizeRoundAction(r.id)}>
            {t("اعتمد النتايج")}
          </ActionButton>
        )}
      </div>
      {r.status === "finalized" && (
        <div className="border-t border-white/10 pt-3">
          <p className="mb-2 text-sm text-white/70">{t("إعادة حساب جولة معتمدة (بتستبدل النتايج ومبتضيفش نقاط مكررة) وتتسجل بسبب.")}</p>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-56 flex-1"><Label htmlFor={`rc-${r.id}`}>{t("السبب")}</Label><Input id={`rc-${r.id}`} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
            <Button size="sm" variant="secondary" disabled={recalc.pending || reason.trim().length < 3} onClick={() => recalc.run(() => recalcRoundAction(r.id, reason))}>{t("أعد الحساب")}</Button>
          </div>
          <ErrorLine error={recalc.error} />
        </div>
      )}
    </article>
  );
}

function SeriesForm({ defaults }: { defaults: { startsAt: string; deadlineAt: string } }) {
  const t = useT();
  const act = useAction();
  const [start, setStart] = React.useState(defaults.startsAt);
  const [deadline, setDeadline] = React.useState(defaults.deadlineAt);
  const [count, setCount] = React.useState(8);
  const [every, setEvery] = React.useState(7);
  const [occ, setOcc] = React.useState(true);
  const [made, setMade] = React.useState<number | null>(null);
  return (
    <form
      className="panel space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        setMade(null);
        act.run(() => generateRoundsAction({ startLocal: start, deadlineLocal: deadline, count, everyDays: every, withOccurrences: occ }), (n) => setMade(n));
      }}
    >
      <h2 className="text-lg font-black text-accent">{t("إنشاء جولات كتير مرة واحدة")}</h2>
      <p className="text-sm text-white/70">{t("اكتب بداية أول جولة وآخر ميعاد للتعديل فيها، وكام جولة عايز. باقي الجولات بتتعمل لوحدها بنفس المواعيد (بتوقيت القاهرة).")}</p>
      <p className="text-sm font-bold text-accent">{t("الأسبوع المعتاد: الجولة بتبدأ الإثنين 12 بالليل والطفل يعدّل فريقه لحد الخميس 11:59 م، والنقط بتتحسب من الجمعة لحد السبت بالليل، ويشوفها الأحد، وبعدها الإثنين نبدأ من الأول. دي القيم المكتوبة تحت، وتقدر تغيّرها.")}</p>
      <div className="grid gap-3 md:grid-cols-4">
        <div><Label htmlFor="s-start">{t("بداية أول جولة")}</Label><Input id="s-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required /></div>
        <div><Label htmlFor="s-dead">{t("آخر ميعاد للتعديل في أول جولة")}</Label><Input id="s-dead" type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} required /></div>
        <div><Label htmlFor="s-count">{t("عدد الجولات")}</Label><Input id="s-count" type="number" min={1} max={60} value={count} onChange={(e) => setCount(Number(e.target.value))} /></div>
        <div><Label htmlFor="s-every">{t("كل كام يوم")}</Label><Input id="s-every" type="number" min={1} max={60} value={every} onChange={(e) => setEvery(Number(e.target.value))} /></div>
      </div>
      <label className="flex min-h-12 cursor-pointer items-center gap-3"><input type="checkbox" className="size-6 accent-gold-400" checked={occ} onChange={(e) => setOcc(e.target.checked)} /><span className="text-sm font-semibold">{t("اعمل مواعيد الأنشطة (القداس والألحان…) تلقائياً")}</span></label>
      <ErrorLine error={act.error} />
      {made !== null && <p role="status" className="font-bold text-success" data-testid="series-made">{t("اتعملت {n} جولة.", { n: made })}</p>}
      <Button type="submit" disabled={act.pending} data-testid="series-submit">{t("اعمل الجولات")}</Button>
    </form>
  );
}

export function RoundsClient({ rounds, defaults, series }: { rounds: RoundRow[]; defaults: { name: string; startsAt: string; endsAt: string; deadlineAt: string }; series: { startsAt: string; deadlineAt: string } }) {
  const t = useT();
  const add = useAction();
  const [v, setV] = React.useState(defaults);
  return (
    <div className="space-y-4">
      <SeriesForm defaults={series} />
      <form className="panel space-y-3" onSubmit={(e) => { e.preventDefault(); add.run(() => addRoundAction(v)); }}>
        <h2 className="text-lg font-black">{t("جولة جديدة")}</h2>
        <DateFields v={v} set={setV} />
        <ErrorLine error={add.error} />
        <Button type="submit" disabled={add.pending}>{t("أضف الجولة")}</Button>
      </form>
      <p className="text-sm text-white/70">{t("القفل والفتح والاعتماد بيحصلوا لوحدهم مع أول زيارة للموقع (والـ cron مرة كل يوم كشبكة أمان)، وكل تعديل بيتأكد من الموعد النهائي بنفسه.")}</p>
      {[...rounds].reverse().map((r) => <RoundCard key={r.id} r={r} />)}
    </div>
  );
}
