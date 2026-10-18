"use client";


import { useT } from "@/lib/i18n/client";
import * as React from "react";
import { addAdjustmentAction, applyCorrectionAction, previewCorrectionAction, previewParticipationAction, recordParticipationAction } from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import { Check, Input, Label, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ErrorLine, useAction } from "@/components/ui/use-action";

export interface OccOpt {
  id: string;
  label: string;
  roundId: string;
  roundName: string;
  roundStatus: string;
  activityStatus: string;
  points: number;
}
export interface RecRow {
  id: string;
  occurrenceId: string;
  playerId: string;
  points: number;
  version: number;
  counts: boolean;
  voidedReason: string | null;
}
interface Impact {
  teamId: string;
  roundId: string;
  before: number;
  after: number;
}

export function ParticipationClient({
  occurrences,
  players,
  records,
  teams,
  rounds,
}: {
  occurrences: OccOpt[];
  players: { id: string; name: string }[];
  records: RecRow[];
  teams: Record<string, string>;
  rounds: { id: string; name: string; status: string }[];
}) {
  const t = useT();
  const [occId, setOccId] = React.useState(occurrences.find((o) => o.roundStatus === "locked")?.id ?? occurrences[0]?.id ?? "");
  const occ = occurrences.find((o) => o.id === occId);
  const recs = records.filter((r) => r.occurrenceId === occId);
  const recorded = new Map(recs.map((r) => [r.playerId, r]));
  const [sel, setSel] = React.useState<Set<string>>(new Set());
  const [reason, setReason] = React.useState("");
  const [confirmFin, setConfirmFin] = React.useState(false);
  const [preview, setPreview] = React.useState<{ rows: { playerId: string; points: number; duplicate: boolean }[]; impact: Impact[] } | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  const run = useAction();
  const finalized = occ?.roundStatus === "finalized";
  const playerName = (id: string) => players.find((p) => p.id === id)?.name ?? id;

  React.useEffect(() => {
    setSel(new Set());
    setPreview(null);
    setDone(null);
  }, [occId]);

  const input = { occurrenceId: occId, playerIds: [...sel], confirmFinalized: finalized ? confirmFin : undefined, reason: reason || undefined };

  return (
    <div className="space-y-6">
      <section className="panel space-y-4" aria-label={t("تسجيل جماعي")}>
        <h2 className="text-xl font-black text-accent">{t("تسجيل المشاركة (فردي أو جماعي)")}</h2>
        <p className="text-sm text-white/70">{t("اختار الموعد وعلّم الأولاد اللي شاركوا. اللي مش معلّم مش بيتسجل له حاجة. المشاركة بتتخزن منفصلة عن النقاط.")}</p>
        <div>
          <Label htmlFor="occ">{t("الموعد")}</Label>
          <Select id="occ" value={occId} onChange={(e) => setOccId(e.target.value)} data-testid="occ-select">
            {occurrences.map((o) => (
              <option key={o.id} value={o.id}>
                {o.roundName} · {o.label}
              </option>
            ))}
          </Select>
        </div>
        {occ && (
          <p className="text-sm text-white/75">
            {t("النقاط لكل مشارك:")} <b>{occ.points}</b> {t("· حالة الجولة:")} <b>{occ.roundStatus === "upcoming" ? t("لسه ما بدأتش") : occ.roundStatus === "open" ? t("مفتوحة") : occ.roundStatus === "locked" ? t("مقفولة (النتايج مؤقتة)") : t("معتمدة")}</b>
          </p>
        )}
        {finalized && (
          <div className="space-y-2 rounded-2xl bg-amber-400/15 p-3">
            <p className="font-bold">{t("الجولة معتمدة. أي تعديل هنا تصحيح مسجّل ومحتاج سبب وتأكيد.")}</p>
            <Check label={t("أؤكد تصحيح جولة معتمدة")} checked={confirmFin} onChange={(e) => setConfirmFin(e.target.checked)} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setSel(new Set(players.filter((p) => !recorded.has(p.id)).map((p) => p.id)))}>
            {t("حدد الكل")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>
            {t("امسح التحديد")}
          </Button>
          <span className="self-center text-sm text-white/70">{t("المحدد:")} {sel.size}</span>
        </div>
        <ul className="grid grid-cols-2 gap-2 md:grid-cols-4" data-testid="players-grid">
          {players.map((p) => {
            const r = recorded.get(p.id);
            return (
              <li key={p.id}>
                <label className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border px-3 ${r ? "border-pitch-600/60 bg-pitch-600/15" : sel.has(p.id) ? "border-gold-400 bg-gold-400/10" : "border-white/10"}`}>
                  <input
                    type="checkbox"
                    className="size-6 accent-gold-400"
                    disabled={!!r}
                    checked={!!r || sel.has(p.id)}
                    onChange={(e) => {
                      const n = new Set(sel);
                      if (e.target.checked) n.add(p.id);
                      else n.delete(p.id);
                      setSel(n);
                    }}
                    aria-label={p.name}
                  />
                  <span className="text-sm font-semibold">
                    {p.name}
                    {r && <span className="block text-xs text-success">{r.voidedReason ? t("ملغي") : t("مسجّل")}</span>}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {finalized && (
          <div>
            <Label htmlFor="rec-reason">{t("سبب التصحيح")}</Label>
            <Input id="rec-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
        <ErrorLine error={run.error} />
        {done && <p role="status" className="rounded-2xl bg-pitch-600/30 px-4 py-3 font-bold">{done}</p>}
        <Button disabled={!sel.size || run.pending || !occ || occ.roundStatus === "upcoming"} onClick={() => run.run(() => previewParticipationAction(input), (d) => setPreview(d as never))} data-testid="preview-record">
          {t("معاينة قبل التسجيل")}
        </Button>
      </section>

      <Modal open={!!preview} onClose={() => setPreview(null)} title={t("معاينة التسجيل")}>
        {preview && (
          <div className="space-y-3" data-testid="record-preview">
            <p>
              {t("هيتسجل {n} مشاركة، وهيتجاهل {m} مسجّلين قبل كده.", { n: preview.rows.filter((r) => !r.duplicate).length, m: preview.rows.filter((r) => r.duplicate).length })}
            </p>
            <ul className="max-h-40 space-y-1 overflow-y-auto text-sm">
              {preview.rows.map((r) => (
                <li key={r.playerId} className="flex justify-between rounded-xl bg-navy-900/70 px-3 py-1">
                  <span>{playerName(r.playerId)}</span>
                  <span className="font-bold">{r.duplicate ? t("مكرر - تجاهل") : `+${r.points}`}</span>
                </li>
              ))}
            </ul>
            <ImpactTable impact={preview.impact} teams={teams} rounds={rounds} />
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" onClick={() => setPreview(null)}>
                {t("رجوع")}
              </Button>
              <Button
                disabled={run.pending}
                data-testid="confirm-record"
                onClick={() =>
                  run.run(
                    () => recordParticipationAction(input),
                    (d) => {
                      setPreview(null);
                      setSel(new Set());
                      setDone(t("اتسجّل {n} مشاركة.", { n: (d as { created: number }).created }));
                    },
                  )
                }
              >
                {t("سجّل")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <RecordsTable recs={recs} playerName={playerName} finalized={finalized} teams={teams} rounds={rounds} />
      <AdjustmentForm players={players} rounds={rounds} />
    </div>
  );
}

function ImpactTable({ impact, teams, rounds }: { impact: Impact[]; teams: Record<string, string>; rounds: { id: string; name: string }[] }) {
  const t = useT();
  if (!impact.length) return <p className="rounded-2xl bg-navy-900/70 p-3 text-sm text-white/70">{t("مفيش فريق نتيجته هتتغير (أو الجولة لسه مفتوحة).")}</p>;
  return (
    <div className="rounded-2xl bg-navy-900/70 p-3 text-sm">
      <p className="mb-1 font-bold">{t("الفرق اللي نتيجتها هتتغير:")}</p>
      <ul className="space-y-1">
        {impact.map((i) => (
          <li key={i.teamId + i.roundId} className="flex justify-between">
            <span>
              {teams[i.teamId]} · {rounds.find((r) => r.id === i.roundId)?.name}
            </span>
            <span className="font-bold">
              {i.before} ← {i.after}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RecordsTable({ recs, playerName, finalized, teams, rounds }: { recs: RecRow[]; playerName: (id: string) => string; finalized: boolean; teams: Record<string, string>; rounds: { id: string; name: string }[] }) {
  const t = useT();
  const [fix, setFix] = React.useState<RecRow | null>(null);
  const [kind, setKind] = React.useState<"points" | "void" | "restore">("points");
  const [points, setPoints] = React.useState(0);
  const [reason, setReason] = React.useState("");
  const [impact, setImpact] = React.useState<Impact[] | null>(null);
  const act = useAction();
  const open = (r: RecRow) => {
    setFix(r);
    setKind(r.voidedReason ? "restore" : "points");
    setPoints(r.points);
    setReason("");
    setImpact(null);
  };
  const payload = fix ? { recordId: fix.id, kind, points, reason, confirmFinalized: finalized ? true : undefined } : null;
  return (
    <section className="panel overflow-x-auto" aria-label={t("السجلات")}>
      <h2 className="mb-2 text-xl font-black text-accent">{t("سجلات الموعد المختار (للخدام فقط)")}</h2>
      <table className="w-full min-w-[34rem]" data-testid="records-table">
        <thead>
          <tr>
            <th className="th">{t("الطفل")}</th>
            <th className="th">{t("النقاط")}</th>
            <th className="th">{t("نسخة القاعدة")}</th>
            <th className="th">{t("يُحسب مشاركة")}</th>
            <th className="th">{t("الحالة")}</th>
            <th className="th" />
          </tr>
        </thead>
        <tbody>
          {recs.length === 0 && (
            <tr>
              <td className="td text-white/60" colSpan={6}>
                {t("مفيش سجلات للموعد ده.")}
              </td>
            </tr>
          )}
          {recs.map((r) => (
            <tr key={r.id} className="border-t border-white/10">
              <td className="td font-bold">{playerName(r.playerId)}</td>
              <td className="td">{r.points}</td>
              <td className="td">{r.version}</td>
              <td className="td">{r.counts ? t("أيوه") : t("لأ")}</td>
              <td className="td">{r.voidedReason ? t("ملغي: {reason}", { reason: r.voidedReason }) : t("سليم")}</td>
              <td className="td">
                <Button size="sm" variant="secondary" onClick={() => open(r)}>
                  {t("تصحيح")}
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Modal open={!!fix} onClose={() => setFix(null)} title={t("تصحيح سجل {name}", { name: fix ? playerName(fix.playerId) : "" })}>
        {fix && payload && (
          <div className="space-y-3">
            <div>
              <Label htmlFor="fix-kind">{t("نوع التصحيح")}</Label>
              <Select id="fix-kind" value={kind} onChange={(e) => { setKind(e.target.value as never); setImpact(null); }}>
                {!fix.voidedReason && <option value="points">{t("تعديل النقاط")}</option>}
                {!fix.voidedReason && <option value="void">{t("إلغاء السجل")}</option>}
                {fix.voidedReason && <option value="restore">{t("استرجاع السجل")}</option>}
              </Select>
            </div>
            {kind === "points" && (
              <div>
                <Label htmlFor="fix-pts">{t("النقاط الصحيحة")}</Label>
                <Input id="fix-pts" type="number" min={0} max={100} value={points} onChange={(e) => { setPoints(Number(e.target.value)); setImpact(null); }} />
              </div>
            )}
            <div>
              <Label htmlFor="fix-reason">{t("السبب (إجباري)")}</Label>
              <Input id="fix-reason" value={reason} onChange={(e) => { setReason(e.target.value); setImpact(null); }} placeholder={t("مثلاً: اتسجل بالغلط")} />
            </div>
            {finalized && <p className="rounded-2xl bg-amber-400/15 p-3 text-sm font-bold">{t("الجولة معتمدة: التصحيح هيتسجل في السجل وهيغيّر النتايج.")}</p>}
            <ErrorLine error={act.error} />
            {impact && <ImpactTable impact={impact} teams={teams} rounds={rounds} />}
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" disabled={act.pending || reason.trim().length < 3} onClick={() => act.run(() => previewCorrectionAction(payload), (d) => setImpact(d as Impact[]))}>
                {t("معاينة الأثر")}
              </Button>
              <Button disabled={act.pending || !impact} onClick={() => act.run(() => applyCorrectionAction(payload), () => setFix(null))} data-testid="apply-fix">
                {t("طبّق التصحيح")}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}

function AdjustmentForm({ players, rounds }: { players: { id: string; name: string }[]; rounds: { id: string; name: string; status: string }[] }) {
  const t = useT();
  const eligible = rounds.filter((r) => r.status === "locked" || r.status === "finalized");
  const [roundId, setRoundId] = React.useState(eligible[eligible.length - 1]?.id ?? "");
  const [playerId, setPlayerId] = React.useState(players[0]?.id ?? "");
  const [points, setPoints] = React.useState(1);
  const [reason, setReason] = React.useState("");
  const [ok, setOk] = React.useState(false);
  const act = useAction();
  const fin = rounds.find((r) => r.id === roundId)?.status === "finalized";
  return (
    <form
      className="panel grid gap-3 md:grid-cols-5"
      onSubmit={(e) => {
        e.preventDefault();
        act.run(() => addAdjustmentAction({ roundId, playerId, points, reason, confirmFinalized: fin ? true : undefined }), () => { setReason(""); setOk(true); });
      }}
    >
      <h2 className="text-xl font-black text-accent md:col-span-5">{t("تعديل نقاط يدوي")}</h2>
      <p className="text-sm text-white/70 md:col-span-5">{t("التعديل اليدوي بيغيّر النقاط بس، ومبيتحسبش مشاركة (يعني مبيفعّلش قاعدة القائد).")}</p>
      <div><Label htmlFor="adj-round">{t("الجولة")}</Label><Select id="adj-round" value={roundId} onChange={(e) => setRoundId(e.target.value)}>{eligible.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></div>
      <div><Label htmlFor="adj-player">{t("الطفل")}</Label><Select id="adj-player" value={playerId} onChange={(e) => setPlayerId(e.target.value)}>{players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
      <div><Label htmlFor="adj-pts">{t("النقاط (+/-)")}</Label><Input id="adj-pts" type="number" value={points} onChange={(e) => setPoints(Number(e.target.value))} /></div>
      <div className="md:col-span-2"><Label htmlFor="adj-reason">{t("السبب")}</Label><Input id="adj-reason" value={reason} onChange={(e) => setReason(e.target.value)} required /></div>
      <div className="md:col-span-5">
        <ErrorLine error={act.error} />
        {ok && !act.error && <p role="status" className="mb-2 font-bold text-success">{t("اتضاف التعديل.")}</p>}
        <Button type="submit" disabled={act.pending || !roundId}>{t("سجّل التعديل")}</Button>
      </div>
    </form>
  );
}
