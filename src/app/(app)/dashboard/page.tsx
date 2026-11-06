import { getT } from "@/lib/i18n/server";
import Link from "next/link";
import { CalendarDays, Coins, Medal, Target, Trophy } from "lucide-react";
import { AnimatedNumber } from "@/components/animated-number";
import { Countdown } from "@/components/countdown";
import { CreateTeamForm } from "@/components/create-team-form";
import { requireManager } from "@/lib/auth/session";
import { CHIP_NAMES_AR, formatCairo } from "@/lib/domain";
import { dashboardVM, type Viewer } from "@/lib/views";

export const dynamic = "force-dynamic";

const TONES = { pink: "from-candy-pink/70 to-candy-violet/50", cyan: "from-candy-cyan/60 to-candy-violet/40", orange: "from-candy-orange/70 to-candy-pink/40", lime: "from-pitch-500/70 to-candy-cyan/30" } as const;

function Stat({ icon, label, children, sub, tone = "pink", emoji }: { icon: React.ReactNode; label: string; children: React.ReactNode; sub?: string; tone?: keyof typeof TONES; emoji?: string }) {
  return (
    <div className={`panel tile relative flex flex-col gap-1 overflow-hidden bg-gradient-to-br ${TONES[tone]}`}>
      {emoji && <span aria-hidden className="absolute -bottom-2 -start-1 text-6xl opacity-25">{emoji}</span>}
      <div className="flex items-center gap-2 text-sm font-bold text-white/70">
        {icon}
        {label}
      </div>
      <div className="font-display text-5xl font-black text-accent drop-shadow">{children}</div>
      {sub && <div className="text-xs text-white/60">{sub}</div>}
    </div>
  );
}

export default async function Dashboard() {
  const t = await getT();
  const v = await requireManager();
  const viewer: Viewer = { accountId: v.account.id, isAdmin: v.isAdmin, childIds: v.account.childIds, activeChildId: v.activeChildId };
  const d = dashboardVM(v.state, viewer, new Date());
  if (!d.team) return <CreateTeamForm />;

  return (
    <div className="space-y-4">
      <section className="hero">
        <p className="text-sm text-white/70">{d.className ? `${d.className} · ` : ""}{d.round ? t.data(d.round.name) : t("مفيش جولة حالياً")}</p>
        {d.round && d.round.status === "open" && (
          <div className="mt-1 text-lg">
            <Countdown to={d.round.deadlineAt} />
            <p className="mt-1 text-sm text-white/60">{t("آخر موعد للتعديل:")} {formatCairo(d.round.deadlineAt, {}, t.locale)}</p>
          </div>
        )}
        {d.round && d.round.status !== "open" && <p className="mt-1 text-lg font-bold">{t("الجولة دي اتقفلت، النتايج على الطريق!")}</p>}
        {d.chip && <p className="mt-2 inline-block rounded-full bg-gold-400 px-3 py-1 text-sm font-black text-onaccent">{t("الشيب شغال:")} {t(CHIP_NAMES_AR[d.chip])}</p>}
      </section>

      <div className="grid grid-cols-2 gap-3">
        <Stat tone="pink" emoji="⚽" icon={<Target className="size-4" />} label={d.latestRoundName ? t("نقاط {name}", { name: t.data(d.latestRoundName) }) : t("نقاط الجولة")} sub={d.provisional ? t("مؤقتة لحد ما الخادم يعتمدها") : undefined}>
          <AnimatedNumber value={d.roundPoints} />
        </Stat>
        <Stat tone="cyan" emoji="🏅" icon={<Medal className="size-4" />} label={t("نقاط الموسم")}>
          <AnimatedNumber value={d.seasonPoints} />
        </Stat>
        <Stat tone="orange" emoji="🏆" icon={<Trophy className="size-4" />} label={t("ترتيبك في الدوري")} sub={d.tied ? t("مشترك مع فريق تاني") : t("من {n} فرق", { n: d.teamsCount })}>
          {d.rank ?? "-"}
        </Stat>
        <Stat tone="lime" emoji="💰" icon={<Coins className="size-4" />} label={t("الميزانية المتبقية")} sub={t("{a} من {b} لاعبين", { a: d.squadCount, b: d.squadSize })}>
          {d.budgetRemaining}
        </Stat>
      </div>

      {d.squadCount < d.squadSize && (
        <Link href="/market" className="panel block border-gold-400/60 bg-gold-400/10 font-bold">
          {t("فريقك لسه ناقص: {a} من {b}. كمّله قبل الموعد النهائي علشان تدخل الجولة!", { a: d.squadCount, b: d.squadSize })}
        </Link>
      )}

      {d.challenge && (
        <section className="panel">
          <h2 className="mb-1 flex items-center gap-2 text-xl font-black text-accent">
            <CalendarDays className="size-5" /> {t("التحدي المنشور")}
          </h2>
          <p className="text-xl font-extrabold">{d.challenge.title}</p>
          <p className="mt-1 text-white/80">{d.challenge.instructions}</p>
          <p className="mt-2 text-sm text-white/60">
            {t.data(d.challenge.roundName)} - {t("بيحقق لحد {n} نقطة", { n: d.challenge.points })}
          </p>
        </section>
      )}

      <nav aria-label={t("الإجراءات الرئيسية")} className="grid gap-3">
        <Link href="/team" className="tile font-display flex min-h-20 items-center gap-4 rounded-[28px] border-2 border-white/30 bg-gradient-to-b from-pitch-500 to-pitch-700 px-5 text-2xl font-black text-pure">
          <span className="grid size-12 place-items-center rounded-2xl bg-white/25 text-3xl" aria-hidden>{"👕"}</span> {t("فريقي")}
        </Link>
        <Link href="/market" className="tile font-display flex min-h-20 items-center gap-4 rounded-[28px] border-2 border-white/30 bg-gradient-to-b from-candy-pink to-candy-violet px-5 text-2xl font-black text-pure">
          <span className="grid size-12 place-items-center rounded-2xl bg-white/25 text-3xl" aria-hidden>{"🛒"}</span> {t("سوق اللاعبين")}
        </Link>
        <Link href="/standings" className="tile font-display flex min-h-20 items-center gap-4 rounded-[28px] border-2 border-white/40 bg-gradient-to-b from-gold-200 to-gold-400 px-5 text-2xl font-black text-onaccent">
          <span className="grid size-12 place-items-center rounded-2xl bg-white/50 text-3xl" aria-hidden>{"🏆"}</span> {t("ترتيب الدوري")}
        </Link>
      </nav>
    </div>
  );
}
