"use client";


import { useT } from "@/lib/i18n/client";
import { useRouter } from "next/navigation";
import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Lock, Save, Sparkles } from "lucide-react";
import { previewChipAction, saveDraftAction, setChipAction } from "@/app/actions/team";
import { ConfirmSquadButton } from "@/components/confirm-squad";
import { Pitch, type PitchSlot, type Zone } from "@/components/pitch";
import { PlayerCard } from "@/components/player-card";
import { PlayerPicker } from "@/components/player-picker";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ErrorLine } from "@/components/ui/use-action";
import { planTransfers } from "@/lib/domain/squad";
import * as S from "@/lib/squad-slots";
import type { ChipType, SquadState } from "@/lib/domain/types";
import type { CardVM, SharedCard } from "@/lib/views";
import { cn } from "@/lib/utils";

type ChipInfo = Record<ChipType, { enabled: boolean; left: number; name: string; short: string; desc: string }>;

export interface SquadEditorProps {
  teamName: string;
  initial: SquadState | null; // draft ?? working squad
  saved: SquadState | null; // the confirmed working squad
  players: Record<string, CardVM>;
  shared: SharedCard;
  settings: { classLeagues: boolean; squadSize: number; starters: number; subs: number; budget: number; price: number; allowSelfSelect: boolean; captainIsManager: boolean; penalty: number; freePerRound: number; maxBank: number };
  managerChildId: string;
  managerClassId: string | null;
  /** credits left for the squad that is saved right now */
  bank: number;
  allowance: number;
  canEdit: boolean;
  lockedReason?: string;
  chip: ChipType | null;
  chips: ChipInfo;
  chipsEditable: boolean;
  scoredRoundName?: string | null;
}

interface ChipPreviewData {
  from: ChipType | null;
  to: ChipType | null;
  deductionNow: number;
  deductionAfter: number;
  voidedFreeHitTransfers: number;
  countedTransfers: number;
  freeAvailable: number;
  warnings: string[];
  blocked: string | null;
}

