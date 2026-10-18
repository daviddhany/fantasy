"use client";

import Link from "next/link";
import * as React from "react";
import { addChildAction, addClassAction, createInviteAction, deleteClassAction, editChildAction, renameClassAction, setAccountDisabledAction } from "@/app/actions/admin";
import { resetPasswordAction } from "@/app/actions/people";
import { CredentialsModal, type Credentials } from "@/components/admin/credentials-modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ActionButton, ErrorLine, useAction } from "@/components/ui/use-action";
import { useT } from "@/lib/i18n/client";

export interface ChildRow {
  id: string;
  code: string;
  name: string;
  classId: string | null;
  isServant: boolean;
  available: boolean;
  archived: boolean;
  hasTeam: boolean;
  teamName: string | null;
  account: { id: string; username: string; disabled: boolean } | null;
  inviteLive: boolean;
}
export interface ClassOpt {
  id: string;
  name: string;
  kids?: number;
}

function ClassRename({ k, canEdit }: { k: ClassOpt; canEdit: boolean }) {
  const t = useT();
  const act = useAction();
  const [name, setName] = React.useState(t.data(k.name));
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        act.run(() => renameClassAction(k.id, name));
      }}
    >
      <div className="min-w-40 flex-1">
        <Label htmlFor={`cls-${k.id}`}>{t("اسم الفصل")}</Label>
        <Input id={`cls-${k.id}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={30} />
      </div>
      <Button size="sm" variant="secondary" type="submit" disabled={!canEdit || act.pending || name.trim() === t.data(k.name)}>
        {t("حفظ")}
      </Button>
      <span className="pb-3 text-sm text-white/70">{t("{n} طفل", { n: k.kids ?? 0 })}</span>
      {canEdit && (
        <ActionButton size="sm" variant="ghost" disabled={(k.kids ?? 0) > 0} confirmText={t("مسح الفصل {name}؟", { name: t.data(k.name) })} action={() => deleteClassAction(k.id)}>
          {t("مسح")}
        </ActionButton>
      )}
      <ErrorLine error={act.error} />
    </form>
  );
}

export function ChildrenClient({ rows, classes, canEditClasses = true }: { rows: ChildRow[]; classes: ClassOpt[]; canEditClasses?: boolean }) {
  const t = useT();
  const add = useAction();
  const inv = useAction();
  const reset = useAction();
  const edit = useAction();
  const addCls = useAction();
  const [newClass, setNewClass] = React.useState("");
  const [name, setName] = React.useState("");
  const [servant, setServant] = React.useState(false);
  const [classId, setClassId] = React.useState(classes[0]?.id ?? "");
  const [code, setCode] = React.useState<{ code: string; child: string } | null>(null);
  const [creds, setCreds] = React.useState<Credentials | null>(null);
  const className = (id: string | null) => (id ? t.data(classes.find((k) => k.id === id)?.name ?? "") : t("بدون فصل"));
  return (
    <div className="space-y-4">
      <form
        className="panel flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          add.run(
            () => addChildAction(name, classId || null, servant),
            () => setName(""),
          );
        }}
      >
        <div className="min-w-48 flex-1">
          <Label htmlFor="new-child">{t("إضافة طفل (اسم العرض فقط)")}</Label>
          <Input id="new-child" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} placeholder={t("مثلاً: بيشوي")} required />
        </div>
        {canEditClasses && (
          <label className="flex min-h-12 items-center gap-2 text-sm">
            <input type="checkbox" checked={servant} onChange={(e) => setServant(e.target.checked)} data-testid="new-child-servant" />
            {t("خادم (فريق الخدام)")}
          </label>
        )}
        <div className={servant ? "hidden" : "w-44"}>
          <Label htmlFor="new-child-class">{t("الفصل")}</Label>
          <Select id="new-child-class" value={classId} onChange={(e) => setClassId(e.target.value)}>
            <option value="">{t("بدون فصل")}</option>
            {classes.map((k) => (
              <option key={k.id} value={k.id}>
                {t.data(k.name)}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit" disabled={add.pending}>
          {t("إضافة")}
        </Button>
        <ErrorLine error={add.error} />
      </form>
      {canEditClasses && <p className="text-sm text-white/70">{t("الخدام كروت لاعبين. فيه فريق واحد بس للخدام: اديّ كود الدعوة للخادم المسؤول عنه بس.")}</p>}
      <ErrorLine error={inv.error ?? reset.error ?? edit.error} />
      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[56rem]" data-testid="children-table">
          <thead>
            <tr>
              <th className="th">{t("الكود")}</th>
              <th className="th">{t("الاسم")}</th>
              <th className="th">{t("الفصل")}</th>
              <th className="th">{t("الفريق")}</th>
              <th className="th">{t("متاح للشراء")}</th>
              <th className="th">{t("الدخول")}</th>
              <th className="th">{t("إجراءات")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-white/10" data-row={r.name}>
                <td className="td font-mono text-xs" dir="ltr">
                  {r.code}
                </td>
                <td className="td font-bold">
                  <Link href={`/admin/children/${r.id}`} className="underline decoration-dotted underline-offset-4" data-testid={`child-link-${r.name}`}>
                    {r.name}
                  </Link>
                  {r.isServant && <span className="ms-2 rounded-full bg-white/10 px-2 py-0.5 text-xs">{t("خادم")}</span>}
                  {r.archived && <span className="ms-2 text-xs text-white/50">{t("(مؤرشف)")}</span>}
                </td>
                <td className="td">
                  {r.isServant ? (
                    <span className="text-white/60">-</span>
                  ) : (
                  <Select
                    aria-label={`${t("الفصل")} - ${r.name}`}
                    className="min-h-10 w-36 !px-2 text-sm"
                    value={r.classId ?? ""}
                    onChange={(e) => edit.run(() => editChildAction({ childId: r.id, classId: e.target.value || null }))}
                  >
                    <option value="">{t("بدون فصل")}</option>
                    {classes.map((k) => (
                      <option key={k.id} value={k.id}>
                        {t.data(k.name)}
                      </option>
                    ))}
                  </Select>
                  )}
                </td>
                <td className="td">{r.teamName ?? "-"}</td>
                <td className="td">
                  <ActionButton size="sm" variant={r.available ? "green" : "secondary"} action={() => editChildAction({ childId: r.id, available: !r.available })}>
                    {r.available ? t("متاح") : t("غير متاح")}
                  </ActionButton>
                </td>
                <td className="td">
                  {r.account ? (
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <span dir="ltr" className="font-mono text-xs">
                        {r.account.username}
                      </span>
                      <ActionButton size="sm" variant="secondary" action={() => setAccountDisabledAction(r.account!.id, !r.account!.disabled)}>
                        {r.account.disabled ? t("تفعيل") : t("إيقاف")}
                      </ActionButton>
                      <Button size="sm" variant="secondary" disabled={reset.pending} data-testid={`reset-${r.name}`} onClick={() => reset.run(() => resetPasswordAction(r.account!.id), (d) => setCreds(d))}>
                        {t("تصفير كلمة السر")}
                      </Button>
                    </span>
                  ) : (
                    <span className="text-white/60">{r.inviteLive ? t("دعوة مفتوحة") : t("لسه ما فعّلش")}</span>
                  )}
                </td>
                <td className="td">
                  <span className="inline-flex flex-wrap gap-2">
                    {!r.account && (
                      <Button size="sm" variant="primary" disabled={inv.pending} data-testid={`invite-${r.name}`} onClick={() => inv.run(() => createInviteAction(r.id), (d) => setCode({ code: d.code, child: r.name }))}>
                        {t("كود دعوة")}
                      </Button>
                    )}
                    <ActionButton size="sm" variant="ghost" confirmText={r.archived ? undefined : t("أرشفة {name}؟ مش هيظهر في السوق.", { name: r.name })} action={() => editChildAction({ childId: r.id, archived: !r.archived })}>
                      {r.archived ? t("استرجاع") : t("أرشفة")}
                    </ActionButton>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="panel space-y-3" aria-label={t("الفصول")}>
        <h2 className="text-lg font-black">{t("الفصول")}</h2>
        {classes.map((k) => (
          <ClassRename key={k.id} k={k} canEdit={canEditClasses} />
        ))}
        {canEditClasses && (
          <form
            className="flex flex-wrap items-end gap-2 border-t border-white/10 pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              addCls.run(() => addClassAction(newClass), () => setNewClass(""));
            }}
          >
            <div className="min-w-40 flex-1">
              <Label htmlFor="new-class">{t("فصل جديد")}</Label>
              <Input id="new-class" value={newClass} onChange={(e) => setNewClass(e.target.value)} maxLength={30} placeholder={t("مثلاً: فصل مارجرجس")} required />
            </div>
            <Button size="sm" type="submit" disabled={addCls.pending} data-testid="add-class">
              {t("أضف الفصل")}
            </Button>
            <ErrorLine error={addCls.error} />
          </form>
        )}
      </section>

      <Modal open={!!code} onClose={() => setCode(null)} title={t("كود دعوة {name}", { name: code?.child ?? "" })}>
        {code && (
          <div className="space-y-3">
            <p className="text-sm text-white/80">{t("اديه لولي الأمر أو الطفل بنفسك. الكود يُستخدم مرة واحدة وصالح 7 أيام، ومش هيظهر تاني.")}</p>
            <p dir="ltr" className="rounded-2xl bg-navy-900 p-4 text-center font-mono text-3xl font-black tracking-widest text-accent" data-testid="invite-code">
              {code.code}
            </p>
            <Button className="w-full" variant="secondary" onClick={() => navigator.clipboard?.writeText(code.code)}>
              {t("انسخ الكود")}
            </Button>
          </div>
        )}
      </Modal>
      <CredentialsModal creds={creds} onClose={() => setCreds(null)} />
    </div>
  );
}
