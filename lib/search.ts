import type {
  CampusDataset,
  OsmBuildingMapSelection,
  OsmPoiClientItem,
  SearchResultItem,
} from "./types";

export function buildSearchIndex(
  dataset: CampusDataset,
  campusPois: OsmPoiClientItem[],
  namedOsmBuildings: OsmBuildingMapSelection[]
): SearchResultItem[] {
  const items: SearchResultItem[] = [];

  for (const b of dataset.buildings) {
    const subParts = [b.building_id, b.category];
    if (b.alternate_names) subParts.push(b.alternate_names);
    if (!b.footprint_available) subParts.push("No OSM footprint");
    items.push({
      id: `bld:${b.building_id}`,
      kind: "building",
      title: b.name,
      subtitle: subParts.join(" · "),
      categoryLabel: b.category,
      badgeText:
        b.osm_match_status === "matched_osm_candidate"
          ? "OSM Footprint"
          : b.osm_match_status === "review_needed"
            ? "Match Review"
            : "Unmapped",
      hasMapLocation: Boolean(b.centroid),
      coordinates: b.centroid ?? undefined,
      osmId: b.osm_ids[0],
      buildingId: b.building_id,
    });
  }

  for (const d of dataset.departments) {
    const linked = d.building_id
      ? dataset.buildings.find((b) => b.building_id === d.building_id)
      : undefined;
    items.push({
      id: `dep:${d.department_id}`,
      kind: "department",
      title: d.name,
      subtitle: `${d.department_id} · ${d.type}${linked ? ` · ${linked.name}` : " · Building unresolved"}`,
      categoryLabel: d.type,
      badgeText: linked ? "Linked" : "Building Unresolved",
      hasMapLocation: Boolean(linked?.centroid),
      coordinates: linked?.centroid ?? undefined,
      osmId: linked?.osm_ids[0],
      buildingId: linked?.building_id,
      departmentId: d.department_id,
    });
  }

  for (const h of dataset.hostels) {
    const linked = h.building_id
      ? dataset.buildings.find((b) => b.building_id === h.building_id)
      : undefined;
    const label = h.official_name
      ? `Hostel ${h.hostel_number} — ${h.official_name}`
      : `Hostel ${h.hostel_number}`;
    items.push({
      id: `hst:${h.hostel_id}`,
      kind: "hostel",
      title: label,
      subtitle: `${h.hostel_id} · ${h.gender ?? "Unknown"} Hostel`,
      categoryLabel: "Hostel",
      badgeText: linked?.footprint_available ? "On Map" : "Unmapped",
      hasMapLocation: Boolean(linked?.centroid),
      coordinates: linked?.centroid ?? undefined,
      osmId: linked?.osm_ids[0],
      buildingId: linked?.building_id,
      hostelId: h.hostel_id,
    });
  }

  for (const f of dataset.facilities) {
    const linked = f.building_id
      ? dataset.buildings.find((b) => b.building_id === f.building_id)
      : undefined;
    items.push({
      id: `fac:${f.poi_id}`,
      kind: "facility",
      title: f.name,
      subtitle: `${f.poi_id} · ${f.type ?? "Facility"}${linked ? ` · ${linked.name}` : " · Location pending"}`,
      categoryLabel: f.type ?? "Facility",
      badgeText: linked?.footprint_available ? "Building Linked" : "Location Pending",
      hasMapLocation: Boolean(linked?.centroid),
      coordinates: linked?.centroid ?? undefined,
      osmId: linked?.osm_ids[0],
      buildingId: linked?.building_id,
      facilityId: f.poi_id,
    });
  }

  for (const rm of dataset.rooms) {
    const linked = rm.building_id
      ? dataset.buildings.find((b) => b.building_id === rm.building_id)
      : undefined;
    items.push({
      id: `rm:${rm.room_id}`,
      kind: "room",
      title: rm.room_name ? `${rm.room_number} — ${rm.room_name}` : `${rm.room_number}`,
      subtitle: `${rm.room_type ?? "Room"} · ${rm.building_as_sourced ?? "Building unknown"}${rm.floor ? ` · ${rm.floor}` : ""}`,
      categoryLabel: "Room",
      badgeText: rm.verification_status === "PARTIALLY_VERIFIED" ? "Partial" : "Unverified",
      hasMapLocation: Boolean(linked?.centroid),
      coordinates: linked?.centroid ?? undefined,
      osmId: linked?.osm_ids[0],
      buildingId: linked?.building_id,
    });
  }

  for (const sp of dataset.library_spaces) {
    const linked = dataset.buildings.find((b) => b.building_id === sp.building_id);
    items.push({
      id: `lib:${sp.space_id}`,
      kind: "library_space",
      title: `${sp.space_name ?? sp.space_id} (LRC)`,
      subtitle: `${sp.part_as_sourced ?? "LRC"} · ${sp.floor ?? "Floor unknown"} Floor · Text plan only`,
      categoryLabel: sp.space_type ?? "Library Space",
      badgeText: "LRC Space",
      hasMapLocation: Boolean(linked?.centroid),
      coordinates: linked?.centroid ?? undefined,
      osmId: linked?.osm_ids[0],
      buildingId: sp.building_id,
    });
  }

  // Named OSM POIs inside campus (and key campus gates/services)
  for (const poi of campusPois) {
    if (!poi.inside_campus && !poi.has_osm_name) continue;
    items.push({
      id: `poi:${poi.osm_id}`,
      kind: "osm_poi",
      title: poi.name,
      subtitle: `${poi.category.replace(/_/g, " ")} · ${poi.inside_campus ? "Inside Campus" : "Nearby Bhopal"} · ${poi.osm_id}`,
      categoryLabel: "OSM POI",
      badgeText: "OSM Pin",
      hasMapLocation: true,
      coordinates: poi.coordinates,
      osmId: poi.osm_id,
      poiItem: poi,
    });
  }

  // Named OSM campus structures (e.g., Mechanical Department, Civil Dept, Electrical Dept, Met/Chem)
  for (const osmB of namedOsmBuildings) {
    if (osmB.match_classification === "matched_manit_building") continue;
    items.push({
      id: `osmb:${osmB.osm_id}`,
      kind: "osm_structure",
      title: osmB.name ?? osmB.osm_id,
      subtitle: `OSM Building Footprint · ${osmB.osm_id}${osmB.levels ? ` · ${osmB.levels} levels` : ""}`,
      categoryLabel: "OSM Footprint",
      badgeText:
        osmB.match_classification === "review_needed"
          ? "Review Match"
          : "Unidentified OSM",
      hasMapLocation: true,
      coordinates: osmB.centroid,
      osmId: osmB.osm_id,
      buildingId: osmB.primary_building_id ?? undefined,
      osmStructure: osmB,
    });
  }

  return items;
}

export function searchCampusItems(
  index: SearchResultItem[],
  query: string,
  limit = 16
): SearchResultItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored: { item: SearchResultItem; score: number }[] = [];

  for (const item of index) {
    const titleLower = item.title.toLowerCase();
    const subLower = item.subtitle.toLowerCase();
    const catLower = item.categoryLabel.toLowerCase();
    const combined = `${titleLower} ${subLower} ${catLower}`;

    if (!tokens.every((t) => combined.includes(t))) continue;

    let score = 0;
    if (titleLower === q) score += 120;
    else if (titleLower.startsWith(q)) score += 80;
    else if (titleLower.includes(q)) score += 55;
    else if (subLower.includes(q)) score += 30;
    else score += 15;

    if (item.kind === "building") score += 20;
    else if (item.kind === "hostel" || item.kind === "department") score += 14;
    else if (item.kind === "osm_structure") score += 12;
    else if (item.kind === "osm_poi") score += 10;

    if (item.hasMapLocation) score += 8;

    scored.push({ item, score });
  }

  scored.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title));
  return scored.slice(0, limit).map((s) => s.item);
}
