"""Import MANIT campus Excel & CSV datasets into normalized JSON and reviewable OSM links.

Reads:
- maint ka map docs resources/MANIT_Final_Dataset_v1.xlsx (canonical v1.0 workbook)
- maint ka map docs resources/MANIT_Final_Dataset_v1_CSV/*.csv (verified for parity)
- public/geojson/buildings.geojson (produced by scripts/process_osm.py)

Outputs:
- data/processed/campus_dataset.json   (full normalized campus database)
- data/processed/buildings.json
- data/processed/departments.json
- data/processed/hostels.json
- data/processed/floors.json
- data/processed/rooms.json
- data/processed/facilities.json
- data/processed/sources.json
- data/processed/osm_matches.json      (explicit, reviewable building-to-OSM matches)
- Updates public/geojson/buildings.geojson properties with non-guessed match metadata
"""

from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any
import openpyxl

ROOT_DIR = Path(__file__).resolve().parent.parent
RESOURCES_DIR = ROOT_DIR / "maint ka map docs resources"
XLSX_PATH = RESOURCES_DIR / "MANIT_Final_Dataset_v1.xlsx"
CSV_DIR = RESOURCES_DIR / "MANIT_Final_Dataset_v1_CSV"
PROCESSED_DIR = ROOT_DIR / "data" / "processed"
BUILDINGS_GEOJSON_PATH = ROOT_DIR / "public" / "geojson" / "buildings.geojson"

MISSING_MARKERS = {"NOT FOUND", "NOT_FOUND", "UNRESOLVED", "UNKNOWN", ""}

# Explicit, curated OSM candidate mappings grounded in actual map.osm tags & Conflicts.csv.
# Uncertain/multi-polygon/conflicting matches are explicitly marked "review_needed" instead of guessed.
CURATED_OSM_LINKS: dict[str, dict[str, Any]] = {
    "MANIT-B01": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["relation/7256249"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: relation/7256249 ('Manit Main Building', multipolygon with 5 courtyards).",
    },
    "MANIT-B06": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["way/1359981467"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: way/1359981467 ('learning resource center', 3 levels).",
    },
    "MANIT-B15": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["way/361405170"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: way/361405170 ('Officers Club MANIT', 1 level).",
    },
    "MANIT-B18": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["relation/5380290"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: relation/5380290 (outer way/361405191 'Hostel no. 7').",
    },
    "MANIT-B24": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["way/359826163"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: way/359826163 ('MANIT Sports Complex').",
    },
    "MANIT-B26": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["way/359826165"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: way/359826165 ('Hostel no. 1').",
    },
    "MANIT-B27": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["way/359826167"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: way/359826167 ('Hostel no. 2').",
    },
    "MANIT-B28": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["way/359826166"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: way/359826166 ('Hostel no. 3').",
    },
    "MANIT-B29": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["way/359826168"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: way/359826168 ('Hostel no. 4').",
    },
    "MANIT-B30": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["way/361405116"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: way/361405116 ('Hostel no. 5').",
    },
    "MANIT-B31": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["way/361405102"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: way/361405102 ('Hostel no. 6').",
    },
    "MANIT-B32": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["relation/5380291"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: relation/5380291 (outer way/361405129 'Hostel no. 8').",
    },
    # Review-needed (multiple polygons, aggregate record, or naming conflict)
    "MANIT-B02": {
        "match_status": "review_needed",
        "osm_ids": ["way/1221493494"],
        "confidence": "REVIEW_NEEDED",
        "reason": "way/1221493494 is tagged 'canteen' only; Radhakrishnan Auditorium footprint is not separately tagged in OSM.",
    },
    "MANIT-B04": {
        "match_status": "review_needed",
        "osm_ids": [
            "way/1212521337",
            "relation/5355976",
        ],
        "confidence": "REVIEW_NEEDED",
        "reason": "Legacy v1.0 aggregate entry ('Department Blocks (4 blocks)'). Individual blocks are split into MANIT-B04-MECH, MANIT-B04-CHEM, MANIT-B04-ELEC, and MANIT-B04-CIVIL; way/1212521337 ('Departments Manit', overlapping Mechanical Block) and relation/5355976 ('Bio Informatics Depertment') remain under review.",
    },
    "MANIT-B04-CIVIL": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["relation/7256248"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: relation/7256248 ('Civil Department', 3 levels in OSM tags).",
    },
    "MANIT-B04-MECH": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["relation/7232771"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: relation/7232771 ('Mechanical Department', 3 levels in OSM tags).",
    },
    "MANIT-B04-CHEM": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["relation/7256246"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: relation/7256246 ('Metallurgical and Chemical Department', 3 levels in OSM tags).",
    },
    "MANIT-B04-ELEC": {
        "match_status": "matched_osm_candidate",
        "osm_ids": ["relation/7256247"],
        "confidence": "HIGH_OSM_NAME",
        "reason": "Direct OSM name match: relation/7256247 ('Electrical Department', 3 levels in OSM tags).",
    },
    "MANIT-B08": {
        "match_status": "review_needed",
        "osm_ids": ["way/1359981437", "way/1359981466"],
        "confidence": "REVIEW_NEEDED",
        "reason": "Two separate OSM ways are labeled 'cse department'; confirm which corresponds to B-Block vs adjacent wing.",
    },
    "MANIT-B10": {
        "match_status": "review_needed",
        "osm_ids": ["way/359826164"],
        "confidence": "REVIEW_NEEDED",
        "reason": "Conflict CF15: dataset names 'VIP Guest House' while OSM way/359826164 is 'Faculty Guest House' (may be separate buildings).",
    },
    "MANIT-B34": {
        "match_status": "review_needed",
        "osm_ids": ["way/361405354", "way/361405377"],
        "confidence": "REVIEW_NEEDED",
        "reason": "Conflict CF03: Two OSM structures are labeled 'NRI Hostel'; verify Hostel 9 (Raja Ramanna Bhawan) vs Old NRI Quarters (MANIT-B45).",
    },
    "MANIT-B49": {
        "match_status": "review_needed",
        "osm_ids": ["way/1221491895"],
        "confidence": "REVIEW_NEEDED",
        "reason": "way/1221491895 is tagged amenity=place_of_worship (religion=hindu) inside campus without a name tag.",
    },
}


