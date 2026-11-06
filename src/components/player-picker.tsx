"use client";


import { useT } from "@/lib/i18n/client";
import * as React from "react";
import { Search } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Input, Select } from "@/components/ui/input";
import { PlayerCard } from "@/components/player-card";
import type { CardVM, SharedCard } from "@/lib/views";
import { searchKey } from "@/lib/utils";

export type Sort = "name" | "points" | "price";

export function filterPlayers(list: CardVM[], q: string, sort: Sort): CardVM[] {
  const term = searchKey(q);
  const out = list.filter((p) => !term || searchKey(p.name).includes(term));
  const byName = (a: CardVM, b: CardVM) => a.name.localeCompare(b.name, "ar");
  return out.sort((a, b) => (sort === "points" ? b.seasonPoints - a.seasonPoints || byName(a, b) : sort === "price" ? b.price - a.price || byName(a, b) : byName(a, b)));
}

/** Search + sort (alphabetical or earned points only: price and stats are identical for everyone). */
export function PlayerPicker({ open, onClose, title, candidates, shared, onPick }: { open: boolean; onClose: () => void; title: string; candidates: CardVM[]; shared: SharedCard; onPick: (id: string) => void }) {
  const t = useT();
  const [q, setQ] = React.useState("");
  const [sort, setSort] = React.useState<Sort>("name");
  const list = React.useMemo(() => filterPlayers(candidates, q, sort), [candidates, q, sort]);
  return (
    <Modal open={open} onClose={onClose} title={title} className="w-[min(96vw,40rem)]">
      <div className="mb-3 grid grid-cols-[1fr_auto] gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute end-4 top-1/2 size-5 -translate-y-1/2 text-white/50" aria-hidden />
          <Input aria-label={t("دوّر باسم اللاعب")} placeholder={t("دوّر باسم اللاعب")} value={q} onChange={(e) => setQ(e.target.value)} className="pe-12" />
        </div>
        <Select aria-label={t("الترتيب")} value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="w-auto">
          <option value="name">{t("أبجدي")}</option>
          <option value="points">{t("الأكتر نقاطاً")}</option>
          <option value="price">{t("الأغلى سعراً")}</option>
        </Select>
      </div>
      {list.length === 0 ? (
        <p className="py-8 text-center text-white/70">{t("مفيش لاعبين مطابقين.")}</p>
      ) : (
        <ul className="grid grid-cols-3 gap-3">
          {list.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p.id)} className="block w-full rounded-[22px] text-start active:scale-95" aria-label={t("اختار {name}", { name: p.name })}>
                <PlayerCard player={p} shared={shared} points={p.seasonPoints} pointsLabel={t("نقاط")} variant="compact" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
