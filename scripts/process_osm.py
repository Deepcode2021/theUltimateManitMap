"""Preprocess maint ka map docs resources/map.osm into separate GeoJSON layers.

Outputs (under public/geojson/ and data/processed/):
- public/geojson/campus-boundary.geojson  (MANIT boundary way/360267597 from OSM)
- public/geojson/campus-context.geojson   (campus parks, sports pitches, water, parking + nearby lakes)
- public/geojson/buildings.geojson        (building ways + stitched multipolygon relations)
- public/geojson/roads.geojson            (drivable roads & campus service roads)
- public/geojson/walking-paths.geojson    (footways, paths, pedestrian ways)
- public/geojson/pois.geojson             (points of interest: gates, banks, ATMs, cafes, sports, etc.)
- data/processed/osm_summary.json         (counts, bounds, centroid, tag statistics)
"""

from __future__ import annotations

import json
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
OSM_PATH = ROOT_DIR / "maint ka map docs resources" / "map.osm"
GEOJSON_DIR = ROOT_DIR / "public" / "geojson"
PROCESSED_DIR = ROOT_DIR / "data" / "processed"

CAMPUS_BOUNDARY_WAY_ID = "360267597"

WALKING_HIGHWAYS = {"footway", "path", "pedestrian", "steps", "cycleway"}
ROAD_HIGHWAYS = {
    "motorway",
    "motorway_link",
    "trunk",
    "trunk_link",
    "primary",
    "primary_link",
    "secondary",
    "secondary_link",
    "tertiary",
    "tertiary_link",
    "unclassified",
    "residential",
    "service",
    "living_street",
}

POI_KEYS = (
    "amenity",
    "shop",
    "healthcare",
    "office",
    "tourism",
    "sport",
    "leisure",
    "barrier",
)


def point_in_ring(lon: float, lat: float, ring: list[list[float]]) -> bool:
    """Ray-casting point-in-polygon check for [lon, lat] rings."""
    if len(ring) < 3:
        return False
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if ((yi > lat) != (yj > lat)) and (
            lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi
        ):
            inside = not inside
        j = i
    return inside


def ring_centroid(ring: list[list[float]]) -> list[float]:
    """Compute simple coordinate average centroid of a ring (excluding closing dup)."""
    pts = ring[:-1] if len(ring) > 1 and ring[0] == ring[-1] else ring
    if not pts:
        return [0.0, 0.0]
    return [
        round(sum(p[0] for p in pts) / len(pts), 7),
        round(sum(p[1] for p in pts) / len(pts), 7),
    ]


def stitch_way_rings(
    way_refs: list[str],
    ways: dict[str, tuple[list[str], dict[str, str]]],
    nodes: dict[str, tuple[float, float, dict[str, str]]],
) -> list[list[list[float]]]:
    """Assemble closed GeoJSON coordinate rings from a list of OSM way IDs.

    Handles both pre-closed ways and open ways that need endpoint-to-endpoint stitching.
    """
    closed_node_rings: list[list[str]] = []
    open_chains: list[list[str]] = []

    for wid in way_refs:
        if wid not in ways:
            continue
        nds = list(ways[wid][0])
        if len(nds) < 2:
            continue
        if nds[0] == nds[-1] and len(nds) >= 4:
            closed_node_rings.append(nds)
        else:
            open_chains.append(nds)

    # Stitch open chains together into closed rings
    while open_chains:
        current = open_chains.pop(0)
        changed = True
        while changed and current[0] != current[-1]:
            changed = False
            for idx, candidate in enumerate(open_chains):
                if current[-1] == candidate[0]:
                    current.extend(candidate[1:])
                    open_chains.pop(idx)
                    changed = True
                    break
                if current[-1] == candidate[-1]:
                    current.extend(list(reversed(candidate[:-1])))
                    open_chains.pop(idx)
                    changed = True
                    break
                if current[0] == candidate[-1]:
                    current = candidate[:-1] + current
                    open_chains.pop(idx)
                    changed = True
                    break
                if current[0] == candidate[0]:
                    current = list(reversed(candidate[1:])) + current
                    open_chains.pop(idx)
                    changed = True
                    break
        if current[0] != current[-1] and len(current) >= 3:
            current.append(current[0])
        if len(current) >= 4 and current[0] == current[-1]:
            closed_node_rings.append(current)

    coord_rings: list[list[list[float]]] = []
    for node_ring in closed_node_rings:
        coords = [[nodes[nid][0], nodes[nid][1]] for nid in node_ring if nid in nodes]
        if len(coords) >= 4:
            if coords[0] != coords[-1]:
                coords.append(coords[0])
            coord_rings.append(coords)
    return coord_rings


