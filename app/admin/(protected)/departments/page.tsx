import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { EntityManagerClient } from "@/features/admin/EntityManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminDepartmentsPage() {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return null;

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);

  return (
    <EntityManagerClient
      kind="department"
      title="Department & Centre Manager"
      subtitle="Link academic departments, research centres, and hosted institutes to campus buildings."
      profile={auth.session.profile}
      settings={snapshot.settings}
      buildings={snapshot.buildings}
      departments={snapshot.departments}
    />
  );
}
