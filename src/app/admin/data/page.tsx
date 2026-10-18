import { DataClient } from "@/components/admin/data-client";
import { requireFullAdmin } from "@/lib/auth/session";
import { serviceAccountEmail } from "@/lib/sheets/google";

export const dynamic = "force-dynamic";

export default async function DataPage() {
  const { state } = await requireFullAdmin();
  return <DataClient sheetId={state.season.sheetId} serviceEmail={serviceAccountEmail()} syncedAt={state.season.sheetSyncedAt} />;
}