def clean_val(val: Any) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    return s if s else None


def is_missing(val: str | None) -> bool:
    return val is None or val.upper() in MISSING_MARKERS


def split_sources(raw: str | None) -> list[str]:
    if not raw or is_missing(raw):
        return []
    parts = [p.strip() for p in raw.replace(",", ";").split(";")]
    return [p for p in parts if p]


def load_xlsx_sheets() -> dict[str, list[dict[str, Any]]]:
    wb = openpyxl.load_workbook(str(XLSX_PATH), data_only=True)
    result: dict[str, list[dict[str, Any]]] = {}
    for sheet_name in wb.sheetnames:
        if sheet_name == "README":
            continue
        ws = wb[sheet_name]
        rows = list(ws.iter_rows(values_only=True))
        if not rows:
            result[sheet_name] = []
            continue
        headers = [str(h).strip() if h is not None else f"col_{idx}" for idx, h in enumerate(rows[0])]
        records: list[dict[str, Any]] = []
        for row in rows[1:]:
            if not any(cell is not None and str(cell).strip() != "" for cell in row):
                continue
            first_cell = clean_val(row[0]) if row else None
            if first_cell and first_cell.lower().startswith("note:") and all(
                clean_val(c) is None for c in row[1:]
            ):
                continue
            record = {
                headers[idx]: clean_val(row[idx]) if idx < len(row) else None
                for idx in range(len(headers))
            }
            records.append(record)
        result[sheet_name] = records
    return result


def validate_csv_parity(sheets: dict[str, list[dict[str, Any]]]) -> dict[str, dict[str, int]]:
    report: dict[str, dict[str, int]] = {}
    for sheet_name, xlsx_rows in sheets.items():
        csv_path = CSV_DIR / f"{sheet_name}.csv"
        if csv_path.exists():
            with csv_path.open("r", encoding="utf-8", newline="") as f:
                csv_rows = list(csv.DictReader(f))
            report[sheet_name] = {
                "xlsx_rows": len(xlsx_rows),
                "csv_rows": len(csv_rows),
                "matches": int(len(xlsx_rows) == len(csv_rows)),
            }
    return report


