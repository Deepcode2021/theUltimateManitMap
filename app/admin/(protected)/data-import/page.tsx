import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { DataImportClient } from "@/features/admin/DataImportClient";

export const dynamic = "force-dynamic";

export default async function AdminDataImportPage() {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return null;

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);

  return (
    <DataImportClient
      profile={auth.session.profile}
      settings={snapshot.settings}
    />
  );
}
