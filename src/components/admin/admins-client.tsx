"use client";

import * as React from "react";
import {
  assignAdminAction,
  createAdminAction,
  createStaffTeamAction,
  deleteAdminAction,
  deleteStaffTeamAction,
  resetPasswordAction,
  setAdminDisabledAction,
  updateStaffTeamAction,
} from "@/app/actions/people";
import { CredentialsModal, type Credentials } from "@/components/admin/credentials-modal";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/input";
import { ActionButton, ErrorLine, useAction } from "@/components/ui/use-action";
import { useT } from "@/lib/i18n/client";

export interface AdminRow {
  id: string;
  username: string;
  role: "superadmin" | "admin";
  disabled: boolean;
  staffTeamId: string | null;
  classIds: string[];
  gradeIds: string[];
}
export interface ClassItem {
  id: string;
  name: string;
}
export interface TeamItem {
  id: string;
  name: string;
  classIds: string[];
  gradeIds: string[];
}
export interface GradeItem {
  id: string;
  name: string;
}

function ClassChecks({ classes, value, onChange, idp }: { classes: ClassItem[]; value: string[]; onChange: (v: string[]) => void; idp: string }) {
  const t = useT();
  return (
    <div className="flex flex-wrap gap-3">
      {classes.map((k) => (
        <label key={k.id} className="inline-flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            id={`${idp}-${k.id}`}
            checked={value.includes(k.id)}
            onChange={(e) => onChange(e.target.checked ? [...value, k.id] : value.filter((x) => x !== k.id))}
          />
          {t.data(k.name)}
        </label>
      ))}
    </div>
  );
}

function GradeChecks({ grades, value, onChange, idp }: { grades: GradeItem[]; value: string[]; onChange: (v: string[]) => void; idp: string }) {
  const t = useT();
  if (grades.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-xs font-bold text-white/70">{t("سنة كاملة:")}</span>
      {grades.map((g) => (
        <label key={g.id} className="inline-flex items-center gap-2 text-sm font-bold">
          <input type="checkbox" id={`${idp}-${g.id}`} checked={value.includes(g.id)} onChange={(e) => onChange(e.target.checked ? [...value, g.id] : value.filter((x) => x !== g.id))} />
          {t.data(g.name)}
        </label>
      ))}
    </div>
  );
}

