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
    }));
  const classes = state.classes.map((k) => ({ id: k.id, name: k.name }));
  const teams = state.staffTeams.map((g) => ({ id: g.id, name: g.name, classIds: g.classIds }));
  return <AdminsClient rows={rows} classes={classes} teams={teams} />;
}
