"use client";

import Link from "next/link";
import * as React from "react";
import { addChildAction, addClassAction, createInviteAction, deleteClassAction, addGradeAction, deleteChildrenAction, deleteGradeAction, editChildAction, renameClassAction, renameGradeAction, setClassGradeAction, setAccountDisabledAction } from "@/app/actions/admin";
import { resetPasswordAction } from "@/app/actions/people";
import { CredentialsModal, type Credentials } from "@/components/admin/credentials-modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ActionButton, ErrorLine, useAction } from "@/components/ui/use-action";
import { useT } from "@/lib/i18n/client";
import { searchKey } from "@/lib/utils";

export interface ChildRow {
  id: string;
  code: string;
  name: string;
  classId: string | null;
  gradeId?: string | null;
  isServant: boolean;
  available: boolean;
  archived: boolean;
  hasTeam: boolean;
  teamName: string | null;
  account: { id: string; username: string; disabled: boolean } | null;
  inviteLive: boolean;
}
export interface GradeOpt {
  id: string;
  name: string;
  level: number;
}
export interface ClassOpt {
  id: string;
  name: string;
  gradeId?: string;
  kids?: number;
}

function GradeRow({ g, canEdit, grades }: { g: GradeOpt; canEdit: boolean; grades: GradeOpt[] }) {
  const t = useT();
  const act = useAction();
  const [name, setName] = React.useState(t.data(g.name));
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        act.run(() => renameGradeAction(g.id, name));
      }}
    >
      <div className="min-w-40 flex-1">
        <Label htmlFor={`grade-${g.id}`}>{t("اسم السنة")}</Label>
        <Input id={`grade-${g.id}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={30} disabled={!canEdit} />
      </div>
      <Button size="sm" variant="secondary" type="submit" disabled={!canEdit || act.pending || name.trim() === t.data(g.name)}>
        {t("حفظ")}
      </Button>
      {canEdit && grades.length > 1 && (
        <ActionButton size="sm" variant="ghost" confirmText={t("مسح السنة {name}؟", { name: t.data(g.name) })} action={() => deleteGradeAction(g.id)}>
          {t("مسح")}
        </ActionButton>
      )}
      <ErrorLine error={act.error} />
    </form>
  );
}

function ClassRename({ k, canEdit, grades }: { k: ClassOpt; canEdit: boolean; grades: GradeOpt[] }) {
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
      {grades.length > 1 && (
        <div className="w-36">
          <Label htmlFor={`cg-${k.id}`}>{t("السنة")}</Label>
          <Select id={`cg-${k.id}`} value={k.gradeId ?? ""} disabled={!canEdit} onChange={(e) => act.run(() => setClassGradeAction(k.id, e.target.value))}>
            {grades.map((g) => (
              <option key={g.id} value={g.id}>
                {t.data(g.name)}
              </option>
            ))}
          </Select>
        </div>
      )}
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

export function ChildrenClient({ rows, classes, grades = [], canEditClasses = true }: { rows: ChildRow[]; classes: ClassOpt[]; grades?: GradeOpt[]; canEditClasses?: boolean }) {
  const t = useT();
  const add = useAction();
  const inv = useAction();
  const reset = useAction();
  const edit = useAction();
  const addCls = useAction();
  const del = useAction();
  const [q, setQ] = React.useState("");
  const [fClass, setFClass] = React.useState("all");
  const [fLogin, setFLogin] = React.useState("all");
  const [fType, setFType] = React.useState("all");
  const [fArchived, setFArchived] = React.useState("active");
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const [delMsg, setDelMsg] = React.useState<string | null>(null);
  const [newClass, setNewClass] = React.useState("");
  const [newClassGrade, setNewClassGrade] = React.useState(grades[0]?.id ?? "");
  const [fGrade, setFGrade] = React.useState("all");
  const addGrade = useAction();
  const [newGrade, setNewGrade] = React.useState("");
  const [newLevel, setNewLevel] = React.useState(7);
  const [name, setName] = React.useState("");
  const [servant, setServant] = React.useState(false);
  const [classId, setClassId] = React.useState(classes[0]?.id ?? "");
  const [code, setCode] = React.useState<{ code: string; child: string } | null>(null);
  const [creds, setCreds] = React.useState<Credentials | null>(null);
  const shown = rows.filter((r) => {
    if (q.trim() && !searchKey(`${r.name} ${r.code}`).includes(searchKey(q))) return false;
    if (fGrade !== "all" && (r.isServant || r.gradeId !== fGrade)) return false;
    if (fClass !== "all" && (fClass === "none" ? !!r.classId || r.isServant : r.classId !== fClass)) return false;
    if (fLogin === "with" && !r.account) return false;
    if (fLogin === "without" && r.account) return false;
    if (fType === "kids" && r.isServant) return false;
    if (fType === "servants" && !r.isServant) return false;
    if (fArchived === "active" && r.archived) return false;
    if (fArchived === "archived" && !r.archived) return false;
    return true;
  });
  const pickedShown = shown.filter((r) => picked.has(r.id));
  const toggle = (id: string) =>
    setPicked((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const doDelete = (ids: string[], typed: boolean) => {
    if (ids.length === 0) return;
    if (typed) {
      const word = t("مسح");
      if (window.prompt(t("هتمسح {n} طفل. اكتب كلمة «{w}» للتأكيد.", { n: ids.length, w: word }))?.trim() !== word) return;
    } else if (!window.confirm(t("تمسح {n} طفل؟ مفيش رجوع.", { n: ids.length }))) return;
    setDelMsg(null);
    del.run(
      () => deleteChildrenAction(ids),
      (d) => {
        setPicked(new Set());
        setDelMsg(t("اتمسح {n}.", { n: d.deleted }) + (d.blocked.length ? " " + t("ما اتمسحوش ({n}): ", { n: d.blocked.length }) + d.blocked.map((b) => `${b.name} - ${t.msg(b.reason)}`).join("، ") : ""));
      },
    );
  };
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
      <ErrorLine error={inv.error ?? reset.error ?? edit.error ?? del.error} />
      <div className="panel space-y-3">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <Label htmlFor="f-q">{t("بحث بالاسم أو الكود")}</Label>
            <Input id="f-q" value={q} onChange={(e) => setQ(e.target.value)} data-testid="children-search" />
          </div>
          <div>
            <Label htmlFor="f-class">{t("الفصل")}</Label>
            <Select id="f-class" value={fClass} onChange={(e) => setFClass(e.target.value)}>
              <option value="all">{t("كل الفصول")}</option>
              {classes.map((k) => (
                <option key={k.id} value={k.id}>
                  {t.data(k.name)}
                </option>
              ))}
              <option value="none">{t("بدون فصل")}</option>
            </Select>
          </div>
          {grades.length > 1 && (
            <div>
              <Label htmlFor="f-grade">{t("السنة")}</Label>
              <Select id="f-grade" value={fGrade} onChange={(e) => setFGrade(e.target.value)}>
                <option value="all">{t("كل السنين")}</option>
                {grades.map((g) => (
                  <option key={g.id} value={g.id}>
                    {t.data(g.name)}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div>
            <Label htmlFor="f-login">{t("الدخول")}</Label>
            <Select id="f-login" value={fLogin} onChange={(e) => setFLogin(e.target.value)}>
              <option value="all">{t("الكل")}</option>
              <option value="with">{t("عنده حساب")}</option>
              <option value="without">{t("لسه ما فعّلش")}</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="f-arch">{t("الحالة")}</Label>
            <Select id="f-arch" value={fArchived} onChange={(e) => setFArchived(e.target.value)}>
              <option value="active">{t("النشطين")}</option>
              <option value="archived">{t("المؤرشفين")}</option>
              <option value="all">{t("الكل")}</option>
            </Select>
          </div>
          {canEditClasses && (
            <div>
              <Label htmlFor="f-type">{t("النوع")}</Label>
              <Select id="f-type" value={fType} onChange={(e) => setFType(e.target.value)}>
                <option value="all">{t("الكل")}</option>
                <option value="kids">{t("الأولاد")}</option>
                <option value="servants">{t("الخدام")}</option>
              </Select>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-white/70">{t("{n} من {m}", { n: shown.length, m: rows.length })}</span>
          <Button size="sm" variant="secondary" onClick={() => setPicked(pickedShown.length === shown.length ? new Set() : new Set(shown.map((r) => r.id)))}>
            {pickedShown.length === shown.length && shown.length > 0 ? t("إلغاء التحديد") : t("تحديد الكل")}
          </Button>
          <Button size="sm" variant="danger" disabled={del.pending || pickedShown.length === 0} onClick={() => doDelete(pickedShown.map((r) => r.id), pickedShown.length > 1)} data-testid="delete-selected">
            {t("مسح المحدد ({n})", { n: pickedShown.length })}
          </Button>
          <Button size="sm" variant="danger" disabled={del.pending || shown.length === 0} onClick={() => doDelete(shown.map((r) => r.id), true)} data-testid="delete-all">
            {t("مسح كل الظاهر ({n})", { n: shown.length })}
          </Button>
        </div>
        {delMsg && (
          <p role="status" className="text-sm font-bold">
            {delMsg}
          </p>
        )}
        <p className="text-xs text-white/60">{t("المسح بيرفض أي طفل ليه حضور أو نقط أو مكانه في تشكيلة. دول اعمل لهم أرشفة، أو صفّر المسابقة الأول.")}</p>
      </div>
      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[56rem]" data-testid="children-table">
          <thead>
            <tr>
              <th className="th w-10" aria-label={t("تحديد")} />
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
            {shown.map((r) => (
              <tr key={r.id} className="border-t border-white/10" data-row={r.name}>
                <td className="td">
                  <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`${t("تحديد")} ${r.name}`} />
                </td>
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
                    <Link href={`/admin/children/${r.id}`} className="pill bg-white/10" data-testid={`rename-${r.name}`}>
                      {t("تغيير الاسم")}
                    </Link>
                    {!r.account && (
                      <Button size="sm" variant="primary" disabled={inv.pending} data-testid={`invite-${r.name}`} onClick={() => inv.run(() => createInviteAction(r.id), (d) => setCode({ code: d.code, child: r.name }))}>
                        {t("كود دعوة")}
                      </Button>
                    )}
                    <Button size="sm" variant="danger" disabled={del.pending} onClick={() => doDelete([r.id], false)} data-testid={`delete-${r.name}`}>
                      {t("مسح")}
                    </Button>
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

      <section className="panel space-y-3" aria-label={t("السنوات الدراسية")}>
        <h2 className="text-lg font-black">{t("السنوات الدراسية")}</h2>
        <p className="text-sm text-white/70">{t("أولاد السنة الواحدة بيشوفوا بعض في السوق والترتيب، ومبيشوفوش أولاد السنة التانية. كل فصل تابع لسنة.")}</p>
        {grades.map((g) => (
          <GradeRow key={g.id} g={g} canEdit={canEditClasses} grades={grades} />
        ))}
        {canEditClasses && (
          <form
            className="flex flex-wrap items-end gap-2 border-t border-white/10 pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              addGrade.run(() => addGradeAction({ name: newGrade, level: newLevel }), () => setNewGrade(""));
            }}
          >
            <div className="min-w-40 flex-1">
              <Label htmlFor="new-grade">{t("سنة جديدة")}</Label>
              <Input id="new-grade" value={newGrade} onChange={(e) => setNewGrade(e.target.value)} maxLength={30} required />
            </div>
            <div className="w-24">
              <Label htmlFor="new-grade-level">{t("رقمها")}</Label>
              <Input id="new-grade-level" type="number" min={1} max={12} value={newLevel} onChange={(e) => setNewLevel(Number(e.target.value))} />
            </div>
            <Button size="sm" type="submit" disabled={addGrade.pending}>
              {t("أضف السنة")}
            </Button>
            <ErrorLine error={addGrade.error} />
          </form>
        )}
      </section>

      <section className="panel space-y-3" aria-label={t("الفصول")}>
        <h2 className="text-lg font-black">{t("الفصول")}</h2>
        {classes.map((k) => (
          <ClassRename key={k.id} k={k} canEdit={canEditClasses} grades={grades} />
        ))}
        {canEditClasses && (
          <form
            className="flex flex-wrap items-end gap-2 border-t border-white/10 pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              addCls.run(() => addClassAction(newClass, newClassGrade || null), () => setNewClass(""));
            }}
          >
            <div className="min-w-40 flex-1">
              <Label htmlFor="new-class">{t("فصل جديد")}</Label>
              <Input id="new-class" value={newClass} onChange={(e) => setNewClass(e.target.value)} maxLength={30} placeholder={t("مثلاً: فصل مارجرجس")} required />
            </div>
            {grades.length > 1 && (
              <div className="w-36">
                <Label htmlFor="new-class-grade">{t("السنة")}</Label>
                <Select id="new-class-grade" value={newClassGrade} onChange={(e) => setNewClassGrade(e.target.value)}>
                  {grades.map((g) => (
                    <option key={g.id} value={g.id}>
                      {t.data(g.name)}
                    </option>
                  ))}
                </Select>
              </div>
            )}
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