export function SquadEditor(p: SquadEditorProps) {
  const t = useT();
  const router = useRouter();
  const { settings: cfg } = p;
  const [slots, setSlots] = React.useState<S.Slots>(() => {
    const s0 = S.fromSquad(p.initial, cfg.starters, cfg.subs);
    return cfg.captainIsManager && p.canEdit && !p.saved && p.players[p.managerChildId] ? S.seedManager(s0, p.managerChildId) : s0;
  });
  const [selected, setSelected] = React.useState<S.Pos | null>(null);
  const [picker, setPicker] = React.useState<{ pos: S.Pos; mode: "add" | "replace" } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [busy, startBusy] = React.useTransition();
  const [chipDlg, setChipDlg] = React.useState<ChipPreviewData | null>(null);
  const saveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const dirty = S.differs(slots, p.saved);
  const complete = S.isComplete(slots);
  const ids = S.filledIds(slots);
  const savedIds = [...(p.saved?.starters ?? []), ...(p.saved?.subs ?? [])];
  const plan = planTransfers(savedIds, ids, (id) => p.players[id]?.price ?? cfg.price, p.bank, cfg.budget);
  const budgetLeft = plan.remainingBudget; // sold players are worth today's price
  const transfersShown = savedIds.length ? plan.in.length : 0;

  // keep the server-side draft in sync (debounced) so the market page and other devices see it
  const change = (raw: S.Slots) => {
    const next = cfg.captainIsManager ? S.withManagerCaptain(raw, p.managerChildId) : raw;
    setSlots(next);
    setNotice(null);
    if (!p.canEdit) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      if (S.differs(next, p.saved)) void saveDraftAction(S.toSquad(next));
    }, 700);
  };

  const onSlot = (zone: Zone, index: number) => {
    if (!p.canEdit) return;
    const pos = { zone, index };
    const id = slots[zone][index];
    if (!id) return setPicker({ pos, mode: "add" });
    if (!selected) return setSelected(pos);
    if (selected.zone === zone && selected.index === index) return setSelected(null);
    change(S.swap(slots, selected, pos));
    setSelected(null);
  };

  const selId = selected ? slots[selected.zone][selected.index] : null;
  const selPlayer = selId ? p.players[selId] : null;

  const candidates = React.useMemo(() => {
    const inSquad = new Set(ids);
    return Object.values(p.players).filter((c) => {
      if (inSquad.has(c.id)) return false;
      // an unavailable player can never be newly bought
      if (!c.available && !savedIds.includes(c.id)) return false;
      if (cfg.classLeagues && p.managerClassId && c.classId !== p.managerClassId && !savedIds.includes(c.id)) return false;
      if (!cfg.allowSelfSelect && !cfg.captainIsManager && c.id === p.managerChildId && !savedIds.includes(c.id)) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.players, slots]);

  const slotView = (zone: Zone): PitchSlot[] =>
    slots[zone].map((id) => ({ id, badge: S.roleOf(slots, id), points: id ? p.players[id]?.roundPoints ?? 0 : null }));

  const openChip = (to: ChipType | null) => {
    setError(null);
    startBusy(async () => {
      const r = await previewChipAction(to);
      if (!r.ok) return setError(r.error);
      setChipDlg(r.data as ChipPreviewData);
    });
  };
  const doChip = () => {
    if (!chipDlg) return;
    startBusy(async () => {
      const r = await setChipAction(chipDlg.to);
      if (!r.ok) {
        setChipDlg(null);
        return setError(r.error);
      }
      setChipDlg(null);
      router.refresh();
    });
  };

  const statusBadge = !p.canEdit ? (
    <span className="pill bg-white/15" data-testid="status"><Lock className="size-4" /> {t("مقفول")}{p.lockedReason ? `: ${p.lockedReason}` : ""}</span>
  ) : dirty ? (
    <span className="pill bg-amber-400 text-onaccent" data-testid="status">{t("فيه تغييرات لسه ما اتحفظتش")}</span>
  ) : (
    <span className="pill bg-pitch-600 text-pure" data-testid="status"><Check className="size-4" /> {t("محفوظ")}</span>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {statusBadge}
        <span className="text-sm font-bold text-white/70">{t("اللاعبين: {a} من {b}", { a: ids.length, b: cfg.squadSize })}</span>
      </div>

      {/* budget & transfers */}
      <section className="panel grid grid-cols-3 gap-2 text-center" aria-label={t("الميزانية والتحويلات")}>
        <div>
          <p className="text-xs text-white/60">{t("الميزانية المتبقية")}</p>
          <p className="text-2xl font-black text-accent" data-testid="budget-left">{budgetLeft}</p>
        </div>
        <div>
          <p className="text-xs text-white/60">{t("تحويلات مجانية")}</p>
          <p className="text-2xl font-black text-accent">{p.allowance}</p>
        </div>
        <div>
          <p className="text-xs text-white/60">{t("تحويلات دلوقتي")}</p>
          <p className="text-2xl font-black text-accent" data-testid="transfers-now">{transfersShown}</p>
        </div>
      </section>

      {p.scoredRoundName && <p className="text-center text-xs text-white/60">{t("النقاط الخضرا على الكروت هي نقاط {name}.", { name: p.scoredRoundName })}</p>}
      <Pitch
        starters={slotView("starters")}
        subs={slotView("subs")}
        players={p.players}
        shared={p.shared}
        selected={selected}
        onSlot={p.canEdit ? onSlot : undefined}
        benchBoost={p.chip === "BB"}
      />

      <AnimatePresence>
        {selPlayer && selected && (
          <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} className="panel sticky bottom-24 z-30 border-gold-400/60" aria-label={t("خيارات اللاعب")}>
            <div className="flex gap-3">
              <div className="w-20 shrink-0">
                <PlayerCard player={selPlayer} shared={p.shared} badge={S.roleOf(slots, selPlayer.id)} variant="compact" points={selPlayer.roundPoints} />
              </div>
              <div className="grid flex-1 grid-cols-2 gap-2">
                <Button size="sm" variant={slots.captainId === selPlayer.id ? "primary" : "secondary"} disabled={selected.zone !== "starters" || (cfg.captainIsManager && selPlayer.id !== p.managerChildId)} onClick={() => change(S.setCaptain(slots, selPlayer.id))}>
                  {t("قائد (C)")}
                </Button>
                <Button size="sm" variant={slots.viceId === selPlayer.id ? "primary" : "secondary"} disabled={selected.zone !== "starters" || (cfg.captainIsManager && selPlayer.id === p.managerChildId)} onClick={() => change(S.setVice(slots, selPlayer.id))}>
                  {t("نائب (VC)")}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setPicker({ pos: selected, mode: "replace" })}>
                  {t("بدّله بلاعب تاني")}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => {
                    change(S.remove(slots, selected));
                    setSelected(null);
                  }}
                >
                  {t("بيع")}
                </Button>
              </div>
            </div>
            <p className="mt-2 text-xs text-white/70">{t("دوس على لاعب تاني علشان تبدّل مكانهم.")} {selected.zone === "subs" ? t("اللي على الدكة مش بياخد مضاعفة.") : ""}</p>
            <Button size="sm" variant="ghost" className="mt-1 w-full" onClick={() => setSelected(null)}>
              {t("إلغاء التحديد")}
            </Button>
          </motion.section>
        )}
      </AnimatePresence>

      <ErrorLine error={error} />
      <AnimatePresence>
        {notice && (
          <motion.p initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} role="status" className="rounded-2xl bg-pitch-600/30 px-4 py-3 text-center font-extrabold">
            {notice}
          </motion.p>
        )}
      </AnimatePresence>

      {p.canEdit && (
        <div className="space-y-2">
          <ConfirmSquadButton
            slots={slots}
            players={p.players}
            disabled={!dirty || !complete}
            onConfirmed={() => {
              setNotice(t("اتحفظ فريقك! ✔"));
              setSelected(null);
              router.refresh();
            }}
          />
          {!complete && <p className="text-center text-sm text-white/70">{t("كمّل الأساسيين والدكة واختار القائد والنائب علشان تقدر تأكد.")}</p>}
          {dirty && p.saved && (
            <Button variant="ghost" className="w-full" onClick={() => { change(S.fromSquad(p.saved, cfg.starters, cfg.subs)); setSelected(null); }}>
              {t("ارجع لآخر نسخة محفوظة")}
            </Button>
          )}
        </div>
      )}

      {/* chips */}
      <section className="panel" aria-label={t("الشيبات")}>
        <h2 className="mb-1 flex items-center gap-2 text-xl font-black text-accent"><Sparkles className="size-5" /> {t("الشيبات")}</h2>
        <p className="mb-3 text-sm text-white/70">{t("شيب واحد بس في الجولة، وتقدر تغيّره أو تلغيه قبل الموعد النهائي. بيتحسب عليك لما الجولة تتقفل.")}</p>
        <ul className="grid gap-3">
          {(Object.keys(p.chips) as ChipType[]).map((c) => {
            const info = p.chips[c];
            const active = p.chip === c;
            const disabled = !p.chipsEditable || !info.enabled || (info.left <= 0 && !active) || busy;
            return (
              <li key={c} className={cn("rounded-2xl border p-3", active ? "border-gold-400 bg-gold-400/10" : "border-white/10 bg-navy-900/50")} data-testid={`chip-${c}`}>
                <div className="flex items-center gap-3">
                  <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-gradient-to-b from-gold-300 to-gold-500 text-lg font-black text-onaccent" dir="ltr">{info.short}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-extrabold">{t(info.name)}</p>
                    <p className="text-sm text-white/70">{t(info.desc)}</p>
                    <p className="mt-1 text-xs font-bold text-white/60">{!info.enabled ? t("مقفول في الموسم ده") : info.left > 0 || active ? t("متاح: {n}", { n: active ? 1 : info.left }) : t("استخدمته قبل كده")}</p>
                  </div>
                </div>
                <div className="mt-2">
                  {active ? (
                    <Button size="sm" variant="secondary" className="w-full" disabled={!p.chipsEditable || busy} onClick={() => openChip(null)}>
                      {t("شغال دلوقتي - إلغاء")}
                    </Button>
                  ) : (
                    <Button size="sm" variant="green" className="w-full" disabled={disabled} onClick={() => openChip(c)}>
                      {p.chip ? t("بدّل للشيب ده") : t("فعّل الشيب")}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <PlayerPicker
        open={!!picker}
        onClose={() => setPicker(null)}
        title={picker?.mode === "replace" ? t("اختار اللاعب الجديد") : t("ضيف لاعب لفريقك")}
        candidates={candidates}
        shared={p.shared}
        onPick={(id) => {
          if (!picker) return;
          change(S.place(slots, picker.pos, id));
          setPicker(null);
          setSelected(null);
        }}
      />

      {/* chip confirmation */}
      <Modal open={!!chipDlg} onClose={() => setChipDlg(null)} title={chipDlg?.to ? t("تفعيل {name}", { name: t(p.chips[chipDlg.to].name) }) : t("إلغاء الشيب")}>
        {chipDlg && (
          <div className="space-y-3" data-testid="chip-dialog">
            {chipDlg.blocked && <p className="rounded-2xl bg-red-500/15 p-3 font-bold text-danger">{chipDlg.blocked}</p>}
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-2xl bg-navy-900/70 p-3 text-sm">
              <dt>{t("تحويلات عملتها في الجولة")}</dt><dd className="font-black">{chipDlg.countedTransfers}</dd>
              <dt>{t("تحويلات مجانية")}</dt><dd className="font-black">{chipDlg.freeAvailable}</dd>
              <dt>{t("الخصم دلوقتي")}</dt><dd className="font-black">{chipDlg.deductionNow}</dd>
              <dt>{t("الخصم بعد التغيير")}</dt><dd className="font-black">{chipDlg.deductionAfter}</dd>
            </dl>
            <ul className="list-disc space-y-1 ps-5 text-sm font-semibold">
              {chipDlg.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
            <div className="grid grid-cols-2 gap-3">
              <Button variant="secondary" onClick={() => setChipDlg(null)}>{t("رجوع")}</Button>
              <Button onClick={doChip} disabled={busy || !!chipDlg.blocked} data-testid="chip-yes">{busy ? "..." : t("تمام، أكّد")}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
