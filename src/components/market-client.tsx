"use client";


import { useT } from "@/lib/i18n/client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { Search } from "lucide-react";
import { saveDraftAction } from "@/app/actions/team";
import { ConfirmSquadButton } from "@/components/confirm-squad";
import { PlayerCard } from "@/components/player-card";
import { filterPlayers, type Sort } from "@/components/player-picker";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ErrorLine } from "@/components/ui/use-action";
import { planTransfers } from "@/lib/domain/squad";
import type { SquadState } from "@/lib/domain/types";
import * as S from "@/lib/squad-slots";
import type { CardVM, SharedCard } from "@/lib/views";
import { cn } from "@/lib/utils";

type Filter = "all" | "available" | "selected";

interface Props {
  initial: SquadState | null;
  saved: SquadState | null;
  players: Record<string, CardVM>;
  shared: SharedCard;
  settings: { classLeagues: boolean; squadSize: number; starters: number; subs: number; budget: number; price: number; allowSelfSelect: boolean; captainIsManager: boolean };
  managerChildId: string;
  managerClassId: string | null;
  bank: number;
  canEdit: boolean;
}

export function MarketClient(p: Props) {
  const t = useT();
  const router = useRouter();
  const { settings: cfg } = p;
  const [slots, setSlots] = React.useState(() => {
    const s0 = S.fromSquad(p.initial, cfg.starters, cfg.subs);
    // the owner of the team is the captain: a new squad starts with him in it
    return cfg.captainIsManager && p.canEdit && !p.saved && p.players[p.managerChildId] ? S.seedManager(s0, p.managerChildId) : s0;
  });
  const [q, setQ] = React.useState("");
  const [sort, setSort] = React.useState<Sort>("name");
  const [filter, setFilter] = React.useState<Filter>("all");
  const [focus, setFocus] = React.useState<string | null>(null);
  const [replacing, setReplacing] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const ids = S.filledIds(slots);
  const savedIds = [...(p.saved?.starters ?? []), ...(p.saved?.subs ?? [])];
  const inSquad = new Set(ids);
  const dirty = S.differs(slots, p.saved);
  const plan = planTransfers(savedIds, ids, (id) => p.players[id]?.price ?? cfg.price, p.bank, cfg.budget);
  const budgetLeft = plan.remainingBudget;
  const transfers = savedIds.length ? plan.in.length : 0;
  const sameClass = (c: CardVM) => !cfg.classLeagues || !p.managerClassId || c.classId === p.managerClassId || savedIds.includes(c.id);

  const commit = async (raw: S.Slots, msg: string) => {
    const next = cfg.captainIsManager ? S.withManagerCaptain(raw, p.managerChildId) : raw;
    setSlots(next);
    setFocus(null);
    setReplacing(null);
    setError(null);
    const r = await saveDraftAction(S.toSquad(next));
    if (!r.ok) setError(r.error);
    else setNotice(msg);
  };

  const canBuy = (c: CardVM): string | null => {
    if (inSquad.has(c.id)) return null;
    if (!sameClass(c)) return t("اللاعب ده في فصل تاني.");
    if (!c.available && !savedIds.includes(c.id)) return t("اللاعب ده مش متاح للشراء دلوقتي.");
    if (!cfg.allowSelfSelect && !cfg.captainIsManager && c.id === p.managerChildId && !savedIds.includes(c.id)) return t("مش مسموح تختار نفسك.");
    return null;
  };

  const list = filterPlayers(
    Object.values(p.players).filter(sameClass).filter((c) => (filter === "selected" ? inSquad.has(c.id) : filter === "available" ? !inSquad.has(c.id) && c.available : true)),
    q,
    sort,
  );
  const focusPlayer = focus ? p.players[focus] : null;
  const blocked = focusPlayer ? canBuy(focusPlayer) : null;
  const empty = S.firstEmpty(slots);

  return (
    <div className="space-y-4">
      <section className="panel grid grid-cols-3 gap-2 text-center" aria-label={t("ملخص الفريق")}>
        <div><p className="text-xs text-white/60">{t("اللاعبين")}</p><p className="text-2xl font-black text-accent">{ids.length}/{cfg.squadSize}</p></div>
        <div><p className="text-xs text-white/60">{t("الميزانية المتبقية")}</p><p className="text-2xl font-black text-accent" data-testid="budget-left">{budgetLeft}</p></div>
        <div><p className="text-xs text-white/60">{t("تحويلات")}</p><p className="text-2xl font-black text-accent">{transfers}</p></div>
      </section>

      <div className="grid grid-cols-[1fr_auto] gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-white/50" aria-hidden />
          <Input aria-label={t("دوّر باسم اللاعب")} placeholder={t("دوّر باسم اللاعب")} value={q} onChange={(e) => setQ(e.target.value)} className="pe-12" data-testid="market-search" />
        </div>
        <Select aria-label={t("الترتيب")} value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="w-auto">
          <option value="name">{t("أبجدي")}</option>
          <option value="points">{t("الأكتر نقاطاً")}</option>
          <option value="price">{t("الأغلى سعراً")}</option>
        </Select>
      </div>
      <div role="group" aria-label={t("تصفية")} className="flex gap-2">
        {([["all", t("الكل")], ["available", t("المتاحين")], ["selected", t("اللي في فريقي")]] as [Filter, string][]).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={cn("pill min-h-11 flex-1 justify-center", filter === k ? "bg-gold-400 text-onaccent" : "bg-white/10")}>{label}</button>
        ))}
      </div>
      <p className="text-center text-xs text-white/60">{t("كل الكروت ليها نفس التقييم والإحصائيات والسعر ({n}). الفرق الوحيد هو نقاط الفانتازي اللي كل واحد كسبها.", { n: p.shared.price })}</p>

      {list.length === 0 ? (
        <p className="panel text-center">{t("مفيش لاعبين مطابقين.")}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3" data-testid="market-list">
          {list.map((c) => (
            <li key={c.id}>
              <button type="button" onClick={() => setFocus(c.id)} className="block w-full rounded-[28px] text-start active:scale-95" aria-label={inSquad.has(c.id) ? t("{name} - في فريقك", { name: c.name }) : c.name}>
                <PlayerCard player={c} shared={p.shared} points={c.seasonPoints} pointsLabel={t("نقاط")} selected={inSquad.has(c.id)} badge={S.roleOf(slots, c.id)} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {notice && <p role="status" className="rounded-2xl bg-pitch-600/30 px-4 py-3 text-center font-bold">{notice}</p>}
      <ErrorLine error={error} />

      {p.canEdit ? (
        <div className="sticky bottom-20 z-30 space-y-2 rounded-3xl border border-white/10 bg-navy-900/95 p-3 shadow-card backdrop-blur">
          <ConfirmSquadButton
            slots={slots}
            players={p.players}
            disabled={!dirty || !S.isComplete(slots)}
            onConfirmed={() => {
              setNotice(t("اتحفظ فريقك! ✔"));
              router.refresh();
            }}
          />
          <Link href="/team" className="block text-center text-sm font-bold text-accent underline">{t("روح لفريقي")}</Link>
        </div>
      ) : (
        <p className="panel text-center font-bold">{t("السوق مقفول دلوقتي لحد ما الجولة الجاية تفتح.")}</p>
      )}

      <Modal open={!!focusPlayer} onClose={() => setFocus(null)} title={focusPlayer?.name ?? ""}>
        {focusPlayer && (
          <div className="space-y-4">
            <div className="mx-auto w-48">
              <PlayerCard player={focusPlayer} shared={p.shared} points={focusPlayer.seasonPoints} pointsLabel={t("نقاط الموسم")} />
            </div>
            {blocked && <p className="rounded-2xl bg-red-500/15 p-3 text-center font-bold text-danger">{blocked}</p>}
            {!p.canEdit ? null : inSquad.has(focusPlayer.id) ? (
              <div className="grid grid-cols-2 gap-3">
                <Button variant="danger" onClick={() => commit(S.remove(slots, S.locate(slots, focusPlayer.id)!), t("بعت {name}. ضيف لاعب بداله.", { name: focusPlayer.name }))}>{t("بيع")}</Button>
                <Button variant="secondary" onClick={() => { setReplacing(focusPlayer.id); setFocus(null); }}>{t("بدّله")}</Button>
              </div>
            ) : (
              <div className="grid gap-3">
                <Button disabled={!!blocked || !empty} onClick={() => commit(S.place(slots, empty!, focusPlayer.id), t("اشتريت {name}.", { name: focusPlayer.name }))} data-testid="buy">
                  {empty ? t("اشتري ({price})", { price: p.shared.price }) : t("فريقك كامل - بدّل لاعب")}
                </Button>
                <p className="text-center text-sm text-white/60">{t("أو اختار لاعب من فريقك تبدّله بيه:")}</p>
                <ul className="grid grid-cols-4 gap-2">
                  {ids.map((id) => (
                    <li key={id}>
                      <button
                        type="button"
                        disabled={!!blocked}
                        onClick={() => commit(S.place(slots, S.locate(slots, id)!, focusPlayer.id), t("بدّلت {a} بـ {b}.", { a: p.players[id].name, b: focusPlayer.name }))}
                        className="block w-full rounded-[18px] disabled:opacity-40"
                        aria-label={t("بدّل {name}", { name: p.players[id].name })}
                      >
                        <PlayerCard player={p.players[id]} shared={p.shared} variant="compact" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* replace flow: pick the incoming player for an existing squad member */}
      <Modal open={!!replacing} onClose={() => setReplacing(null)} title={t("اختار اللاعب الجديد")} className="w-[min(96vw,40rem)]">
        {replacing && (
          <ul className="grid grid-cols-3 gap-3">
            {Object.values(p.players).filter((c) => !inSquad.has(c.id) && !canBuy(c)).map((c) => (
              <li key={c.id}>
                <button type="button" className="block w-full rounded-[22px]" aria-label={t("اختار {name}", { name: c.name })} onClick={() => commit(S.place(slots, S.locate(slots, replacing)!, c.id), t("بدّلت {a} بـ {b}.", { a: p.players[replacing].name, b: c.name }))}>
                  <PlayerCard player={c} shared={p.shared} variant="compact" points={c.seasonPoints} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </div>
  );
}
