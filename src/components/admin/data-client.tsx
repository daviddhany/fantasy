"use client";

import * as React from "react";
import { Download, FileSpreadsheet, RefreshCw, Upload } from "lucide-react";
import { clearSheetPasswordsAction, importExcelAction, saveSheetAction, syncSheetAction, type ImportSummary } from "@/app/actions/data";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { ErrorLine, useAction } from "@/components/ui/use-action";
import { useT } from "@/lib/i18n/client";

function Summary({ s }: { s: ImportSummary }) {
  const t = useT();
  const a = s.attendance;
  return (
    <div className="space-y-2 rounded-2xl bg-navy-900/70 p-3 text-sm" data-testid="import-summary">
      <p className="font-bold">{t("الأولاد: {a} جداد، {b} اتعدّلوا، {c} حسابات اتعملت.", { a: s.created, b: s.updated, c: s.accounts })}</p>
      {a && (
        <p>
          {t("الحضور: {a} اتسجل، {b} اتسترجع، {c} اتعدّل، {d} اتلغى.", { a: a.created, b: a.restored, c: a.updated, d: a.voided })}
          {a.skippedFinalized > 0 && " " + t("{n} علامة في جولات معتمدة اتجاهلت.", { n: a.skippedFinalized })}
          {a.skippedUpcoming > 0 && " " + t("{n} علامة في جولات لسه ما بدأتش اتجاهلت.", { n: a.skippedUpcoming })}
        </p>
      )}
      {s.problems.length > 0 && (
        <ul className="list-disc space-y-1 ps-5 text-warn">
          {s.problems.slice(0, 20).map((p, i) => (
            <li key={i}>
              {p.row ? `${t("صف {n}", { n: p.row })}: ` : ""}
              {t.msg(p.message)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function downloadBase64(b64: string, name: string) {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function DataClient({ sheetId, serviceEmail, syncedAt }: { sheetId: string | null; serviceEmail: string | null; syncedAt: string | null }) {
  const t = useT();
  const save = useAction();
  const sync = useAction();
  const clear = useAction();
  const imp = useAction();
  const [url, setUrl] = React.useState(sheetId ? `https://docs.google.com/spreadsheets/d/${sheetId}` : "");
  const [result, setResult] = React.useState<ImportSummary | null>(null);
  const [cleared, setCleared] = React.useState(false);
  return (
    <div className="space-y-5">
      <section className="panel space-y-3" aria-label={t("شيت جوجل")}>
        <h2 className="flex items-center gap-2 text-xl font-black text-accent">
          <FileSpreadsheet className="size-5" /> {t("شيت جوجل (لايف)")}
        </h2>
        <p className="text-sm text-white/80">{t("اربط شيت جوجل مرة واحدة، والخدام يكتبوا فيه الأولاد والحضور والتسميع. التطبيق بيقرا الشيت كل 10 دقايق (أو لما تدوس مزامنة) ويكتب فيه الترتيب والبيانات تاني، فمش محتاج تنزّل وترفع ملفات.")}</p>
        {serviceEmail ? (
          <p className="rounded-2xl bg-navy-900/70 p-3 text-sm">
            {t("اعمل Share للشيت مع الإيميل ده كـ Editor:")} <b dir="ltr" className="select-all break-all font-mono" data-testid="service-email">{serviceEmail}</b>
          </p>
        ) : (
          <p className="rounded-2xl bg-warn/15 p-3 text-sm font-bold text-warn">{t("ربط جوجل لسه مش متظبط على السيرفر (GOOGLE_SERVICE_ACCOUNT_JSON). كلم اللي مسؤول عن الاستضافة.")}</p>
        )}
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.run(() => saveSheetAction(url));
          }}
        >
          <div className="min-w-60 flex-1">
            <Label htmlFor="sheet-url">{t("رابط الشيت")}</Label>
            <Input id="sheet-url" value={url} onChange={(e) => setUrl(e.target.value)} dir="ltr" placeholder="https://docs.google.com/spreadsheets/d/..." />
          </div>
          <Button type="submit" variant="secondary" disabled={save.pending}>
            {t("حفظ الرابط")}
          </Button>
        </form>
        <ErrorLine error={save.error} />
        <div className="flex flex-wrap gap-2">
          <Button disabled={!sheetId || !serviceEmail || sync.pending} onClick={() => sync.run(() => syncSheetAction(), (d) => setResult(d))} data-testid="sync-now">
            <RefreshCw className="size-5" /> {sync.pending ? t("بنزامن...") : t("زامن دلوقتي")}
          </Button>
          <Button variant="secondary" disabled={!sheetId || !serviceEmail || clear.pending} onClick={() => clear.run(() => clearSheetPasswordsAction(), () => setCleared(true))}>
            {t("امسح كلمات السر من الشيت")}
          </Button>
        </div>
        <ErrorLine error={sync.error ?? clear.error} />
        {cleared && <p role="status" className="font-bold text-success">{t("اتمسحت كلمات السر من الشيت.")}</p>}
        <p className="text-xs text-white/60">{syncedAt ? t("آخر مزامنة: {when}", { when: new Date(syncedAt).toLocaleString(t.locale === "en" ? "en-GB" : "ar-EG", { timeZone: "Africa/Cairo" }) }) : t("لسه ما حصلتش مزامنة.")}</p>
        {result && !imp.pending && <Summary s={result} />}
      </section>

      <section className="panel space-y-3" aria-label={t("ملف إكسل")}>
        <h2 className="flex items-center gap-2 text-xl font-black text-accent">
          <Download className="size-5" /> {t("ملف إكسل")}
        </h2>
        <div className="flex flex-wrap gap-2">
          <a href="/api/export/workbook" className="pill min-h-11 bg-white/10 px-4" data-testid="download-workbook">
            <Download className="size-4" /> {t("نزّل ملف بكل البيانات")}
          </a>
          <a href="/api/export/template" className="pill min-h-11 bg-white/10 px-4">
            <Download className="size-4" /> {t("نزّل نموذج الأولاد الفاضي")}
          </a>
        </div>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            imp.run(() => importExcelAction(fd), (d) => {
              setResult(d);
              if (d.credentialsXlsx) downloadBase64(d.credentialsXlsx, "passwords.xlsx");
            });
          }}
        >
          <div>
            <Label htmlFor="xlsx-file">{t("ارفع ملف الأولاد (الاسم والفصل) أو ملف الحضور")}</Label>
            <input id="xlsx-file" name="file" type="file" accept=".xlsx" className="field py-3" required data-testid="xlsx-input" />
          </div>
          <Button type="submit" disabled={imp.pending} data-testid="xlsx-import">
            <Upload className="size-5" /> {imp.pending ? t("بنستورد...") : t("استورد")}
          </Button>
          <ErrorLine error={imp.error} />
        </form>
        <p className="text-xs text-white/60">{t("كل طفل جديد بياخد كود (A-001) واسم مستخدم وكلمة سر عشوائية. بيتنزّل ملف بكلمات السر مرة واحدة بس، وسلّمها للأولاد وامسحه.")}</p>
      </section>

      <section className="panel space-y-2 text-sm" aria-label={t("إزاي تكتب في الشيت")}>
        <h2 className="text-lg font-black">{t("إزاي تكتب في الشيت")}</h2>
        <ul className="list-disc space-y-1 ps-5 text-white/85">
          <li>{t("شيت \"الأولاد\": اكتب الاسم والفصل (A أو B أو C، أو اسم الفصل). سيب الكود فاضي للطفل الجديد.")}</li>
          <li>{t("شيت \"الحضور\": صف لكل طفل وعمود لكل موعد. اكتب ✓ للحضور، أو رقم لو النقاط مختلفة (مثلاً تسميع 7).")}</li>
          <li>{t("علشان تلغي حضور اكتب غ (أو - أو 0). الخانة الفاضية معناها \"مفيش تغيير\"، علشان اللي اتسجل من التطبيق ميضيعش.")}</li>
          <li>{t("الجولات المعتمدة مبتتغيرش من الشيت. التصحيح فيها بيتم من التطبيق بسبب مسجّل.")}</li>
        </ul>
      </section>
    </div>
  );
}
