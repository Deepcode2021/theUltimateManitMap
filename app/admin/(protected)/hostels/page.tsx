import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { EntityManagerClient } from "@/features/admin/EntityManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminHostelsPage() {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return null;

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);

  return (
    <EntityManagerClient
      kind="hostel"
      title="Hostel Manager"
      subtitle="Manage boys & girls hostels, building links, and room structure verification status."
      profile={auth.session.profile}
      settings={snapshot.settings}
      buildings={snapshot.buildings}
      hostels={snapshot.hostels}
    />
  );
}