def main() -> None:
    if not XLSX_PATH.exists():
        raise FileNotFoundError(f"Missing Excel dataset: {XLSX_PATH}")
    if not BUILDINGS_GEOJSON_PATH.exists():
        raise FileNotFoundError(
            f"Missing {BUILDINGS_GEOJSON_PATH}. Run scripts/process_osm.py first."
        )

    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    sheets = load_xlsx_sheets()
    parity = validate_csv_parity(sheets)

    # Load OSM building features to connect match geometry metadata
    osm_geojson = json.loads(BUILDINGS_GEOJSON_PATH.read_text(encoding="utf-8"))
    osm_by_id: dict[str, dict[str, Any]] = {
        feat["properties"]["osm_id"]: feat for feat in osm_geojson["features"]
    }

    # Build lookup structures for floors, rooms, library spaces, hostels, conflicts
    floors_by_building: dict[str, list[dict[str, Any]]] = {}
    normalized_floors: list[dict[str, Any]] = []
    for row in sheets["Floors"]:
        bid = row.get("building_id") or ""
        flr = {
            "floor_id": row["floor_id"],
            "building_id": bid,
            "floor_name": row.get("floor_name"),
            "floor_number": None if is_missing(row.get("floor_number")) else row.get("floor_number"),
            "verification_status": row.get("verification_status") or "UNVERIFIED",
            "source_ids": split_sources(row.get("source_ids")),
            "notes": row.get("notes"),
        }
        normalized_floors.append(flr)
        floors_by_building.setdefault(bid, []).append(flr)

    # Individual floors derived from OSM building:levels=3 on each of the 4 Department Blocks.
    # Underlying indoor floor-plan drawings remain pending upload via Admin Floor Editor.
    department_block_specs = [
        {
            "building_id": "MANIT-B04-CIVIL",
            "name": "Civil Engineering Department Block",
            "alternate_names": "Civil Department; Department Block - Civil",
            "description": "Civil Engineering department wing (north-west department block; 3 levels in OSM).",
            "dept_ids": ["DEP-05"],
            "floor_prefix": "FLR-B04-CIVIL",
        },
        {
            "building_id": "MANIT-B04-MECH",
            "name": "Mechanical Engineering Department Block",
            "alternate_names": "Mechanical Department; Department Block - Mechanical",
            "description": "Mechanical Engineering department wing (north-east department block; 3 levels in OSM).",
            "dept_ids": ["DEP-13"],
            "floor_prefix": "FLR-B04-MECH",
        },
        {
            "building_id": "MANIT-B04-CHEM",
            "name": "Metallurgical & Chemical Engineering Department Block",
            "alternate_names": "Metallurgical and Chemical Department; MME & Chemical Block",
            "description": "Combined Materials & Metallurgical Engineering and Chemical Engineering block (south-west department block; 3 levels in OSM).",
            "dept_ids": ["DEP-03", "DEP-11"],
            "floor_prefix": "FLR-B04-CHEM",
        },
        {
            "building_id": "MANIT-B04-ELEC",
            "name": "Electrical Engineering Department Block",
            "alternate_names": "Electrical Department; Department Block - Electrical",
            "description": "Electrical Engineering department wing (south-east department block; 3 levels in OSM).",
            "dept_ids": ["DEP-07"],
            "floor_prefix": "FLR-B04-ELEC",
        },
    ]

    for spec in department_block_specs:
        for flr_suffix, flr_name, flr_num in [
            ("G", "Ground Floor", 0),
            ("1", "First Floor", 1),
            ("2", "Second Floor", 2),
        ]:
            flr = {
                "floor_id": f"{spec['floor_prefix']}-{flr_suffix}",
                "building_id": spec["building_id"],
                "floor_name": flr_name,
                "floor_number": flr_num,
                "verification_status": "PARTIALLY_VERIFIED",
                "source_ids": ["S18"],
                "notes": "Level structure derived from OSM building:levels=3 on split department block; individual floor-plan upload and room coordinates pending.",
            }
            normalized_floors.append(flr)
            floors_by_building.setdefault(spec["building_id"], []).append(flr)

    rooms_by_building: dict[str, list[dict[str, Any]]] = {}
    normalized_rooms: list[dict[str, Any]] = []
    for row in sheets["Rooms"]:
        bid_raw = row.get("building_id") or "UNRESOLVED"
        bid = None if is_missing(bid_raw) else bid_raw
        rm = {
            "room_id": row["room_id"],
            "building_id": bid,
            "building_as_sourced": row.get("building_as_sourced"),
            "floor": None if is_missing(row.get("floor")) else row.get("floor"),
            "room_number": row.get("room_number"),
            "room_name": row.get("room_name"),
            "room_type": row.get("room_type"),
            "department": row.get("department"),
            "person": None if is_missing(row.get("person")) else row.get("person"),
            "evidence": row.get("evidence"),
            "verification_status": row.get("verification_status") or "UNVERIFIED",
            "v01_claimed_confidence": row.get("v01_claimed_confidence"),
            "source_ids": split_sources(row.get("source_ids")),
            "notes": row.get("notes"),
        }
        normalized_rooms.append(rm)
        if bid:
            rooms_by_building.setdefault(bid, []).append(rm)

    library_spaces = [
        {
            "space_id": row["space_id"],
            "building_id": row["building_id"],
            "part_as_sourced": row.get("part_as_sourced"),
            "floor": row.get("floor"),
            "space_name": row.get("space_name"),
            "space_type": row.get("space_type (mapped by me)"),
            "room_number": None if is_missing(row.get("room_number")) else row.get("room_number"),
            "verification_status": row.get("verification_status") or "UNVERIFIED",
            "source_ids": split_sources(row.get("source_ids")),
        }
        for row in sheets["Library_Spaces"]
    ]

    hostel_ranges_by_hostel: dict[str, list[dict[str, Any]]] = {}
    for row in sheets["Hostel_Room_Ranges"]:
        hid = row["hostel_id"]
        item = {
            "hostel_id": hid,
            "block": row.get("block"),
            "room_range_or_space": row.get("room_range_or_space"),
            "accommodation_type": row.get("accommodation_type"),
            "published_count": row.get("published_count"),
            "count_computed_from_ranges": row.get("count_computed_from_ranges"),
            "difference": row.get("difference (computed - published)"),
            "verification_status": row.get("verification_status") or "UNVERIFIED",
            "source_ids": split_sources(row.get("source_ids")),
        }
        hostel_ranges_by_hostel.setdefault(hid, []).append(item)

    normalized_hostels: list[dict[str, Any]] = []
    hostels_by_id: dict[str, dict[str, Any]] = {}
    for row in sheets["Hostels"]:
        hid = row["hostel_id"]
        h = {
            "hostel_id": hid,
            "hostel_number": row.get("hostel_number"),
            "official_name": None if is_missing(row.get("official_name")) else row.get("official_name"),
            "gender": row.get("gender"),
            "building_id": row.get("building_id"),
            "room_data_status": row.get("room_data_status"),
            "allocation_historical": None if is_missing(row.get("allocation_historical")) else row.get("allocation_historical"),
            "verification_status": row.get("verification_status") or "UNVERIFIED",
            "source_ids": split_sources(row.get("source_ids")),
            "notes": row.get("notes"),
            "room_ranges": hostel_ranges_by_hostel.get(hid, []),
        }
        normalized_hostels.append(h)
        hostels_by_id[hid] = h

    dept_to_block = {
        dept_id: spec["building_id"]
        for spec in department_block_specs
        for dept_id in spec["dept_ids"]
    }

    normalized_departments: list[dict[str, Any]] = []
    for row in sheets["Departments"]:
        bid_raw = row.get("building_id") or ""
        bid_clean = None if is_missing(bid_raw) else bid_raw
        # Handle 'MANIT-B07 (per v0.1; NTB)' gracefully without inventing unverified links
        if bid_clean and bid_clean.startswith("MANIT-B07"):
            linked_building_id = "MANIT-B07"
        elif bid_clean:
            linked_building_id = bid_clean
        else:
            linked_building_id = dept_to_block.get(row["department_id"])
        normalized_departments.append(
            {
                "department_id": row["department_id"],
                "name": row["name"],
                "type": row.get("type") or "Academic",
                "building_id": linked_building_id,
                "building_raw": bid_raw,
                "floor": None if is_missing(row.get("floor")) else row.get("floor"),
                "hod_office_room": None if is_missing(row.get("hod_office_room")) else row.get("hod_office_room"),
                "dept_office_room": None if is_missing(row.get("dept_office_room")) else row.get("dept_office_room"),
                "official_url": None if is_missing(row.get("official_url")) else row.get("official_url"),
                "verification_status": row.get("verification_status") or "UNVERIFIED",
                "origin": row.get("origin"),
                "source_ids": split_sources(row.get("source_ids")),
                "notes": row.get("notes"),
            }
        )

    # Normalize Buildings and attach curated OSM candidate matches (never guessing)
    normalized_buildings: list[dict[str, Any]] = []
    osm_matches_records: list[dict[str, Any]] = []
    osm_to_building_links: dict[str, list[dict[str, Any]]] = {}

    split_building_rows = [
        {
            "building_id": spec["building_id"],
            "name": spec["name"],
            "alternate_names": spec["alternate_names"],
            "category": "Academic",
            "hostel_id": None,
            "description": spec["description"],
            "floors": "3 (Ground, First, Second)",
            "floors_status": "OSM_LEVELS_3",
            "mapping_note": "Split from aggregate MANIT-B04 using named OSM department multipolygon; individual floor plans ready for upload in /admin/floors.",
            "v01_claimed_confidence": "HIGH",
            "verification_status": "PARTIALLY_VERIFIED",
            "origin": "v0.1+OSM",
            "source_ids": "S18",
            "notes": f"{spec['description']} Floors initialized from OSM building:levels=3; room-level geometry pending verification.",
        }
        for spec in department_block_specs
    ]

    for row in list(sheets["Buildings"]) + split_building_rows:
        bid = row["building_id"]
        curated = CURATED_OSM_LINKS.get(bid)
        matched_osm_ids: list[str] = []
        match_status = "unmatched"
        match_reason = "No matching named building polygon identified in current map.osm extract."
        centroids: list[list[float]] = []

        if curated:
            valid_ids = [oid for oid in curated["osm_ids"] if oid in osm_by_id]
            matched_osm_ids = valid_ids
            match_status = curated["match_status"] if valid_ids else "unmatched"
            match_reason = curated["reason"]
            centroids = [osm_by_id[oid]["properties"]["centroid"] for oid in valid_ids]

            for oid in valid_ids:
                osm_to_building_links.setdefault(oid, []).append(
                    {
                        "building_id": bid,
                        "name": row["name"],
                        "category": row.get("category"),
                        "match_status": match_status,
                        "verification_status": row.get("verification_status") or "UNVERIFIED",
                    }
                )

        b_floors = floors_by_building.get(bid, [])
        b_rooms = rooms_by_building.get(bid, [])
        b_lib_spaces = library_spaces if bid == "MANIT-B06" else []
        hid = row.get("hostel_id")
        b_hostel = hostels_by_id.get(hid) if hid else None
        b_depts = [d for d in normalized_departments if d["building_id"] == bid]

        # Honest indoor mapping readiness
        if b_lib_spaces:
            indoor_status = "text_spaces_only"
            indoor_note = (
                "38 unverified text-level spaces from v0.1 Library_Floorplan exist, "
                "but physical floor plan geometry, stairs, lifts, and entrances are unavailable."
            )
        elif b_rooms:
            indoor_status = "partial_room_list_only"
            indoor_note = (
                f"{len(b_rooms)} room reference(s) recorded without spatial floor plan geometry "
                "or verified complete floor layouts."
            )
        elif b_floors:
            indoor_status = "floors_initialized_no_plan"
            indoor_note = (
                f"{len(b_floors)} individual floor record(s) defined ({', '.join(f['floor_name'] for f in b_floors)}). "
                "Individual floor-plan drawings and room geometry can be uploaded per floor via Admin Floor Editor."
            )
        elif b_hostel and b_hostel["room_ranges"]:
            indoor_status = "room_ranges_only"
            indoor_note = (
                "Block room-number ranges exist (with unresolved count conflicts), "
                "but floor plan geometry is unavailable."
            )
        else:
            indoor_status = "unavailable"
            indoor_note = "Indoor floor plans, verified floor layouts, and room coordinates are unavailable."

        floors_raw = row.get("floors")
        floors_declared = None if is_missing(floors_raw) else floors_raw

        building_obj = {
            "building_id": bid,
            "name": row["name"],
            "alternate_names": row.get("alternate_names"),
            "category": row.get("category") or "Other",
            "hostel_id": hid,
            "description": row.get("description"),
            "floors_declared": floors_declared,
            "floors_status": row.get("floors_status") or "NOT_FOUND",
            "coordinates_status": "OSM_CANDIDATE" if centroids else "NOT_FOUND",
            "centroid": centroids[0] if len(centroids) == 1 else (centroids[0] if centroids else None),
            "candidate_centroids": centroids,
            "osm_match_status": match_status,
            "osm_ids": matched_osm_ids,
            "osm_match_reason": match_reason,
            "footprint_available": bool(matched_osm_ids),
            "mapping_note": row.get("mapping_note"),
            "v01_claimed_confidence": row.get("v01_claimed_confidence"),
            "verification_status": row.get("verification_status") or "UNVERIFIED",
            "origin": row.get("origin"),
            "source_ids": split_sources(row.get("source_ids")),
            "notes": row.get("notes"),
            "is_provisional": bid.startswith("MANIT-P"),
            "indoor_status": indoor_status,
            "indoor_note": indoor_note,
            "floors": b_floors,
            "rooms": b_rooms,
            "library_spaces_count": len(b_lib_spaces),
            "departments": [{"department_id": d["department_id"], "name": d["name"]} for d in b_depts],
        }
        normalized_buildings.append(building_obj)

        osm_matches_records.append(
            {
                "building_id": bid,
                "building_name": row["name"],
                "match_status": match_status,
                "osm_ids": matched_osm_ids,
                "osm_names": [osm_by_id[oid]["properties"].get("name") for oid in matched_osm_ids],
                "reason": match_reason,
            }
        )

    # Enrich public/geojson/buildings.geojson with reviewable match metadata
    for feat in osm_geojson["features"]:
        props = feat["properties"]
        oid = props["osm_id"]
        links = osm_to_building_links.get(oid, [])
        if links:
            statuses = {lk["match_status"] for lk in links}
            if "matched_osm_candidate" in statuses and len(links) == 1:
                props["match_classification"] = "matched_manit_building"
            else:
                props["match_classification"] = "review_needed"
            props["linked_buildings"] = links
            props["primary_building_id"] = links[0]["building_id"]
            props["primary_building_name"] = links[0]["name"]
            props["primary_category"] = links[0]["category"]
            props["dataset_verification_status"] = links[0]["verification_status"]
        elif props["inside_campus"]:
            props["match_classification"] = "unidentified_campus_structure"
            props["linked_buildings"] = []
            props["primary_building_id"] = None
            props["primary_building_name"] = props.get("name") or "Unidentified Campus Structure"
            props["primary_category"] = "Unidentified OSM Structure"
            props["dataset_verification_status"] = "UNMATCHED_OSM"
        else:
            props["match_classification"] = "outside_campus_context"
            props["linked_buildings"] = []
            props["primary_building_id"] = None
            props["primary_building_name"] = props.get("name") or "Surrounding Structure (Off-Campus)"
            props["primary_category"] = "Surrounding Bhopal Context"
            props["dataset_verification_status"] = "OUTSIDE_CAMPUS"

    BUILDINGS_GEOJSON_PATH.write_text(
        json.dumps(osm_geojson, separators=(",", ":"), ensure_ascii=False), encoding="utf-8"
    )

    facilities = []
    for row in sheets["POIs_Facilities"]:
        bid_raw = row.get("building_id")
        bid_clean = None if is_missing(bid_raw) else bid_raw
        if bid_clean and bid_clean.startswith("MANIT-"):
            bid_clean = bid_clean.split()[0]
        facilities.append(
            {
                "poi_id": row["poi_id"],
                "name": row["name"],
                "type": row.get("type"),
                "building_id": bid_clean,
                "building_raw": bid_raw,
                "coordinates_status": "NOT_FOUND",
                "source_ids": split_sources(row.get("source_ids")),
                "note": row.get("note"),
            }
        )

    sources = [
        {
            "source_id": row["source_id"],
            "title": row.get("title"),
            "organization": row.get("organization"),
            "url": row.get("url"),
            "type": row.get("type"),
            "date": row.get("date"),
            "reliability": row.get("reliability"),
            "used_for": row.get("used_for"),
        }
        for row in sheets["Sources"]
    ]

    campus_attributes = [
        {
            "campus_id": row["campus_id"],
            "attribute": row["attribute"],
            "value": None if is_missing(row.get("value")) else row.get("value"),
            "raw_value": row.get("value"),
            "as_of": row.get("as_of"),
            "source_ids": split_sources(row.get("source_id")),
            "confidence": row.get("confidence"),
            "verification_status": row.get("verification_status"),
            "note": row.get("note"),
        }
        for row in sheets["Campus"]
    ]

    full_dataset = {
        "generated_from": "maint ka map docs resources/MANIT_Final_Dataset_v1.xlsx",
        "csv_parity": parity,
        "summary": {
            "buildings_total": len(normalized_buildings),
            "buildings_matched_osm_candidate": sum(
                1 for b in normalized_buildings if b["osm_match_status"] == "matched_osm_candidate"
            ),
            "buildings_osm_review_needed": sum(
                1 for b in normalized_buildings if b["osm_match_status"] == "review_needed"
            ),
            "buildings_unmatched_osm": sum(
                1 for b in normalized_buildings if b["osm_match_status"] == "unmatched"
            ),
            "departments_total": len(normalized_departments),
            "hostels_total": len(normalized_hostels),
            "floors_total": len(normalized_floors),
            "rooms_total": len(normalized_rooms),
            "library_spaces_total": len(library_spaces),
            "facilities_total": len(facilities),
            "conflicts_total": len(sheets["Conflicts"]),
            "missing_data_total": len(sheets["Missing_Data"]),
            "sources_total": len(sources),
        },
        "campus": campus_attributes,
        "buildings": normalized_buildings,
        "departments": normalized_departments,
        "hostels": normalized_hostels,
        "floors": normalized_floors,
        "rooms": normalized_rooms,
        "library_spaces": library_spaces,
        "residential_units": sheets["Residential_Units"],
        "facilities": facilities,
        "conflicts": sheets["Conflicts"],
        "missing_data": sheets["Missing_Data"],
        "floorplan_sources": sheets["Floorplan_Sources"],
        "survey_priority": sheets["Survey_Priority"],
        "sources": sources,
    }

    def write_json(name: str, payload: Any) -> None:
        (PROCESSED_DIR / name).write_text(
            json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8"
        )

    write_json("campus_dataset.json", full_dataset)
    write_json("buildings.json", normalized_buildings)
    write_json("departments.json", normalized_departments)
    write_json("hostels.json", normalized_hostels)
    write_json("floors.json", normalized_floors)
    write_json("rooms.json", normalized_rooms)
    write_json("facilities.json", facilities)
    write_json("sources.json", sources)
    write_json("osm_matches.json", osm_matches_records)

    print("Campus dataset import completed:")
    print(json.dumps(full_dataset["summary"], indent=2))
    print("CSV parity check:", json.dumps(parity, indent=2))


if __name__ == "__main__":
    main()
