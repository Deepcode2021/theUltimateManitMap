"""Read-only OpenStreetMap & Overpass API discovery collector for MANIT Bhopal.

Respects OpenStreetMap ODbL 1.0 attribution and never mutates original OSM data
or overwrites confirmed dataset records. Outputs normalized discovery candidates
for manual review in /admin/discovery.
"""

from __future__ import annotations

import json
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
LOCAL_OSM_PATH = ROOT_DIR / "maint ka map docs resources" / "map.osm"
PROCESSED_DIR = ROOT_DIR / "data" / "processed"
GEOJSON_BUILDINGS_PATH = ROOT_DIR / "public" / "geojson" / "buildings.geojson"
GEOJSON_POIS_PATH = ROOT_DIR / "public" / "geojson" / "pois.geojson"

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
MANIT_BBOX = (23.20544, 77.39533, 23.22143, 77.42044)  # minlat, minlon, maxlat, maxlon
ODBL_LICENSE = "ODbL-1.0"
ODBL_ATTRIBUTION = "© OpenStreetMap contributors (http://opendatacommons.org/licenses/odbl/1-0/)"


def make_candidate_id(prefix: str, osm_id: str) -> str:
    clean = osm_id.replace("/", "-").upper()
    return f"CAND-OSM-{prefix}-{clean}"[:80]


def fetch_overpass_xml(timeout_sec: int = 25) -> tuple[bytes, str, str]:
    """Fetches read-only Overpass XML for the MANIT campus bounding box."""
    minlat, minlon, maxlat, maxlon = MANIT_BBOX
    query = (
        f"[out:xml][timeout:{timeout_sec}];"
        f"("
        f'node["amenity"]({minlat},{minlon},{maxlat},{maxlon});'
        f'node["shop"]({minlat},{minlon},{maxlat},{maxlon});'
        f'node["barrier"]({minlat},{minlon},{maxlat},{maxlon});'
        f'way["building"]({minlat},{minlon},{maxlat},{maxlon});'
        f'way["amenity"="university"]({minlat},{minlon},{maxlat},{maxlon});'
        f'way["leisure"]({minlat},{minlon},{maxlat},{maxlon});'
        f'relation["building"]({minlat},{minlon},{maxlat},{maxlon});'
        f'relation["boundary"]({minlat},{minlon},{maxlat},{maxlon});'
        f");"
        f"(._;>;);"
        f"out meta;"
    )
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    req = urllib.request.Request(
        OVERPASS_URL,
        data=data,
        headers={"User-Agent": "MANITCampusMapResearch/1.0 (+ODbL-1.0)"},
    )
    with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
        return (
            resp.read(),
            OVERPASS_URL,
            "Retrieved live via read-only Overpass API query inside MANIT bbox.",
        )


