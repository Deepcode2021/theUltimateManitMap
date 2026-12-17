import { loadCampusAppData } from "@/lib/data-loader";
import { CampusMapWorkspace } from "@/features/workspace/CampusMapWorkspace";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const {
    dataset,
    osmMatches,
    osmSummary,
    campusPois,
    namedOsmBuildings,
    publishedIndoor,
  } = await loadCampusAppData();

  return (
    <CampusMapWorkspace
      dataset={dataset}
      osmMatches={osmMatches}
      osmSummary={osmSummary}
      campusPois={campusPois}
      namedOsmBuildings={namedOsmBuildings}
      publishedIndoor={publishedIndoor}
    />
  );
}
