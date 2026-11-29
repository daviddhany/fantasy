import { redirect } from "next/navigation";
import { getSessionAccountId } from "@/lib/auth/session";
import { getT } from "@/lib/i18n/server";
import { store } from "@/lib/store";
import { ChooseClient } from "./choose-client";

export const dynamic = "force-dynamic";

/** After sign-in, an account that belongs to more than one competition (the super admin) picks where to work. */
export default async function ChoosePage() {
  const t = await getT();
  const id = await getSessionAccountId();
  if (!id) redirect("/login");
  const mine = await store.leaguesFor({ id });
  if (!mine.length) redirect("/login");
  const all = await store.listLeagues();
  const first = await store.read(mine[0]);
  const superAdmin = first.accounts.find((a) => a.id === id)?.role === "superadmin";
  if (mine.length === 1 && !superAdmin) redirect("/");
  const leagues = all.filter((l) => mine.includes(l.id));
  return (
    <main id="main" className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-4 py-10">
      <div className="text-center">
        <h1 className="font-display text-3xl font-black text-accent">{t("اختار المسابقة")}</h1>
        <p className="mt-2 text-white/70">{t("كل مسابقة ليها ولادها وجولاتها ونقطها وشكل كارتها لوحدها.")}</p>
      </div>
      <ChooseClient leagues={leagues} canCreate={superAdmin} />
    </main>
  );
}
