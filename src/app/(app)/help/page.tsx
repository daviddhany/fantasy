import { getT } from "@/lib/i18n/server";
import { requireViewer } from "@/lib/auth/session";
import { CHIP_NAMES_AR } from "@/lib/domain/settings";

export const dynamic = "force-dynamic";

function Rule({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="panel space-y-2">
      <h2 className="text-xl font-black text-accent">{title}</h2>
      {children}
    </section>
  );
}

function Ex({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <p className="rounded-2xl bg-navy-900/80 p-3 text-sm leading-7">
      <b className="text-success">{label} </b>
      {children}
    </p>
  );
}

export default async function Help() {
  const t = await getT();
  const { state } = await requireViewer();
  const s = state.season;
  const spent = s.squadSize * s.playerPrice;
  const ex = t("مثال:");
  const chip = (c: keyof typeof CHIP_NAMES_AR) => t(CHIP_NAMES_AR[c]);
  return (
    <div className="space-y-4 leading-8">
      <h1 className="text-2xl font-black text-accent">{t("القواعد ببساطة")}</h1>

      <Rule title={t("1. تبني فريقك")}>
        <p>
          {t("فريقك فيه {size} أصحاب: {starters} أساسيين و{subs} على الدكة. ميزانيتك {budget} وكل لاعب سعره {price}. ممنوع تكرر نفس اللاعب في فريقك، لكن اللاعب نفسه ممكن يكون في فرق تانية.", {
            size: s.squadSize,
            starters: s.starters,
            subs: s.subs,
            budget: s.budget,
            price: s.playerPrice,
          })}
        </p>
        <Ex label={ex}>{t("{n} لاعبين × {price} = {spent}. فاضلك {left} من الميزانية.", { n: s.squadSize, price: s.playerPrice, spent, left: s.budget - spent })}</Ex>
        {s.priceStep > 0 && (
          <>
            <p>{t("سعر اللاعب بيزيد شوية كل ما نقاطه تزيد: +1 كل {step} نقطة، لحد +{max}. السعر بيتحدّث لما الخادم يعتمد الجولة. لما تبيع لاعب بتاخد سعره النهاردة، فلو سعره زاد إنت بتكسب!", { step: s.priceStep, max: s.maxPriceBonus })}</p>
            <Ex label={ex}>{t("اشتريت لاعب بـ {a} وسعره بقى {b}: لو بعته بتاخد {b}، يعني كسبت {c}.", { a: s.playerPrice, b: s.playerPrice + 1, c: 1 })}</Ex>
          </>
        )}
        {s.classLeagues && <p>{t("كل فصل ليه دوري لوحده: بتختار أصحابك من فصلك، والترتيب بيبقى بين فرق فصلك (وتقدر تشوف الترتيب العام).")}</p>}
      </Rule>

      <Rule title={t("2. الكروت زي بعض")}>
        <p>{t("كل الكروت ليها نفس التقييم ({overall}) ونفس الإحصائيات ونفس السعر. ده شكل بس، ومش تقييم لحد. اللي بيفرق هو نقاط الفانتازي اللي كل لاعب بيكسبها من مشاركته في الأنشطة.", { overall: state.cardTemplates.at(-1)?.overall ?? 0 })}</p>
      </Rule>

      <Rule title={t("3. التحويلات")}>
        <p>
          {t("التحويل = لاعب يدخل مكان لاعب يخرج. عندك {free} تحويل مجاني كل جولة، وتقدر تحفظ لحد {max}. أي تحويل زيادة بيخصم {penalty} نقط. أول تشكيلة ليك مجانية. تبديل الأساسي بالدكة وتغيير القائد مش بيتحسبوا تحويلات.", {
            free: s.freeTransfersPerRound,
            max: s.maxBankedTransfers,
            penalty: s.extraTransferPenalty,
          })}
        </p>
        <Ex label={ex}>{t("عملت 3 تحويلات وعندك 1 مجاني: 2 زيادة × {penalty} = خصم {total} نقط.", { penalty: s.extraTransferPenalty, total: 2 * s.extraTransferPenalty })}</Ex>
        <p className="text-sm text-white/80">{t("لو أكّدت تحويل وبعدين رجّعت اللاعب، التحويل الأول فضل متحسوب. فكّر قبل ما تأكّد!")}</p>
      </Rule>

      <Rule title={t("4. القائد (C) ونائبه (VC)")}>
        <p>{t("القائد لو شارك في الأنشطة بياخد نقطه مرتين (×2). لو القائد ماشاركش، النائب هو اللي بياخد المضاعفة. لو الاتنين ماشاركوش، مفيش مضاعفة. الصفر وحده مش معناه إن اللاعب ماشاركش. المضاعفة بتتحسب مرة واحدة بس.")}</p>
        <Ex label={ex}>{t("القائد جاب 5 نقط: بياخد 5 + 5 إضافية = 10 للفريق.")}</Ex>
        <Ex label={ex}>{t("القائد ماشاركش والنائب جاب 3: النائب هو اللي بيتضاعف، 3 + 3 = 6.")}</Ex>
        <p className="text-sm text-white/80">{t("مفيش تبديل أوتوماتيك من الدكة. اللي بينتقل هو المضاعفة بس.")}</p>
      </Rule>

      <Rule title={t("5. الشيبات (مرة واحدة في الموسم لكل شيب)")}>
        <ul className="list-disc space-y-2 ps-5">
          <li>
            <b>{chip("FH")} (FH):</b> {t("بدّل براحتك لجولة واحدة من غير خصم. بعد الجولة فريقك الأصلي بيرجع. لو لغيتها قبل الموعد، التغييرات المؤقتة بتتمسح.")}
          </li>
          <li>
            <b>{chip("WC")} (WC):</b> {t("بدّل براحتك من غير خصم، والتغييرات بتفضل دايمة.")}
          </li>
          <li>
            <b>{chip("TC")} (TC):</b> {t("القائد بياخد ×3 بدل ×2، ولو ماشاركش النائب بياخدها.")}
          </li>
          <li>
            <b>{chip("BB")} (BB):</b> {t("نقاط كل اللي على الدكة بتتضاف لفريقك.")}
          </li>
        </ul>
        <p className="text-sm">{t("شيب واحد في الجولة، وتقدر تغيّره أو تلغيه قبل الموعد النهائي. الشيب بيتحسب عليك لما الجولة تتقفل. الضربة الحرة والبطاقة الجامحة مبيستهلكوش تحويلاتك المحفوظة، ومبتكسبش تحويلات جديدة في جولتهم.")}</p>
        <Ex label={ex}>{t("القائد 5 والنائب 3 ومعاك القائد الثلاثي: القائد بياخد 5 × 3 = 15 (يعني 10 إضافية).")}</Ex>
      </Rule>

      <Rule title={t("6. إزاي بتتحسب نقاط الجولة؟")}>
        <p>{t("نقاط الأساسيين + مكافأة القائد + (نقاط الدكة لو دعم الدكة شغال) − خصم التحويلات.")}</p>
        <Ex label={ex}>{t("الأساسيين 24 + مكافأة القائد 6 − خصم 4 = 26 نقطة للجولة.")}</Ex>
        <p className="text-sm text-white/80">{t("النقاط بتفضل مؤقتة لحد ما الخادم يعتمد الجولة.")}</p>
      </Rule>

      <Rule title={t("7. المواعيد")}>
        <p>{t("كل جولة ليها موعد نهائي بتوقيت القاهرة. بعده فريقك بيتقفل وتتسجل نسخة منه للجولة. لو الفريق كان ناقص، مش بنكمّله لوحدنا، وبيدخل الجولة اللي بعدها لما تكمّله.")}</p>
      </Rule>

      <Rule title={t("8. خصوصيتك")}>
        <p>{t("الدوري خاص بينا بس. بنعرض مجاميع النقاط والتشكيلات بعد المواعيد النهائية. تفاصيل الحضور بيشوفها الخدام بس، ومفيش حد بيتقارن أو بيتحاسب. كل مشاركة بتفرق، والمهم تفرح وتتعلم. 💛")}</p>
      </Rule>
    </div>
  );
}
