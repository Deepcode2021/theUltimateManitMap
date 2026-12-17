import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { HistoryClient } from "@/features/admin/HistoryClient";

export const dynamic = "force-dynamic";

export default async function AdminHistoryPage() {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return null;

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);

  return (
    <HistoryClient
      profile={auth.session.profile}
      settings={snapshot.settings}
      auditLogs={snapshot.auditLogs}
      versions={snapshot.versions}
    />
  );
}