function TeamRow({ team, classes, grades }: { team: TeamItem; classes: ClassItem[]; grades: GradeItem[] }) {
  const t = useT();
  const act = useAction();
  const [name, setName] = React.useState(team.name);
  const [ids, setIds] = React.useState(team.classIds);
  const [gids, setGids] = React.useState(team.gradeIds);
  const dirty = name.trim() !== team.name || [...ids].sort().join() !== [...team.classIds].sort().join() || [...gids].sort().join() !== [...team.gradeIds].sort().join();
  return (
    <div className="space-y-2 border-t border-white/10 pt-3" data-team={team.name}>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-40 flex-1">
          <Label htmlFor={`team-${team.id}`}>{t("اسم المجموعة")}</Label>
          <Input id={`team-${team.id}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} />
        </div>
        <Button size="sm" variant="secondary" disabled={!dirty || act.pending} onClick={() => act.run(() => updateStaffTeamAction({ teamId: team.id, name, classIds: ids, gradeIds: gids }))}>
          {t("حفظ")}
        </Button>
        <ActionButton size="sm" variant="ghost" confirmText={t("مسح المجموعة {name}؟", { name: team.name })} action={() => deleteStaffTeamAction(team.id)}>
          {t("مسح")}
        </ActionButton>
      </div>
      <GradeChecks grades={grades} value={gids} onChange={setGids} idp={`teamg-${team.id}`} />
      <ClassChecks classes={classes} value={ids} onChange={setIds} idp={`team-${team.id}`} />
      <ErrorLine error={act.error} />
    </div>
  );
}

function Assignment({ row, classes, teams, grades }: { row: AdminRow; classes: ClassItem[]; teams: TeamItem[]; grades: GradeItem[] }) {
  const t = useT();
  const act = useAction();
  const [teamId, setTeamId] = React.useState(row.staffTeamId ?? "");
  const [ids, setIds] = React.useState(row.classIds);
  const [gids, setGids] = React.useState(row.gradeIds);
  const dirty = teamId !== (row.staffTeamId ?? "") || [...ids].sort().join() !== [...row.classIds].sort().join() || [...gids].sort().join() !== [...row.gradeIds].sort().join();
  return (
    <div className="space-y-2">
      <Select aria-label={`${t("مجموعة الخدام")} - ${row.username}`} className="min-h-10 w-44 !px-2 text-sm" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
        <option value="">{t("بدون مجموعة")}</option>
        {teams.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </Select>
      <GradeChecks grades={grades} value={gids} onChange={setGids} idp={`asg-${row.id}`} />
      <ClassChecks classes={classes} value={ids} onChange={setIds} idp={`as-${row.id}`} />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" disabled={!dirty || act.pending} onClick={() => act.run(() => assignAdminAction({ accountId: row.id, staffTeamId: teamId || null, classIds: ids, gradeIds: gids }))}>
          {t("حفظ المسؤولية")}
        </Button>
        {!teamId && ids.length === 0 && gids.length === 0 && <span className="text-xs text-white/60">{t("مسؤول عن كل الفصول")}</span>}
      </div>
      <ErrorLine error={act.error} />
    </div>
  );
}

export function AdminsClient({ rows, classes, teams, grades }: { rows: AdminRow[]; classes: ClassItem[]; teams: TeamItem[]; grades: GradeItem[] }) {
  const t = useT();
  const create = useAction();
  const reset = useAction();
  const addTeam = useAction();
  const [username, setUsername] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [newTeamId, setNewTeamId] = React.useState("");
  const [newClassIds, setNewClassIds] = React.useState<string[]>([]);
  const [newGradeIds, setNewGradeIds] = React.useState<string[]>([]);
  const [teamGrades, setTeamGrades] = React.useState<string[]>([]);
  const [teamName, setTeamName] = React.useState("");
  const [teamClasses, setTeamClasses] = React.useState<string[]>([]);
  const [creds, setCreds] = React.useState<Credentials | null>(null);
  return (
    <div className="space-y-4">
      <form
        className="panel space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          create.run(
            () => createAdminAction({ username, password: password || undefined, staffTeamId: newTeamId || null, classIds: newClassIds, gradeIds: newGradeIds }),
            (d) => {
              setCreds(d);
              setUsername("");
              setPassword("");
              setNewTeamId("");
              setNewClassIds([]);
              setNewGradeIds([]);
            },
          );
        }}
      >
        <h2 className="text-xl font-black text-accent">{t("إضافة مشرف")}</h2>
        <p className="text-sm text-white/70">{t("المشرف بيدخل الإدارة ويسجل الحضور ويعدّل الأولاد. لو سبت كلمة السر فاضية بنعمل واحدة عشوائية.")}</p>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <Label htmlFor="adm-user">{t("اسم المستخدم أو الإيميل")}</Label>
            <Input id="adm-user" value={username} onChange={(e) => setUsername(e.target.value)} dir="ltr" autoCapitalize="none" required />
          </div>
          <div>
            <Label htmlFor="adm-pass">{t("كلمة السر (اختياري)")}</Label>
            <Input id="adm-pass" value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" autoComplete="off" />
          </div>
          <div>
            <Label htmlFor="adm-team">{t("مجموعة الخدام")}</Label>
            <Select id="adm-team" value={newTeamId} onChange={(e) => setNewTeamId(e.target.value)}>
              <option value="">{t("بدون مجموعة")}</option>
              {teams.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Label>{t("الفصول المسؤول عنها")}</Label>
            <GradeChecks grades={grades} value={newGradeIds} onChange={setNewGradeIds} idp="adm-new-g" />
            <ClassChecks classes={classes} value={newClassIds} onChange={setNewClassIds} idp="adm-new" />
            <p className="mt-1 text-xs text-white/60">{t("لو ما اخترتش مجموعة ولا فصل، المشرف مسؤول عن كل الفصول.")}</p>
          </div>
        </div>
        <ErrorLine error={create.error} />
        <Button type="submit" disabled={create.pending}>
          {t("إضافة")}
        </Button>
      </form>

      <section className="panel space-y-3" aria-label={t("مجموعات الخدام")}>
        <h2 className="text-xl font-black text-accent">{t("مجموعات الخدام")}</h2>
        <p className="text-sm text-white/70">{t("المجموعة بتجمع كذا خادم على فصل أو أكتر. كل خادم فيها بيشوف ويسجّل لأولاد الفصول دي بس.")}</p>
        {teams.map((g) => (
          <TeamRow key={g.id} team={g} classes={classes} grades={grades} />
        ))}
        <form
          className="space-y-2 border-t border-white/10 pt-3"
          onSubmit={(e) => {
            e.preventDefault();
            addTeam.run(
              () => createStaffTeamAction({ name: teamName, classIds: teamClasses, gradeIds: teamGrades }),
              () => {
                setTeamName("");
                setTeamClasses([]);
                setTeamGrades([]);
              },
            );
          }}
        >
          <Label htmlFor="new-team">{t("مجموعة جديدة")}</Label>
          <div className="flex flex-wrap items-end gap-2">
            <Input id="new-team" className="min-w-40 flex-1" value={teamName} onChange={(e) => setTeamName(e.target.value)} maxLength={40} required />
            <Button type="submit" size="sm" disabled={addTeam.pending} data-testid="add-team">
              {t("أضف المجموعة")}
            </Button>
          </div>
          <GradeChecks grades={grades} value={teamGrades} onChange={setTeamGrades} idp="new-team-grade" />
          <ClassChecks classes={classes} value={teamClasses} onChange={setTeamClasses} idp="new-team-cls" />
          <ErrorLine error={addTeam.error} />
        </form>
      </section>

      <ErrorLine error={reset.error} />
      <div className="panel overflow-x-auto">
        <table className="w-full min-w-[38rem]" data-testid="admins-table">
          <thead>
            <tr>
              <th className="th">{t("المشرف")}</th>
              <th className="th">{t("الدور")}</th>
              <th className="th">{t("المسؤولية")}</th>
              <th className="th">{t("إجراءات")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-white/10 align-top">
                <td className="td font-bold" dir="ltr">
                  {r.username}
                  {r.disabled && <span className="ms-2 text-xs text-white/50">{t("(موقوف)")}</span>}
                </td>
                <td className="td">{r.role === "superadmin" ? t("المشرف العام") : t("مشرف")}</td>
                <td className="td">{r.role === "admin" ? <Assignment key={`${r.staffTeamId}-${r.classIds.join()}-${r.gradeIds.join()}`} row={r} classes={classes} teams={teams} grades={grades} /> : <span className="text-white/50">{t("كل الفصول")}</span>}</td>
                <td className="td">
                  {r.role === "admin" ? (
                    <span className="inline-flex flex-wrap gap-2">
                      <ActionButton size="sm" variant="secondary" action={() => setAdminDisabledAction(r.id, !r.disabled)}>
                        {r.disabled ? t("تفعيل") : t("إيقاف")}
                      </ActionButton>
                      <Button size="sm" variant="secondary" disabled={reset.pending} onClick={() => reset.run(() => resetPasswordAction(r.id), (d) => setCreds(d))}>
                        {t("تصفير كلمة السر")}
                      </Button>
                      <ActionButton size="sm" variant="danger" confirmText={t("مسح المشرف {name} نهائياً؟ مش هيقدر يدخل تاني.", { name: r.username })} action={() => deleteAdminAction(r.id)}>
                        {t("مسح")}
                      </ActionButton>
                    </span>
                  ) : (
                    <span className="text-white/50">-</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <CredentialsModal creds={creds} onClose={() => setCreds(null)} />
    </div>
  );
}
