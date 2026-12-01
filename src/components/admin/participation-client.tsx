"use client";


import { useT } from "@/lib/i18n/client";
import * as React from "react";
import { addAdjustmentAction, applyCorrectionAction, previewCorrectionAction, recordParticipationAction } from "@/app/actions/admin";
import { Button } from "@/components/ui/button";
import { Check, Input, Label, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ErrorLine, useAction } from "@/components/ui/use-action";
import { searchKey } from "@/lib/utils";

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
  players: { id: string; name: string; className?: string }[];
  records: RecRow[];
  teams: Record<string, string>;
  rounds: { id: string; name: string; status: string }[];
}) {
  const t = useT();
  // the most recent session that already started is what a servant almost always wants
  const initial = [...occurrences].reverse().find((o) => o.roundStatus === "locked" || o.roundStatus === "open") ?? occurrences[0];
  const [occId, setOccId] = React.useState(initial?.id ?? "");
  const occ = occurrences.find((o) => o.id === occId);
  const recs = records.filter((r) => r.occurrenceId === occId);
  const recorded = new Map(recs.map((r) => [r.playerId, r]));
  const [sel, setSel] = React.useState<Set<string>>(new Set());
  const [reason, setReason] = React.useState("");
  const [confirmFin, setConfirmFin] = React.useState(false);
  const [done, setDone] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");
  const [cls, setCls] = React.useState("");
  const run = useAction();
  const finalized = occ?.roundStatus === "finalized";
  const playerName = (id: string) => players.find((p) => p.id === id)?.name ?? id;
  const classNames = [...new Set(players.map((p) => p.className).filter((x): x is string => !!x))];
  const q = searchKey(query);
  const shown = players.filter((p) => (!cls || p.className === cls) && (!q || searchKey(p.name).includes(q)));

  React.useEffect(() => {
    setSel(new Set());
    setDone(null);
  }, [occId]);

  const input = { occurrenceId: occId, playerIds: [...sel], confirmFinalized: finalized ? confirmFin : undefined, reason: reason || undefined };
  const blocked = !occ || occ.roundStatus === "upcoming";

  return (
    <div className="space-y-6">
      <QuickPoints players={players} rounds={rounds} />
      <section className="panel space-y-4" aria-label={t("تسجيل جماعي")}>
        <h2 className="text-xl font-black text-accent">{t("تسجيل الحضور")}</h2>

        <div>
          <Label htmlFor="occ">{t("١. اختار الموعد")}</Label>
          <Select id="occ" value={occId} onChange={(e) => setOccId(e.target.value)} data-testid="occ-select">
            {occurrences.map((o) => (
              <option key={o.id} value={o.id}>
                {o.roundName} · {o.label}
              </option>
            ))}
          </Select>
          {occ && (
            <p className="mt-2 text-sm text-white/75">
              {t("النقاط لكل مشارك:")} <b>{occ.points}</b> · {occ.roundStatus === "upcoming" ? t("لسه ما بدأتش") : occ.roundStatus === "open" ? t("مفتوحة") : occ.roundStatus === "locked" ? t("مقفولة (النتايج مؤقتة)") : t("معتمدة")}
            </p>
          )}
          {blocked && <p className="mt-2 rounded-2xl bg-amber-400/15 p-3 text-sm font-bold">{t("الموعد ده لسه ما بدأش، مش هينفع تسجّل حضور له دلوقتي.")}</p>}
        </div>

        {finalized && (
          <div className="space-y-2 rounded-2xl bg-amber-400/15 p-3">
            <p className="font-bold">{t("الجولة معتمدة. أي تعديل هنا تصحيح مسجّل ومحتاج سبب وتأكيد.")}</p>
            <Check label={t("أؤكد تصحيح جولة معتمدة")} checked={confirmFin} onChange={(e) => setConfirmFin(e.target.checked)} />
            <Label htmlFor="rec-reason">{t("سبب التصحيح")}</Label>
            <Input id="rec-reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}

        <div className="space-y-3">
          <Label htmlFor="att-search">{t("٢. علّم اللي حضروا")}</Label>
          <Input id="att-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("دوّر باسم الولد")} />
          {classNames.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {["", ...classNames].map((c) => (
                <button key={c || "all"} type="button" onClick={() => setCls(c)} className={`pill !min-h-10 ${cls === c ? "bg-gold-400 text-onaccent" : "bg-white/15"}`}>
                  {c ? t.data(c) : t("كل الفصول")}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={() => setSel(new Set([...sel, ...shown.filter((p) => !recorded.has(p.id)).map((p) => p.id)]))}>
              {t("حدد الكل")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>
              {t("امسح التحديد")}
            </Button>
          </div>
          <ul className="grid grid-cols-2 gap-2 md:grid-cols-4" data-testid="players-grid">
            {shown.map((p) => {
              const r = recorded.get(p.id);
              const on = !!r || sel.has(p.id);
              return (
                <li key={p.id}>
                  <label className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border-2 px-3 transition ${r ? "border-pitch-500/70 bg-pitch-600/25" : sel.has(p.id) ? "border-gold-400 bg-gold-400/20" : "border-white/15"}`}>
                    <input
                      type="checkbox"
                      className="size-6 accent-gold-400"
                      disabled={!!r}
                      checked={on}
                      onChange={(e) => {
                        const n = new Set(sel);
                        if (e.target.checked) n.add(p.id);
                        else n.delete(p.id);
                        setSel(n);
                      }}
                      aria-label={p.name}
                    />
                    <span className="text-sm font-bold">
                      {p.name}
                      {r && <span className="block text-xs text-success">{r.voidedReason ? t("ملغي") : t("مسجّل")}</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="sticky bottom-20 z-20 space-y-2 rounded-3xl border-2 border-white/20 bg-navy-900/95 p-3 backdrop-blur md:bottom-3">
          <ErrorLine error={run.error} />
          {done && <p role="status" className="rounded-2xl bg-pitch-600/30 px-4 py-3 font-bold">{done}</p>}
          <Button
            size="lg"
            className="w-full"
            disabled={!sel.size || run.pending || blocked}
            data-testid="record-now"
            onClick={() =>
              run.run(
                () => recordParticipationAction(input),
                (d) => {
                  setSel(new Set());
                  setDone(t("اتسجّل {n} مشاركة.", { n: (d as { created: number }).created }));
                },
              )
            }
          >
            {t("٣. سجّل الحضور")} ({sel.size})
          </Button>
        </div>
      </section>

      <details className="rounded-3xl border-2 border-white/15 p-3">
        <summary className="cursor-pointer text-lg font-extrabold text-accent">{t("تصحيح سجل أو تعديل نقاط (للمتقدمين)")}</summary>
        <div className="mt-4 space-y-6">
          <RecordsTable recs={recs} playerName={playerName} finalized={finalized} teams={teams} rounds={rounds} />
          <AdjustmentForm players={players} rounds={rounds} />
        </div>
      </details>
    </div>
  );
}


const PRESETS = [1, 2, 3, 5, 10, -1, -5];

/** Search a child by name and add (or take away) points in a few taps. */
function QuickPoints({ players, rounds }: { players: { id: string; name: string; className?: string }[]; rounds: { id: string; name: string; status: string }[] }) {
  const t = useT();
  const [query, setQuery] = React.useState("");
  const [picked, setPicked] = React.useState<string | null>(null);
  const [points, setPoints] = React.useState(5);
  const [reason, setReason] = React.useState("");
  const [confirmFin, setConfirmFin] = React.useState(false);
  const [done, setDone] = React.useState<string | null>(null);
  const act = useAction();
  // points go to the round being scored (locked), else the round in progress (counted when it locks), else the latest finalized one
  const last = (st: string) => [...rounds].reverse().find((r) => r.status === st);
  const target = last("locked") ?? last("open") ?? last("finalized") ?? null;
  const q = searchKey(query);
  const matches = q ? players.filter((p) => searchKey(p.name).includes(q)).slice(0, 6) : [];
  const who = players.find((p) => p.id === picked) ?? null;
  const needsConfirm = target?.status === "finalized";
  return (
    <section className="panel space-y-3" aria-label={t("إضافة نقاط")} data-testid="quick-points">
      <h2 className="text-xl font-black text-accent">{t("إضافة نقاط لولد")}</h2>
      {!target && <p className="rounded-2xl bg-amber-400/15 p-3 text-sm font-bold">{t("مفيش جولة شغالة دلوقتي. اعمل جولة الأول علشان تضيف نقاط.")}</p>}
      {(
        <>
          {target && (
            <p className="text-sm text-white/70">
              {t("هتتضاف على:")} <b>{target.name}</b>
              {target.status === "open" && <span className="block text-xs">{t("الجولة لسه شغالة: النقاط هتتحسب لما تتقفل.")}</span>}
            </p>
          )}
          {!who ? (
            <div>
              <Label htmlFor="qp-search">{t("دوّر باسم الولد")}</Label>
              <Input id="qp-search" value={query} onChange={(e) => { setQuery(e.target.value); setDone(null); }} placeholder={t("اكتب الاسم")} autoComplete="off" />
              {matches.length > 0 && (
                <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                  {matches.map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => setPicked(m.id)} className="flex min-h-12 w-full items-center justify-between rounded-2xl border-2 border-white/20 bg-white/10 px-4 font-bold hover:bg-white/20" data-testid="qp-match">
                        <span>{m.name}</span>
                        {m.className && <span className="text-xs text-white/60">{t.data(m.className)}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {q && matches.length === 0 && <p className="mt-2 text-sm text-white/60">{t("مفيش حد بالاسم ده.")}</p>}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between rounded-2xl bg-gold-400/20 px-4 py-3">
                <b className="text-lg">{who.name}</b>
                <button type="button" className="pill bg-white/15" onClick={() => { setPicked(null); setQuery(""); }}>{t("غيّر")}</button>
              </div>
              <div className="flex flex-wrap gap-2">
                {PRESETS.map((n) => (
                  <button key={n} type="button" onClick={() => setPoints(n)} className={`pill !min-h-11 !px-4 ${points === n ? "bg-gold-400 text-onaccent" : "bg-white/15"}`}>
                    {n > 0 ? `+${n}` : n}
                  </button>
                ))}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label htmlFor="qp-points">{t("النقاط (+/-)")}</Label>
                  <Input id="qp-points" type="number" min={-100} max={100} value={points} onChange={(e) => setPoints(Number(e.target.value))} />
                </div>
                <div>
                  <Label htmlFor="qp-reason">{t("السبب (اختياري)")}</Label>
                  <Input id="qp-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("مثلاً: حفظ المزمور")} />
                </div>
              </div>
              {needsConfirm && <Check label={t("أؤكد تعديل جولة معتمدة")} checked={confirmFin} onChange={(e) => setConfirmFin(e.target.checked)} />}
              <ErrorLine error={act.error} />
              <Button
                size="lg"
                className="w-full"
                data-testid="qp-add"
                disabled={act.pending || !points || !target || (needsConfirm && !confirmFin)}
                onClick={() =>
                  act.run(
                    () => addAdjustmentAction({ roundId: target!.id, playerId: who.id, points, reason: reason.trim(), confirmFinalized: needsConfirm ? true : undefined }),
                    () => {
                      setDone(t("اتضاف {n} نقطة لـ {name}.", { n: points, name: who.name }));
                      setPicked(null);
                      setQuery("");
                      setReason("");
                    },
                  )
                }
              >
                {t("أضف النقاط")}
              </Button>
            </div>
          )}
          {done && <p role="status" className="rounded-2xl bg-pitch-600/30 px-4 py-3 font-bold">{done}</p>}
        </>
      )}
    </section>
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
