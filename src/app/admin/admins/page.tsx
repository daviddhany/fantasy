import { AdminsClient } from "@/components/admin/admins-client";
import { requireSuperAdmin } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AdminsPage() {
  const { state } = await requireSuperAdmin();
  const rows = state.accounts
    .filter((a) => a.role !== "guardian")
    .map((a) => ({
      id: a.id,
      username: a.username,
      role: a.role as "superadmin" | "admin",
      disabled: a.disabled,
      staffTeamId: a.staffTeamId ?? null,
      classIds: a.classIds ?? [],
      gradeIds: a.gradeIds ?? [],
    }));
  const classes = state.classes.map((k) => ({ id: k.id, name: k.name }));
  const teams = state.staffTeams.map((g) => ({ id: g.id, name: g.name, classIds: g.classIds, gradeIds: g.gradeIds ?? [] }));
  const grades = state.grades.map((g) => ({ id: g.id, name: g.name }));
  return <AdminsClient rows={rows} classes={classes} teams={teams} grades={grades} />;
}