def collect_osm_candidates(use_live_overpass: bool = False) -> dict[str, Any]:
    """Collects unlinked / newly observed OSM campus candidates safely."""
    retrieved_at = datetime.now(timezone.utc).isoformat()
    source_id = "DSC-SRC-OSM-OVERPASS" if use_live_overpass else "DSC-SRC-OSM-LOCAL"
    source_kind = "osm_overpass" if use_live_overpass else "osm_extract"
    source_url = OVERPASS_URL if use_live_overpass else "https://www.openstreetmap.org/way/360267597"
    retrieval_notes = (
        "Local verified snapshot maint ka map docs resources/map.osm (max node timestamp 2026-07-26)."
    )

    xml_bytes: bytes | None = None
    if use_live_overpass:
        try:
            xml_bytes, source_url, retrieval_notes = fetch_overpass_xml()
        except Exception as exc:
            source_id = "DSC-SRC-OSM-LOCAL"
            source_kind = "osm_extract"
            source_url = "https://www.openstreetmap.org/way/360267597"
            retrieval_notes = (
                f"Overpass unreachable ({exc}); fell back cleanly to local map.osm extract."
            )

    if xml_bytes is None:
        xml_bytes = LOCAL_OSM_PATH.read_bytes()

    root = ET.fromstring(xml_bytes)
    nodes: dict[str, tuple[float, float, dict[str, str]]] = {}
    ways: dict[str, tuple[list[str], dict[str, str]]] = {}
    relations: dict[str, tuple[list[tuple[str, str, str]], dict[str, str]]] = {}

    for el in root:
        tags = {t.attrib["k"]: t.attrib["v"] for t in el.findall("tag")}
        if el.tag == "node":
            nodes[el.attrib["id"]] = (float(el.attrib["lon"]), float(el.attrib["lat"]), tags)
        elif el.tag == "way":
            nd_refs = [nd.attrib["ref"] for nd in el.findall("nd")]
            ways[el.attrib["id"]] = (nd_refs, tags)
        elif el.tag == "relation":
            members = [
                (m.attrib.get("type", ""), m.attrib.get("ref", ""), m.attrib.get("role", ""))
                for m in el.findall("member")
            ]
            relations[el.attrib["id"]] = (members, tags)

    # Load currently processed campus GeoJSON so we know what is already cleanly matched
    existing_matched_osm: set[str] = set()
    existing_review_osm: dict[str, str] = {}
    geojson_geom_by_osm: dict[str, Any] = {}
    if GEOJSON_BUILDINGS_PATH.exists():
        bgeo = json.loads(GEOJSON_BUILDINGS_PATH.read_text(encoding="utf-8"))
        for feat in bgeo.get("features", []):
            props = feat.get("properties", {})
            oid = props.get("osm_id")
            if not oid:
                continue
            geojson_geom_by_osm[oid] = feat.get("geometry")
            cls = props.get("match_classification")
            if cls == "matched_manit_building":
                existing_matched_osm.add(oid)
            elif cls == "review_needed":
                existing_review_osm[oid] = str(props.get("primary_building_id") or "")

    candidates: list[dict[str, Any]] = []

    # 1. Campus boundary & institutional metadata from way/360267597
    if "360267597" in ways:
        nd_refs, tags = ways["360267597"]
        ring = [[nodes[r][0], nodes[r][1]] for r in nd_refs if r in nodes]
        if len(ring) >= 4 and ring[0] != ring[-1]:
            ring.append(ring[0])
        xs = [p[0] for p in ring]
        ys = [p[1] for p in ring]
        candidates.append(
            {
                "candidate_id": make_candidate_id("BOUNDARY", "way/360267597"),
                "discovery_source_id": source_id,
                "source_record_key": "way/360267597",
                "source_url": "https://www.openstreetmap.org/way/360267597",
                "retrieved_at": retrieved_at,
                "license_type": ODBL_LICENSE,
                "attribution_text": ODBL_ATTRIBUTION,
                "entity_type": "campus_boundary",
                "proposed_name": tags.get("name", "Maulana Azad National Institute of Technology"),
                "alternate_names": [v for k, v in tags.items() if k in ("short_name", "name:hi")],
                "proposed_category": "University Perimeter",
                "proposed_payload": {
                    "target_id": "MANIT-001",
                    "osm_id": "way/360267597",
                    "phone": tags.get("phone"),
                    "fax": tags.get("fax"),
                    "website": tags.get("website"),
                    "wikidata": tags.get("wikidata"),
                    "wikipedia": tags.get("wikipedia"),
                },
                "evidence_summary": (
                    "OSM perimeter way/360267597 contains university boundary polygon, "
                    "phone (+91 755 4051000), website, and Wikidata Q6792425 while Campus.csv has boundary NOT FOUND."
                ),
                "raw_excerpt": json.dumps(tags, ensure_ascii=False),
                "proposed_geom": {"type": "Polygon", "coordinates": [ring]} if len(ring) >= 4 else None,
                "centroid_lng": round(sum(xs) / len(xs), 7) if xs else None,
                "centroid_lat": round(sum(ys) / len(ys), 7) if ys else None,
                "confidence": "MEDIUM",
                "proposed_verification_status": "PARTIALLY_VERIFIED",
            }
        )

    # 2. Inside-campus GeoJSON POIs & gates not yet spatially linked in Facilities/Entrances
    if GEOJSON_POIS_PATH.exists():
        pgeo = json.loads(GEOJSON_POIS_PATH.read_text(encoding="utf-8"))
        for feat in pgeo.get("features", []):
            props = feat.get("properties", {})
            if not props.get("inside_campus"):
                continue
            oid = str(props.get("osm_id", ""))
            geom = feat.get("geometry")
            coords = geom.get("coordinates") if geom else None
            if not coords or len(coords) < 2:
                continue
            cat = str(props.get("category") or "other")
            name = str(props.get("name") or "OSM Feature")
            tags = props.get("tags") or {}

            if cat == "gate":
                candidates.append(
                    {
                        "candidate_id": make_candidate_id("GATE", oid),
                        "discovery_source_id": source_id,
                        "source_record_key": oid,
                        "source_url": f"https://www.openstreetmap.org/{oid}",
                        "retrieved_at": retrieved_at,
                        "license_type": ODBL_LICENSE,
                        "attribution_text": ODBL_ATTRIBUTION,
                        "entity_type": "entrance",
                        "proposed_name": name,
                        "alternate_names": [],
                        "proposed_category": tags.get("barrier", "gate"),
                        "proposed_payload": {"osm_id": oid, "osm_tags": tags},
                        "evidence_summary": f"OSM barrier={tags.get('barrier', 'gate')} node inside campus boundary.",
                        "raw_excerpt": json.dumps(tags, ensure_ascii=False),
                        "proposed_geom": {"type": "Point", "coordinates": coords},
                        "centroid_lng": float(coords[0]),
                        "centroid_lat": float(coords[1]),
                        "confidence": "MEDIUM",
                        "proposed_verification_status": "UNVERIFIED",
                    }
                )
            elif props.get("has_osm_name") or cat in ("post_office", "bank_atm", "sports_recreation", "food_dining"):
                # Suggest exact existing POI ID only when name/category unambiguously corresponds
                target_poi = None
                lower_n = name.lower()
                if "state bank" in lower_n or "sbi" in lower_n:
                    target_poi = "POI-05" if "bank" in lower_n else None
                elif cat == "post_office":
                    target_poi = "POI-06"
                elif lower_n == "manit canteen":
                    target_poi = "POI-07"

                candidates.append(
                    {
                        "candidate_id": make_candidate_id("POI", oid),
                        "discovery_source_id": source_id,
                        "source_record_key": oid,
                        "source_url": f"https://www.openstreetmap.org/{oid}",
                        "retrieved_at": retrieved_at,
                        "license_type": ODBL_LICENSE,
                        "attribution_text": ODBL_ATTRIBUTION,
                        "entity_type": "facility",
                        "proposed_name": name,
                        "alternate_names": [tags["short_name"]] if tags.get("short_name") else [],
                        "proposed_category": cat,
                        "proposed_payload": {
                            "osm_id": oid,
                            "target_id": target_poi,
                            "opening_hours": tags.get("opening_hours"),
                            "website": tags.get("website"),
                            "osm_tags": tags,
                        },
                        "evidence_summary": f"Inside-campus OSM {oid} ({cat}) with coordinates [{coords[0]}, {coords[1]}].",
                        "raw_excerpt": json.dumps(tags, ensure_ascii=False),
                        "proposed_geom": {"type": "Point", "coordinates": coords},
                        "centroid_lng": float(coords[0]),
                        "centroid_lat": float(coords[1]),
                        "confidence": "MEDIUM" if props.get("has_osm_name") else "LOW",
                        "proposed_verification_status": "PARTIALLY_VERIFIED" if props.get("has_osm_name") else "UNVERIFIED",
                    }
                )

    # 3. Named / tagged unlinked or review-needed buildings inside campus
    if GEOJSON_BUILDINGS_PATH.exists():
        bgeo = json.loads(GEOJSON_BUILDINGS_PATH.read_text(encoding="utf-8"))
        for feat in bgeo.get("features", []):
            props = feat.get("properties", {})
            if not props.get("inside_campus"):
                continue
            oid = str(props.get("osm_id", ""))
            if oid in existing_matched_osm:
                continue
            tags = props.get("tags") or {}
            has_useful_tags = bool(props.get("has_osm_name")) or len(tags) > 1
            if not has_useful_tags:
                continue
            centroid = props.get("centroid") or [None, None]
            name = props.get("name") or (
                "MANIT Hindu Temple (OSM place_of_worship)"
                if tags.get("amenity") == "place_of_worship"
                else f"Tagged OSM Structure ({oid})"
            )
            candidates.append(
                {
                    "candidate_id": make_candidate_id("BLD", oid),
                    "discovery_source_id": source_id,
                    "source_record_key": oid,
                    "source_url": f"https://www.openstreetmap.org/{oid}",
                    "retrieved_at": retrieved_at,
                    "license_type": ODBL_LICENSE,
                    "attribution_text": ODBL_ATTRIBUTION,
                    "entity_type": "building",
                    "proposed_name": name,
                    "alternate_names": [],
                    "proposed_category": "Academic" if "department" in str(name).lower() else "OSM Structure",
                    "proposed_payload": {
                        "osm_id": oid,
                        "target_id": existing_review_osm.get(oid),
                        "levels": props.get("levels"),
                        "osm_tags": tags,
                    },
                    "evidence_summary": (
                        f"OSM {oid} inside campus with tags {json.dumps(tags, ensure_ascii=False)}; "
                        f"current classification: {props.get('match_classification')}."
                    ),
                    "raw_excerpt": json.dumps(tags, ensure_ascii=False),
                    "proposed_geom": feat.get("geometry"),
                    "centroid_lng": centroid[0],
                    "centroid_lat": centroid[1],
                    "confidence": "MEDIUM" if props.get("has_osm_name") else "LOW",
                    "proposed_verification_status": "UNVERIFIED",
                }
            )

    source_record = {
        "discovery_source_id": source_id,
        "source_kind": source_kind,
        "title": "OpenStreetMap / Overpass API MANIT Bhopal Extract",
        "organization": "OpenStreetMap contributors",
        "source_url": source_url,
        "license_type": ODBL_LICENSE,
        "attribution_text": ODBL_ATTRIBUTION,
        "robots_policy": "API_ODBL",
        "last_retrieved_at": retrieved_at,
        "retrieval_notes": retrieval_notes,
        "is_active": True,
    }

    return {"source": source_record, "candidates": candidates}