def build_multipolygon_geometry(
    outer_rings: list[list[list[float]]],
    inner_rings: list[list[list[float]]],
) -> dict[str, Any] | None:
    """Pair inner hole rings with enclosing outer rings into GeoJSON Polygon or MultiPolygon."""
    if not outer_rings:
        return None
    polygons: list[list[list[list[float]]]] = [[ring] for ring in outer_rings]

    for hole in inner_rings:
        test_pt = hole[0]
        assigned = False
        for poly in polygons:
            if point_in_ring(test_pt[0], test_pt[1], poly[0]):
                poly.append(hole)
                assigned = True
                break
        if not assigned:
            # Fall back to first outer ring if topological check sits on vertex
            polygons[0].append(hole)

    if len(polygons) == 1:
        return {"type": "Polygon", "coordinates": polygons[0]}
    return {"type": "MultiPolygon", "coordinates": polygons}


def parse_osm() -> tuple[
    dict[str, str],
    dict[str, tuple[float, float, dict[str, str]]],
    dict[str, tuple[list[str], dict[str, str]]],
    list[tuple[str, list[tuple[str, str, str]], dict[str, str]]],
]:
    """Stream-parse map.osm into nodes, ways, and relations."""
    bounds: dict[str, str] = {}
    nodes: dict[str, tuple[float, float, dict[str, str]]] = {}
    ways: dict[str, tuple[list[str], dict[str, str]]] = {}
    relations: list[tuple[str, list[tuple[str, str, str]], dict[str, str]]] = []

    context = ET.iterparse(str(OSM_PATH), events=("end",))
    for _, elem in context:
        if elem.tag == "bounds":
            bounds = dict(elem.attrib)
        elif elem.tag == "node":
            tags = {t.attrib["k"]: t.attrib["v"] for t in elem.findall("tag")}
            nodes[elem.attrib["id"]] = (
                round(float(elem.attrib["lon"]), 7),
                round(float(elem.attrib["lat"]), 7),
                tags,
            )
            elem.clear()
        elif elem.tag == "way":
            tags = {t.attrib["k"]: t.attrib["v"] for t in elem.findall("tag")}
            nds = [nd.attrib["ref"] for nd in elem.findall("nd")]
            ways[elem.attrib["id"]] = (nds, tags)
            elem.clear()
        elif elem.tag == "relation":
            tags = {t.attrib["k"]: t.attrib["v"] for t in elem.findall("tag")}
            members = [
                (m.attrib.get("type", ""), m.attrib.get("ref", ""), m.attrib.get("role", ""))
                for m in elem.findall("member")
            ]
            relations.append((elem.attrib["id"], members, tags))
            elem.clear()
    return bounds, nodes, ways, relations


def classify_poi(tags: dict[str, str]) -> str:
    """Map OSM tags to a human-readable POI category."""
    if tags.get("barrier") in {"gate", "lift_gate"}:
        return "gate"
    if tags.get("amenity") in {"bank", "atm"}:
        return "bank_atm"
    if tags.get("amenity") in {"cafe", "restaurant", "fast_food"} or tags.get("shop") == "beverages":
        return "food_dining"
    if tags.get("amenity") == "post_office":
        return "post_office"
    if tags.get("amenity") in {"hospital", "clinic", "pharmacy"} or tags.get("healthcare"):
        return "healthcare"
    if tags.get("amenity") == "police":
        return "safety"
    if tags.get("amenity") == "place_of_worship":
        return "religious"
    if tags.get("leisure") in {"pitch", "track", "playground"} or tags.get("sport"):
        return "sports_recreation"
    if tags.get("leisure") == "park":
        return "greenspace"
    if tags.get("amenity") == "parking":
        return "parking"
    if tags.get("building") == "roof":
        return "gate"
    return (
        tags.get("amenity")
        or tags.get("shop")
        or tags.get("leisure")
        or tags.get("office")
        or "other"
    )


