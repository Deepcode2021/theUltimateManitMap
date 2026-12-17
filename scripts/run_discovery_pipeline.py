"""Run MANIT Campus Data Discovery & Matching Pipeline (read-only staging).

Usage:
  python scripts/run_discovery_pipeline.py            # offline-safe by default
  python scripts/run_discovery_pipeline.py --live     # queries Overpass & robots-checked manit.ac.in

Never mutates live Supabase records or `data/processed/campus_dataset.json`.
Outputs staged files for /admin/discovery review:
  - data/processed/discovery_bundle.json
  - data/processed/discovery_candidates.csv
  - data/processed/discovery_candidates.geojson
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import re
from pathlib import Path
from typing import Any

from discover_manit_public import collect_manit_public_candidates
from discover_osm_overpass import ODBL_ATTRIBUTION, collect_osm_candidates

ROOT_DIR = Path(__file__).resolve().parent.parent
PROCESSED_DIR = ROOT_DIR / "data" / "processed"
CAMPUS_DATASET_PATH = PROCESSED_DIR / "campus_dataset.json"


def norm_name(val: str | None) -> str:
    if not val:
        return ""
    s = re.sub(r"\([^)]*\)", " ", val.lower())
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def haversine_m(a: tuple[float, float], b: tuple[float, float]) -> float:
    r = 6371000.0
    lat1, lat2 = math.radians(a[1]), math.radians(b[1])
    dlat = math.radians(b[1] - a[1])
    dlon = math.radians(b[0] - a[0])
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(h)))


def evaluate_bundle(
    sources: list[dict[str, Any]],
    raw_candidates: list[dict[str, Any]],
    dataset: dict[str, Any],
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    buildings = {b["building_id"]: b for b in dataset.get("buildings", [])}
    departments = {d["department_id"]: d for d in dataset.get("departments", [])}
    hostels = {h["hostel_id"]: h for h in dataset.get("hostels", [])}
    facilities = {f["poi_id"]: f for f in dataset.get("facilities", [])}

    osm_to_building: dict[str, str] = {}
    for b in buildings.values():
        for oid in b.get("osm_ids", []):
            osm_to_building[oid] = b["building_id"]

    evaluated: list[dict[str, Any]] = []
    counts = {
        "total": 0,
        "matched_exact": 0,
        "unmatched": 0,
        "duplicates": 0,
        "conflicts": 0,
    }

    for cand in raw_candidates:
        payload = cand.get("proposed_payload") or {}
        target_id = payload.get("target_id")
        osm_id = payload.get("osm_id")
        etype = cand["entity_type"]
        pname = cand["proposed_name"]
        pnorm = norm_name(pname)
        clng = cand.get("centroid_lng")
        clat = cand.get("centroid_lat")

        matched_type: str | None = None
        matched_id: str | None = None
        match_method = "unmatched"
        conflicts: list[dict[str, Any]] = []

        if target_id:
            if target_id in buildings:
                matched_type, matched_id, match_method = "building", target_id, "exact_id"
            elif target_id in departments:
                matched_type, matched_id, match_method = "department", target_id, "exact_id"
            elif target_id in hostels:
                matched_type, matched_id, match_method = "hostel", target_id, "exact_id"
            elif target_id in facilities:
                matched_type, matched_id, match_method = "facility", target_id, "exact_id"

        if not matched_id and osm_id and osm_id in osm_to_building:
            matched_type = "building"
            matched_id = osm_to_building[osm_id]
            match_method = "exact_osm_id"

        if not matched_id and pnorm:
            if etype == "facility":
                for f in facilities.values():
                    if norm_name(f["name"]) == pnorm:
                        matched_type, matched_id, match_method = "facility", f["poi_id"], "exact_name"
                        break
            elif etype == "department":
                for d in departments.values():
                    if norm_name(d["name"]) == pnorm:
                        matched_type, matched_id, match_method = "department", d["department_id"], "exact_name"
                        break

        # Proximity hint ONLY (never assigns matched_entity_id!)
        if not matched_id and clng is not None and clat is not None:
            nearest = None
            for b in buildings.values():
                bc = b.get("centroid")
                if not bc:
                    continue
                dist = haversine_m((float(clng), float(clat)), (float(bc[0]), float(bc[1])))
                if dist <= 65 and (nearest is None or dist < nearest[2]):
                    nearest = (b["building_id"], b["name"], dist)
            if nearest:
                match_method = "proximity_hint_review_only"
                conflicts.append(
                    {
                        "code": "PROXIMITY_HINT_NOT_AUTO_ASSIGNED",
                        "topic": "Proximity hint (manual review required)",
                        "existing_value": f"{nearest[0]} ({nearest[1]})",
                        "candidate_value": f"{round(nearest[2])}m away",
                        "severity": "info",
                        "message": f"Nearby building {nearest[0]} (~{round(nearest[2])}m), not auto-assigned.",
                    }
                )

        # Conflict detection
        if matched_id and matched_type == "building":
            eb = buildings[matched_id]
            if eb.get("verification_status") == "VERIFIED":
                conflicts.append(
                    {
                        "code": "VERIFIED_RECORD_PROTECTED",
                        "topic": "Existing record is VERIFIED",
                        "existing_value": eb["name"],
                        "candidate_value": pname,
                        "severity": "blocking",
                        "message": f"Building {matched_id} is VERIFIED and protected from overwrites.",
                    }
                )
            if eb.get("osm_match_status") == "review_needed":
                conflicts.append(
                    {
                        "code": "EXISTING_OSM_MATCH_CONFLICT",
                        "topic": "OSM match conflict already flagged",
                        "existing_value": eb.get("osm_match_reason"),
                        "candidate_value": osm_id or cand["source_url"],
                        "severity": "warning",
                        "message": eb.get("osm_match_reason") or "Conflict present in dataset.",
                    }
                )
        elif matched_id and matched_type == "hostel":
            eh = hostels[matched_id]
            if eh.get("official_name") and norm_name(eh["official_name"]) != pnorm:
                conflicts.append(
                    {
                        "code": "HOSTEL_NAME_CONFLICT",
                        "topic": "Hostel official name difference",
                        "existing_value": eh.get("official_name"),
                        "candidate_value": pname,
                        "severity": "warning",
                        "message": f"Hostel {matched_id} stored name differs from candidate.",
                    }
                )

        # Duplicate detection against prior staged candidates
        dup_of: str | None = None
        for prev in evaluated:
            if prev["entity_type"] != etype:
                continue
            if pnorm and not pnorm.startswith("tagged osm structure") and norm_name(prev["proposed_name"]) == pnorm:
                if (
                    clng is not None
                    and clat is not None
                    and prev.get("centroid_lng") is not None
                    and prev.get("centroid_lat") is not None
                ):
                    if (
                        haversine_m(
                            (float(clng), float(clat)),
                            (float(prev["centroid_lng"]), float(prev["centroid_lat"])),
                        )
                        <= 30
                    ):
                        dup_of = prev["candidate_id"]
                        break
                else:
                    dup_of = prev["candidate_id"]
                    break

        status = "DUPLICATE" if dup_of else ("NEEDS_REVIEW" if conflicts or not matched_id else "NEW")
        counts["total"] += 1
        if matched_id:
            counts["matched_exact"] += 1
        else:
            counts["unmatched"] += 1
        if dup_of:
            counts["duplicates"] += 1
        if conflicts:
            counts["conflicts"] += 1

        evaluated.append(
            {
                **cand,
                "matched_entity_type": matched_type,
                "matched_entity_id": matched_id,
                "match_method": match_method,
                "duplicate_of_candidate_id": dup_of,
                "conflict_flags": conflicts,
                "decision_status": status,
            }
        )

    return evaluated, counts


def main() -> None:
    parser = argparse.ArgumentParser(description="MANIT Campus Data Discovery Pipeline")
    parser.add_argument(
        "--live",
        action="store_true",
        help="Attempt live Overpass API and robots-checked manit.ac.in fetches",
    )
    args = parser.parse_args()

    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    dataset = json.loads(CAMPUS_DATASET_PATH.read_text(encoding="utf-8"))

    osm_res = collect_osm_candidates(use_live_overpass=args.live)
    web_res = collect_manit_public_candidates(use_live_web=args.live)

    all_sources = [osm_res["source"], *web_res["sources"]]
    raw_candidates = [*osm_res["candidates"], *web_res["candidates"]]
    evaluated, stats = evaluate_bundle(all_sources, raw_candidates, dataset)

    bundle = {
        "generated_at": osm_res["source"]["last_retrieved_at"],
        "mode": "live" if args.live else "offline_snapshot",
        "attribution": ODBL_ATTRIBUTION,
        "stats": stats,
        "sources": all_sources,
        "candidates": evaluated,
    }

    (PROCESSED_DIR / "discovery_bundle.json").write_text(
        json.dumps(bundle, indent=2, ensure_ascii=False), encoding="utf-8"
    )

    csv_path = PROCESSED_DIR / "discovery_candidates.csv"
    headers = [
        "candidate_id",
        "discovery_source_id",
        "source_record_key",
        "source_url",
        "retrieved_at",
        "license_type",
        "attribution_text",
        "entity_type",
        "proposed_name",
        "alternate_names",
        "proposed_category",
        "proposed_building_id",
        "match_method",
        "matched_entity_type",
        "matched_entity_id",
        "duplicate_of_candidate_id",
        "conflict_count",
        "confidence",
        "proposed_verification_status",
        "decision_status",
        "centroid_lng",
        "centroid_lat",
        "evidence_summary",
    ]
    with csv_path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.writer(fh)
        writer.writerow(headers)
        for c in evaluated:
            writer.writerow(
                [
                    c["candidate_id"],
                    c["discovery_source_id"],
                    c.get("source_record_key") or "",
                    c["source_url"],
                    c["retrieved_at"],
                    c["license_type"],
                    c.get("attribution_text") or "",
                    c["entity_type"],
                    c["proposed_name"],
                    "; ".join(c.get("alternate_names") or []),
                    c.get("proposed_category") or "",
                    c.get("proposed_building_id") or "",
                    c["match_method"],
                    c.get("matched_entity_type") or "",
                    c.get("matched_entity_id") or "",
                    c.get("duplicate_of_candidate_id") or "",
                    len(c.get("conflict_flags") or []),
                    c["confidence"],
                    c["proposed_verification_status"],
                    c["decision_status"],
                    c.get("centroid_lng") if c.get("centroid_lng") is not None else "",
                    c.get("centroid_lat") if c.get("centroid_lat") is not None else "",
                    c["evidence_summary"],
                ]
            )

    geojson_features = []
    for c in evaluated:
        geom = c.get("proposed_geom")
        if not geom and c.get("centroid_lng") is not None and c.get("centroid_lat") is not None:
            geom = {"type": "Point", "coordinates": [c["centroid_lng"], c["centroid_lat"]]}
        if not geom:
            continue
        geojson_features.append(
            {
                "type": "Feature",
                "id": c["candidate_id"],
                "properties": {
                    "candidate_id": c["candidate_id"],
                    "discovery_source_id": c["discovery_source_id"],
                    "source_url": c["source_url"],
                    "retrieved_at": c["retrieved_at"],
                    "license_type": c["license_type"],
                    "attribution_text": c.get("attribution_text"),
                    "entity_type": c["entity_type"],
                    "proposed_name": c["proposed_name"],
                    "match_method": c["match_method"],
                    "matched_entity_id": c.get("matched_entity_id"),
                    "duplicate_of_candidate_id": c.get("duplicate_of_candidate_id"),
                    "conflict_count": len(c.get("conflict_flags") or []),
                    "decision_status": c["decision_status"],
                    "evidence_summary": c["evidence_summary"],
                },
                "geometry": geom,
            }
        )

    (PROCESSED_DIR / "discovery_candidates.geojson").write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "attribution": ODBL_ATTRIBUTION,
                "generated_at": bundle["generated_at"],
                "features": geojson_features,
            },
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    print("Discovery pipeline complete:", json.dumps(stats, indent=2))


if __name__ == "__main__":
    main()
