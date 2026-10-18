import type { CardStats, CardTemplate, ChipType, SeasonSettings } from "./types";
import { type Issue, issue } from "./errors";

export const DEFAULT_STATS: CardStats = { pac: 90, sho: 90, pas: 90, dri: 90, def: 90, phy: 90 };

export const DEFAULT_TEMPLATE: Omit<CardTemplate, "createdAt"> = {
  version: 1,
  overall: 90,
  stats: DEFAULT_STATS,
  frame: "royal",
};

export function defaultSeason(id = "season-1"): SeasonSettings {
  const chip = { enabled: true, usesPerSeason: 1 };
  return {
    id,
    name: "موسم دوري الأبطال",
    startDate: "2026-09-01",
    endDate: "2027-06-30",
    budget: 100,
    playerPrice: 10,
    squadSize: 8,
    starters: 5,
    subs: 3,
    allowSelfSelect: true,
    freeTransfersPerRound: 1,
    extraTransferPenalty: 4,
    maxBankedTransfers: 2,
    chips: { FH: { ...chip }, WC: { ...chip }, TC: { ...chip }, BB: { ...chip } },
    lateRegistration: true,
    photoApproval: false,
    maxUploadMb: 5,
    cardTemplateVersion: 1,
    priceStep: 25,
    maxPriceBonus: 3,
    classLeagues: true,
    captainIsManager: true,
    sheetId: null,
    sheetSyncedAt: null,
  };
}

export const CHIP_NAMES_AR: Record<ChipType, string> = {
  FH: "الضربة الحرة",
  WC: "البطاقة الجامحة",
  TC: "القائد الثلاثي",
  BB: "دعم الدكة",
};

export function validateSeason(s: SeasonSettings): Issue[] {
  const out: Issue[] = [];
  const ints: [keyof SeasonSettings, number][] = [
    ["budget", s.budget],
    ["playerPrice", s.playerPrice],
    ["squadSize", s.squadSize],
    ["starters", s.starters],
    ["subs", s.subs],
    ["freeTransfersPerRound", s.freeTransfersPerRound],
    ["extraTransferPenalty", s.extraTransferPenalty],
    ["maxBankedTransfers", s.maxBankedTransfers],
    ["maxUploadMb", s.maxUploadMb],
    ["priceStep", s.priceStep],
    ["maxPriceBonus", s.maxPriceBonus],
  ];
  for (const [k, v] of ints) {
    if (!Number.isInteger(v) || v < 0) out.push(issue(`bad_${k}`, `القيمة (${k}) لازم تكون رقم صحيح مش سالب.`));
  }
  if (out.length) return out;
  if (s.playerPrice < 1) out.push(issue("price_min", "سعر اللاعب لازم يكون 1 على الأقل."));
  if (s.starters < 2) out.push(issue("starters_min", "لازم يكون فيه لاعبين أساسيين اتنين على الأقل (قائد ونائب)."));
  if (s.starters + s.subs !== s.squadSize)
    out.push(issue("squad_sum", "عدد الأساسيين + البدلاء لازم يساوي حجم التشكيلة."));
  if (s.budget < s.squadSize * s.playerPrice)
    out.push(
      issue(
        "budget_too_low",
        `الميزانية (${s.budget}) مش كفاية لتشكيلة كاملة: محتاجين ${s.squadSize * s.playerPrice} على الأقل.`,
      ),
    );
  if (s.freeTransfersPerRound > s.maxBankedTransfers && s.maxBankedTransfers > 0)
    out.push(issue("bank_lt_free", "الحد الأقصى للتحويلات المحفوظة لازم يكون أكبر من أو يساوي التحويلات المجانية كل جولة."));
  if (s.maxUploadMb < 1 || s.maxUploadMb > 10) out.push(issue("upload_limit", "حد حجم الصورة بين 1 و 10 ميجا."));
  if (s.endDate < s.startDate) out.push(issue("dates", "تاريخ النهاية قبل تاريخ البداية."));
  return out;
}

export function validateTemplate(t: Pick<CardTemplate, "overall" | "stats">): Issue[] {
  const out: Issue[] = [];
  const vals = [t.overall, ...Object.values(t.stats)];
  if (vals.some((v) => !Number.isInteger(v) || v < 1 || v > 99))
    out.push(issue("stat_range", "كل القيم لازم تكون أرقام صحيحة من 1 لـ 99."));
  return out;
}
