import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { BuildingManagerClient } from "@/features/admin/BuildingManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminBuildingsPage() {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return null;

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);

  return (
    <BuildingManagerClient
      profile={auth.session.profile}
      settings={snapshot.settings}
      buildings={snapshot.buildings}
      departments={snapshot.departments}
      hostels={snapshot.hostels}
      floors={snapshot.floors}
      rooms={snapshot.rooms}
      facilities={snapshot.facilities}
    />
  );
}
