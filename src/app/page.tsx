import { redirect } from "next/navigation";
import { getViewer } from "@/lib/auth/session";

export default async function Home() {
  const v = await getViewer();
  if (!v) redirect("/login");
  redirect(v.isAdmin && !v.activeChildId ? "/admin" : "/dashboard");
}
