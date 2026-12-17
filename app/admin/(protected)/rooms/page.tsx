import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { RoomManagerClient } from "@/features/admin/RoomManagerClient";

export const dynamic = "force-dynamic";

export default async function AdminRoomsPage({
  searchParams,
}: {
  searchParams?: Promise<{ buildingId?: string }>;
}) {
  const auth = await requireAdminApiAuth("view_admin");
  if (!auth.ok) return null;

  const sp = (await searchParams) ?? {};

  const repo = new SupabaseCampusRepo();
  const snapshot = await repo.fetchFullAdminSnapshot(auth.session.profile);

  return (
    <RoomManagerClient
      profile={auth.session.profile}
      settings={snapshot.settings}
      buildings={snapshot.buildings}
      floors={snapshot.floors}
      departments={snapshot.departments}
      rooms={snapshot.rooms}
      initialBuildingId={sp.buildingId}
    />
  );
}
