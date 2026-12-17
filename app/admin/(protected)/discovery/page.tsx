import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import { DiscoveryClient } from "@/features/admin/DiscoveryClient";

export const dynamic = "force-dynamic";

export default async function AdminDiscoveryPage() {
  const auth = await requireAdminApiAuth("view_discovery");
  if (!auth.ok) return null;

  const repo = new SupabaseCampusRepo();
  const [snapshot, discovery] = await Promise.all([
    repo.fetchFullAdminSnapshot(auth.session.profile),
    repo.fetchDiscoveryData(auth.session.profile),
  ]);

  const previewGeometries = snapshot.outdoorGeometries.filter(
    (g) => !g.archived_at && g.entity_type !== "road" && g.entity_type !== "path"
  );

  return (
    <DiscoveryClient
      profile={auth.session.profile}
      settings={snapshot.settings}
      migrationRequired={discovery.migrationRequired}
      migrationNotice={discovery.notice ?? null}
      sources={discovery.sources}
      candidates={discovery.candidates}
      buildings={snapshot.buildings}
      departments={snapshot.departments}
      hostels={snapshot.hostels}
      facilities={snapshot.facilities}
      floors={snapshot.floors}
      rooms={snapshot.rooms}
      entrances={snapshot.entrances}
      outdoorGeometries={previewGeometries}
    />
  );
}
