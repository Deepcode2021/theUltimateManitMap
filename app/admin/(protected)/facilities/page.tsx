import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { EntityManagerClient } from "@/features/admin/EntityManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminFacilitiesPage() {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return null;

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);

  return (
    <EntityManagerClient
      kind="facility"
      title="Facilities & POIs Manager"
      subtitle="Manage campus services, banks/ATMs, canteens, sports facilities, and coordinate links."
      profile={auth.session.profile}
      settings={snapshot.settings}
      buildings={snapshot.buildings}
      facilities={snapshot.facilities}
    />
  );
}