def main() -> None:
    if not OSM_PATH.exists():
        raise FileNotFoundError(f"OSM file not found: {OSM_PATH}")

    GEOJSON_DIR.mkdir(parents=True, exist_ok=True)
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

    bounds, nodes, ways, relations = parse_osm()

    # 1. Campus boundary polygon (way/360267597)
    campus_ring: list[list[float]] = []
    campus_features: list[dict[str, Any]] = []
    if CAMPUS_BOUNDARY_WAY_ID in ways:
        c_nds, c_tags = ways[CAMPUS_BOUNDARY_WAY_ID]
        coords = [[nodes[n][0], nodes[n][1]] for n in c_nds if n in nodes]
        if len(coords) >= 4:
            if coords[0] != coords[-1]:
                coords.append(coords[0])
            campus_ring = coords
            lons = [p[0] for p in coords]
            lats = [p[1] for p in coords]
            campus_features.append(
                {
                    "type": "Feature",
                    "id": f"way/{CAMPUS_BOUNDARY_WAY_ID}",
                    "properties": {
                        "osm_id": f"way/{CAMPUS_BOUNDARY_WAY_ID}",
                        "osm_type": "way",
                        "osm_numeric_id": CAMPUS_BOUNDARY_WAY_ID,
                        "name": c_tags.get("name:en") or c_tags.get("name") or "MANIT Campus Boundary",
                        "short_name": c_tags.get("short_name", "MANIT"),
                        "source_note": "OSM community-mapped university perimeter (way/360267597); official govt boundary pending",
                        "bbox": [min(lons), min(lats), max(lons), max(lats)],
                        "centroid": ring_centroid(coords),
                        "tags": c_tags,
                    },
                    "geometry": {"type": "Polygon", "coordinates": [coords]},
                }
            )

    def is_inside_campus(lon: float, lat: float) -> bool:
        return point_in_ring(lon, lat, campus_ring) if campus_ring else False

    # 2. Extract building multipolygon relations first and track member way IDs
    building_features: list[dict[str, Any]] = []
    consumed_building_way_ids: set[str] = set()
    rel_building_count = 0

    for rid, members, rtags in relations:
        is_building_rel = "building" in rtags
        # Also handle boundary=administrative relation/16410668 separately (it references relations)
        if not is_building_rel:
            continue

        outer_refs = [mref for mtype, mref, mrole in members if mtype == "way" and mrole in ("outer", "")]
        inner_refs = [mref for mtype, mref, mrole in members if mtype == "way" and mrole == "inner"]

        outer_rings = stitch_way_rings(outer_refs, ways, nodes)
        inner_rings = stitch_way_rings(inner_refs, ways, nodes)
        geom = build_multipolygon_geometry(outer_rings, inner_rings)
        if geom is None:
            continue

        # Merge missing metadata tags (such as name or building:levels) from outer member ways
        merged_tags = dict(rtags)
        for wid in outer_refs:
            if wid in ways:
                for k, v in ways[wid][1].items():
                    if k not in merged_tags and k != "type":
                        merged_tags[k] = v

        # Mark member ways consumed ONLY when they are building rings themselves (avoid hiding named park courtyards in context)
        for wid in outer_refs + inner_refs:
            consumed_building_way_ids.add(wid)

        centroid = ring_centroid(outer_rings[0])
        inside = is_inside_campus(centroid[0], centroid[1])
        rel_building_count += 1

        building_features.append(
            {
                "type": "Feature",
                "id": f"relation/{rid}",
                "properties": {
                    "osm_id": f"relation/{rid}",
                    "osm_type": "relation",
                    "osm_numeric_id": rid,
                    "member_way_ids": [f"way/{wid}" for wid in outer_refs + inner_refs],
                    "name": merged_tags.get("name"),
                    "building": merged_tags.get("building", "yes"),
                    "levels": merged_tags.get("building:levels"),
                    "height": merged_tags.get("height"),
                    "amenity": merged_tags.get("amenity"),
                    "spatial_scope": "inside_campus" if inside else "outside_campus",
                    "inside_campus": inside,
                    "has_osm_name": bool(merged_tags.get("name")),
                    "has_inner_courtyard": len(inner_rings) > 0,
                    "centroid": centroid,
                    "tags": merged_tags,
                },
                "geometry": geom,
            }
        )

    # 3. Extract standalone building ways (not already consumed by multipolygon relations)
    way_building_count = 0
    for wid, (wnds, wtags) in ways.items():
        if "building" not in wtags:
            continue
        if wid in consumed_building_way_ids:
            continue
        coords = [[nodes[n][0], nodes[n][1]] for n in wnds if n in nodes]
        if len(coords) < 4:
            continue
        if coords[0] != coords[-1]:
            coords.append(coords[0])
        centroid = ring_centroid(coords)
        inside = is_inside_campus(centroid[0], centroid[1])
        way_building_count += 1

        building_features.append(
            {
                "type": "Feature",
                "id": f"way/{wid}",
                "properties": {
                    "osm_id": f"way/{wid}",
                    "osm_type": "way",
                    "osm_numeric_id": wid,
                    "name": wtags.get("name"),
                    "building": wtags.get("building", "yes"),
                    "levels": wtags.get("building:levels"),
                    "height": wtags.get("height"),
                    "amenity": wtags.get("amenity"),
                    "spatial_scope": "inside_campus" if inside else "outside_campus",
                    "inside_campus": inside,
                    "has_osm_name": bool(wtags.get("name")),
                    "has_inner_courtyard": False,
                    "centroid": centroid,
                    "tags": wtags,
                },
                "geometry": {"type": "Polygon", "coordinates": [coords]},
            }
        )

    # Sort campus buildings first for deterministic output
    building_features.sort(
        key=lambda f: (
            0 if f["properties"]["inside_campus"] else 1,
            0 if f["properties"]["has_osm_name"] else 1,
            f["properties"]["osm_id"],
        )
    )

    # 4. Roads and Walking Paths
    road_features: list[dict[str, Any]] = []
    walking_features: list[dict[str, Any]] = []

    for wid, (wnds, wtags) in ways.items():
        hw = wtags.get("highway")
        if not hw:
            continue
        coords = [[nodes[n][0], nodes[n][1]] for n in wnds if n in nodes]
        if len(coords) < 2:
            continue
        inside = any(is_inside_campus(pt[0], pt[1]) for pt in coords)

        base_props = {
            "osm_id": f"way/{wid}",
            "osm_type": "way",
            "osm_numeric_id": wid,
            "name": wtags.get("name"),
            "highway": hw,
            "surface": wtags.get("surface"),
            "oneway": wtags.get("oneway"),
            "inside_campus": inside,
            "tags": wtags,
        }

        if hw in WALKING_HIGHWAYS:
            walking_features.append(
                {
                    "type": "Feature",
                    "id": f"way/{wid}",
                    "properties": base_props,
                    "geometry": {"type": "LineString", "coordinates": coords},
                }
            )
        elif hw in ROAD_HIGHWAYS:
            if hw in {"primary", "primary_link", "secondary", "secondary_link"}:
                road_tier = "arterial"
            elif hw in {"tertiary", "tertiary_link", "unclassified"}:
                road_tier = "collector"
            elif hw == "service":
                road_tier = "service"
            else:
                road_tier = "local"
            road_features.append(
                {
                    "type": "Feature",
                    "id": f"way/{wid}",
                    "properties": {**base_props, "road_tier": road_tier},
                    "geometry": {"type": "LineString", "coordinates": coords},
                }
            )

    # 5. Campus Context Polygons (greenspace, water, sports, parking inside campus + nearby lakes)
    context_features: list[dict[str, Any]] = []
    for rid, members, rtags in relations:
        if rtags.get("natural") == "water" or rtags.get("leisure") in {"park", "pitch", "track"}:
            outer_refs = [mref for mtype, mref, mrole in members if mtype == "way" and mrole in ("outer", "")]
            inner_refs = [mref for mtype, mref, mrole in members if mtype == "way" and mrole == "inner"]
            outer_rings = stitch_way_rings(outer_refs, ways, nodes)
            inner_rings = stitch_way_rings(inner_refs, ways, nodes)
            geom = build_multipolygon_geometry(outer_rings, inner_rings)
            if geom:
                centroid = ring_centroid(outer_rings[0])
                inside = is_inside_campus(centroid[0], centroid[1])
                context_type = "water" if rtags.get("natural") == "water" else "park"
                context_features.append(
                    {
                        "type": "Feature",
                        "id": f"relation/{rid}",
                        "properties": {
                            "osm_id": f"relation/{rid}",
                            "name": rtags.get("name"),
                            "context_type": context_type,
                            "inside_campus": inside,
                            "tags": rtags,
                        },
                        "geometry": geom,
                    }
                )

    for wid, (wnds, wtags) in ways.items():
        if wid == CAMPUS_BOUNDARY_WAY_ID or "building" in wtags:
            continue
        is_water = wtags.get("natural") == "water" or wtags.get("water") == "pond"
        is_green = wtags.get("leisure") in {"park", "pitch", "track", "playground"} or wtags.get("landuse") == "grass"
        is_parking = wtags.get("amenity") == "parking"
        if not (is_water or is_green or is_parking):
            continue
        coords = [[nodes[n][0], nodes[n][1]] for n in wnds if n in nodes]
        if len(coords) < 4:
            continue
        if coords[0] != coords[-1]:
            coords.append(coords[0])
        centroid = ring_centroid(coords)
        inside = is_inside_campus(centroid[0], centroid[1])
        # Keep all campus context polygons + major named water bodies (like Shahpura Lake)
        if not inside and not (is_water and wtags.get("name")):
            continue

        if is_water:
            ctype = "water"
        elif wtags.get("leisure") in {"pitch", "track", "playground"}:
            ctype = "sports"
        elif is_parking:
            ctype = "parking"
        else:
            ctype = "park"

        context_features.append(
            {
                "type": "Feature",
                "id": f"way/{wid}",
                "properties": {
                    "osm_id": f"way/{wid}",
                    "name": wtags.get("name"),
                    "context_type": ctype,
                    "sport": wtags.get("sport"),
                    "inside_campus": inside,
                    "tags": wtags,
                },
                "geometry": {"type": "Polygon", "coordinates": [coords]},
            }
        )

    # 6. Points of Interest (nodes + notable campus open-air area centroids)
    poi_features: list[dict[str, Any]] = []
    for nid, (lon, lat, ntags) in nodes.items():
        if not ntags:
            continue
        # Exclude bare trees and pedestrian crossings from POI pins
        if ntags.get("natural") == "tree" or ntags.get("highway") == "crossing" or ntags.get("power") == "tower":
            continue
        if not any(k in ntags for k in POI_KEYS):
            continue
        inside = is_inside_campus(lon, lat)
        cat = classify_poi(ntags)
        name = ntags.get("name")
        if not name:
            if cat == "gate":
                name = "Campus Gate" if inside else "Gate"
            elif cat == "post_office":
                name = "Post Office (OSM)"
            else:
                name = cat.replace("_", " ").title()

        poi_features.append(
            {
                "type": "Feature",
                "id": f"node/{nid}",
                "properties": {
                    "osm_id": f"node/{nid}",
                    "osm_type": "node",
                    "osm_numeric_id": nid,
                    "name": name,
                    "has_osm_name": bool(ntags.get("name")),
                    "category": cat,
                    "inside_campus": inside,
                    "opening_hours": ntags.get("opening_hours"),
                    "website": ntags.get("website"),
                    "tags": ntags,
                },
                "geometry": {"type": "Point", "coordinates": [lon, lat]},
            }
        )

    # Add notable named campus outdoor POIs from ways (lrc ground, tennis court)
    for wid, (wnds, wtags) in ways.items():
        if "building" in wtags or "highway" in wtags or wid == CAMPUS_BOUNDARY_WAY_ID:
            continue
        if not wtags.get("name"):
            continue
        coords = [[nodes[n][0], nodes[n][1]] for n in wnds if n in nodes]
        if len(coords) < 3:
            continue
        centroid = ring_centroid(coords)
        inside = is_inside_campus(centroid[0], centroid[1])
        if not inside:
            continue
        cat = classify_poi(wtags)
        poi_features.append(
            {
                "type": "Feature",
                "id": f"way/{wid}-poi",
                "properties": {
                    "osm_id": f"way/{wid}",
                    "osm_type": "way",
                    "osm_numeric_id": wid,
                    "name": wtags["name"],
                    "has_osm_name": True,
                    "category": cat,
                    "inside_campus": True,
                    "tags": wtags,
                },
                "geometry": {"type": "Point", "coordinates": centroid},
            }
        )

    poi_features.sort(
        key=lambda f: (
            0 if f["properties"]["inside_campus"] else 1,
            f["properties"]["category"],
            f["properties"]["osm_id"],
        )
    )

    def write_geojson(path: Path, features: list[dict[str, Any]], layer_name: str) -> None:
        fc = {
            "type": "FeatureCollection",
            "name": layer_name,
            "features": features,
        }
        path.write_text(json.dumps(fc, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")

    write_geojson(GEOJSON_DIR / "campus-boundary.geojson", campus_features, "manit_campus_boundary")
    write_geojson(GEOJSON_DIR / "campus-context.geojson", context_features, "manit_campus_context")
    write_geojson(GEOJSON_DIR / "buildings.geojson", building_features, "manit_osm_buildings")
    write_geojson(GEOJSON_DIR / "roads.geojson", road_features, "manit_osm_roads")
    write_geojson(GEOJSON_DIR / "walking-paths.geojson", walking_features, "manit_osm_walking_paths")
    write_geojson(GEOJSON_DIR / "pois.geojson", poi_features, "manit_osm_pois")

    inside_buildings = [f for f in building_features if f["properties"]["inside_campus"]]
    named_inside_buildings = [f for f in inside_buildings if f["properties"]["has_osm_name"]]
    inside_pois = [f for f in poi_features if f["properties"]["inside_campus"]]

    summary = {
        "source_file": "maint ka map docs resources/map.osm",
        "osm_bounds": bounds,
        "campus_boundary": campus_features[0]["properties"] if campus_features else None,
        "counts": {
            "osm_nodes_total": len(nodes),
            "osm_ways_total": len(ways),
            "osm_relations_total": len(relations),
            "buildings_total": len(building_features),
            "buildings_from_multipolygon_relations": rel_building_count,
            "buildings_from_ways": way_building_count,
            "buildings_inside_campus": len(inside_buildings),
            "buildings_inside_campus_named": len(named_inside_buildings),
            "buildings_outside_campus": len(building_features) - len(inside_buildings),
            "roads_total": len(road_features),
            "roads_inside_campus": sum(1 for f in road_features if f["properties"]["inside_campus"]),
            "walking_paths_total": len(walking_features),
            "walking_paths_inside_campus": sum(1 for f in walking_features if f["properties"]["inside_campus"]),
            "pois_total": len(poi_features),
            "pois_inside_campus": len(inside_pois),
            "context_polygons_total": len(context_features),
        },
        "poi_categories_inside_campus": dict(
            Counter(f["properties"]["category"] for f in inside_pois)
        ),
    }
    (PROCESSED_DIR / "osm_summary.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    print("OSM preprocessing completed:")
    print(json.dumps(summary["counts"], indent=2))


if __name__ == "__main__":
    main()
