import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { AdminMapEditor } from "@/features/admin/AdminMapEditor";

export const dynamic = "force-dynamic";

export default async function AdminMapPage({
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
    <AdminMapEditor
      profile={auth.session.profile}
      settings={snapshot.settings}
      buildings={snapshot.buildings}
      outdoorGeometries={snapshot.outdoorGeometries}
      entrances={snapshot.entrances}
      floors={snapshot.floors}
      initialBuildingId={sp.buildingId}
    />
  );
}
