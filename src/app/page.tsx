import { redirect } from "next/navigation";
import { getViewer, redirectNoViewer } from "@/lib/auth/session";

export default async function Home() {
  const v = await getViewer();
  if (!v) return redirectNoViewer();
  redirect(v.isAdmin && !v.activeChildId ? "/admin" : "/dashboard");
}
