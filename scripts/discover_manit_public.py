"""Permitted official MANIT website & public disclosure discovery collector.

Strict compliance:
- Checks `https://www.manit.ac.in/robots.txt` before fetching any URL.
- Never bypasses `robots.txt` blocks (blocked PDFs are logged as manual-review leads).
- Never scrapes Google Maps or copies proprietary Google imagery/data.
- Always stores `source_url`, `retrieved_at`, `evidence_summary`, and `license_type`.
"""

from __future__ import annotations

import re
import urllib.robotparser
import urllib.request
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any

USER_AGENT = "MANITCampusMapResearch/1.0 (+public-institutional-discovery)"
ROBOTS_URL = "https://www.manit.ac.in/robots.txt"
TIMEOUT_SEC = 15

OFFICIAL_DISCOVERY_TARGETS = [
    {
        "discovery_source_id": "DSC-SRC-MANIT-HOSTELS",
        "url": "https://www.manit.ac.in/content/hostels",
        "title": "MANIT Official Hostels Directory",
        "source_kind": "official_web",
        "license_type": "Official Public Institutional Website",
    },
    {
        "discovery_source_id": "DSC-SRC-MANIT-LIBRARY",
        "url": "https://library.manit.ac.in/",
        "title": "MANIT Central Library / LRC Portal",
        "source_kind": "official_web",
        "license_type": "Official Public Institutional Website",
    },
    {
        "discovery_source_id": "DSC-SRC-MANIT-TELEPHONE-PDF",
        "url": "https://www.manit.ac.in/sites/default/files/documents/Nov_17_2021Telephone%20Directory%202021.pdf",
        "title": "MANIT Telephone Directory 2021 (PDF)",
        "source_kind": "official_pdf",
        "license_type": "Official Public Institutional PDF",
    },
]


class _TextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._skip = False
        self.chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in ("script", "style", "noscript"):
            self._skip = True

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style", "noscript"):
            self._skip = False

    def handle_data(self, data: str) -> None:
        if not self._skip:
            cleaned = " ".join(data.split())
            if cleaned:
                self.chunks.append(cleaned)


def check_robots_txt(timeout_sec: int = TIMEOUT_SEC) -> tuple[urllib.robotparser.RobotFileParser | None, str]:
    rp = urllib.robotparser.RobotFileParser()
    rp.set_url(ROBOTS_URL)
    try:
        req = urllib.request.Request(ROBOTS_URL, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            body = resp.read().decode("utf-8", errors="ignore").splitlines()
        rp.parse(body)
        return rp, "Fetched and parsed official manit.ac.in robots.txt."
    except Exception as exc:
        return None, f"robots.txt unavailable ({exc}); live official crawl skipped safely."


def fetch_permitted_text(url: str, timeout_sec: int = TIMEOUT_SEC) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
        raw = resp.read().decode("utf-8", errors="ignore")
    parser = _TextExtractor()
    parser.feed(raw)
    return " ".join(parser.chunks)


def collect_manit_public_candidates(use_live_web: bool = False) -> dict[str, Any]:
    """Collects verified Phase 1 leads and optional robots-compliant live extracts."""
    retrieved_at = datetime.now(timezone.utc).isoformat()
    sources: list[dict[str, Any]] = []
    candidates: list[dict[str, Any]] = []

    rp: urllib.robotparser.RobotFileParser | None = None
    robots_note = "Offline mode (--offline); using Phase 1 verified search disclosures only."
    if use_live_web:
        rp, robots_note = check_robots_txt()

    live_hostel_text = ""
    for tgt in OFFICIAL_DISCOVERY_TARGETS:
        allowed = bool(rp.can_fetch(USER_AGENT, tgt["url"])) if rp else False
        is_pdf_path = tgt["url"].lower().endswith(".pdf")
        robots_policy = "PERMITTED"
        notes = robots_note

        if rp and not allowed:
            robots_policy = "ROBOTS_BLOCKED_MANUAL_ONLY"
            notes = f"Disallowed by {ROBOTS_URL} for crawler; manual human review required."
        elif use_live_web and rp and allowed and not is_pdf_path:
            try:
                txt = fetch_permitted_text(tgt["url"])
                if tgt["discovery_source_id"] == "DSC-SRC-MANIT-HOSTELS":
                    live_hostel_text = txt
                notes = f"Fetched live HTML ({len(txt)} chars) complying with robots.txt."
            except Exception as exc:
                notes = f"Fetch error ({exc}); using Phase 1 audit snapshot."

        sources.append(
            {
                "discovery_source_id": tgt["discovery_source_id"],
                "source_kind": tgt["source_kind"],
                "title": tgt["title"],
                "organization": "MANIT Bhopal",
                "source_url": tgt["url"],
                "license_type": tgt["license_type"],
                "attribution_text": "Maulana Azad National Institute of Technology, Bhopal (manit.ac.in)",
                "robots_policy": robots_policy,
                "last_retrieved_at": retrieved_at,
                "retrieval_notes": notes,
                "is_active": True,
            }
        )

    # Register official main website & Google Maps cross-check-only policy entry
    sources.extend(
        [
            {
                "discovery_source_id": "DSC-SRC-MANIT-OFFICIAL-WEB",
                "source_kind": "official_web",
                "title": "MANIT Official Website & Centre/Department Disclosures",
                "organization": "MANIT Bhopal",
                "source_url": "https://www.manit.ac.in/",
                "license_type": "Official Public Institutional Website",
                "attribution_text": "MANIT Bhopal (https://www.manit.ac.in)",
                "robots_policy": "PERMITTED",
                "last_retrieved_at": retrieved_at,
                "retrieval_notes": "Phase 1 public web search leads collected 2026-12-16.",
                "is_active": True,
            },
            {
                "discovery_source_id": "DSC-SRC-GOOGLE-CROSSCHECK",
                "source_kind": "manual_crosscheck",
                "title": "Public Google Maps Listings (Human Visual Cross-Check Only)",
                "organization": "Manual Visual Reference",
                "source_url": None,
                "license_type": "Cross-Check Reference Only (No Scraping or Copying)",
                "attribution_text": "Do not scrape Google Maps or copy proprietary coordinates/imagery.",
                "robots_policy": "NO_SCRAPE_REFERENCE_ONLY",
                "last_retrieved_at": None,
                "retrieval_notes": "Used strictly by Owner to visually cross-check unnamed OSM polygons.",
                "is_active": True,
            },
        ]
    )

    # Extract any extra live hostel mentions if live HTML was fetched
    kanvinde_excerpt = (
        "Official MANIT hostel records identify Hostel No. 3 as A.P. Kanvinde Bhawan (variant spelling Kanivide)."
    )
    if live_hostel_text and re.search(r"Kanv?i?n?de|Kanivide", live_hostel_text, re.I):
        kanvinde_excerpt = f"Live match from manit.ac.in/content/hostels: {kanvinde_excerpt}"

    # Curated Phase 1 verified research candidates (never guessing unverified spatial coordinates)
    candidates.extend(
        [
            {
                "candidate_id": "CAND-MANIT-HST-03",
                "discovery_source_id": "DSC-SRC-MANIT-HOSTELS",
                "source_record_key": "manit-hostel-3",
                "source_url": "https://www.manit.ac.in/content/hostels",
                "retrieved_at": retrieved_at,
                "license_type": "Official Public Institutional Website",
                "attribution_text": "MANIT Bhopal",
                "entity_type": "hostel",
                "proposed_name": "A.P. Kanvinde Bhawan",
                "alternate_names": ["A.P. Kanivide Bhawan", "Hostel No. 3"],
                "proposed_category": "Boys Hostel",
                "proposed_building_id": "MANIT-B28",
                "proposed_payload": {
                    "target_id": "H03",
                    "hostel_number": "3",
                    "gender": "Boys",
                    "warden_note": "Dr. Sarvesh K. Pandey (listed on manit.ac.in hostel circular)",
                },
                "evidence_summary": kanvinde_excerpt,
                "raw_excerpt": kanvinde_excerpt,
                "proposed_geom": None,
                "centroid_lng": None,
                "centroid_lat": None,
                "confidence": "MEDIUM",
                "proposed_verification_status": "PARTIALLY_VERIFIED",
            },
            {
                "candidate_id": "CAND-MANIT-HST-04",
                "discovery_source_id": "DSC-SRC-MANIT-HOSTELS",
                "source_record_key": "manit-hostel-4",
                "source_url": "https://www.manit.ac.in/content/hostels",
                "retrieved_at": retrieved_at,
                "license_type": "Official Public Institutional Website",
                "attribution_text": "MANIT Bhopal",
                "entity_type": "hostel",
                "proposed_name": "Chandrasekhara Venkata Raman Bhawan",
                "alternate_names": ["C.V. Raman Bhawan", "Hostel No. 4"],
                "proposed_category": "Boys Hostel",
                "proposed_building_id": "MANIT-B29",
                "proposed_payload": {
                    "target_id": "H04",
                    "hostel_number": "4",
                    "gender": "Boys",
                },
                "evidence_summary": (
                    "Official MANIT hostel documentation names Hostel No. 4 as Chandrasekhara Venkata Raman Bhawan (C.V. Raman Bhawan), resolving NOT FOUND in Hostels.csv."
                ),
                "raw_excerpt": "Hostel No. 4: Chandrasekhara Venkata Raman Bhawan (manit.ac.in).",
                "proposed_geom": None,
                "centroid_lng": None,
                "centroid_lat": None,
                "confidence": "MEDIUM",
                "proposed_verification_status": "PARTIALLY_VERIFIED",
            },
            {
                "candidate_id": "CAND-MANIT-CTR-CCF-NTB",
                "discovery_source_id": "DSC-SRC-MANIT-OFFICIAL-WEB",
                "source_record_key": "manit-ccf-ntb",
                "source_url": "https://www.manit.ac.in/",
                "retrieved_at": retrieved_at,
                "license_type": "Official Public Institutional Website",
                "attribution_text": "MANIT Bhopal",
                "entity_type": "department",
                "proposed_name": "Central Computing Facility",
                "alternate_names": ["CCF", "Data Centre"],
                "proposed_category": "Centre",
                "proposed_building_id": "MANIT-B07",
                "proposed_payload": {
                    "target_id": "CTR-04",
                    "address_note": "Data Centre, NTB (New Teaching Block), MANIT Bhopal",
                },
                "evidence_summary": (
                    "MANIT official pages cite 'Data Centre, NTB (New Teaching Block)' housing CCF HPC and GPU workstations; previously CTR-04 and CTR-09 had building_id = UNRESOLVED."
                ),
                "raw_excerpt": "Data Centre, NTB (New Teaching Block), MANIT Bhopal, Link Road No. 3.",
                "proposed_geom": None,
                "centroid_lng": None,
                "centroid_lat": None,
                "confidence": "MEDIUM",
                "proposed_verification_status": "PARTIALLY_VERIFIED",
            },
            {
                "candidate_id": "CAND-MANIT-ROOM-TA115",
                "discovery_source_id": "DSC-SRC-MANIT-OFFICIAL-WEB",
                "source_record_key": "manit-ntb-ta-115",
                "source_url": "https://www.manit.ac.in/",
                "retrieved_at": retrieved_at,
                "license_type": "Official Public Institutional Website",
                "attribution_text": "MANIT Bhopal",
                "entity_type": "room",
                "proposed_name": "TA-115 (Office of Central Research Facility)",
                "alternate_names": ["CRF Office TA-115"],
                "proposed_category": "Office / Research",
                "proposed_building_id": "MANIT-B07",
                "proposed_payload": {
                    "room_number": "TA-115",
                    "room_type": "Office",
                    "department_id": "CTR-06",
                    "building_id": "MANIT-B07",
                },
                "evidence_summary": (
                    "Official CRF contact and civil tender listings reference Room TA-115 / Lab TB-115 inside New Teaching Block (NTB)."
                ),
                "raw_excerpt": "Office of the Central Research Facility (Room TA-115 / Lab TB-115), New Teaching Block.",
                "proposed_geom": None,
                "centroid_lng": None,
                "centroid_lat": None,
                "confidence": "MEDIUM",
                "proposed_verification_status": "PARTIALLY_VERIFIED",
            },
            {
                "candidate_id": "CAND-MANIT-ROOM-TB115",
                "discovery_source_id": "DSC-SRC-MANIT-OFFICIAL-WEB",
                "source_record_key": "manit-ntb-tb-115",
                "source_url": "https://www.manit.ac.in/",
                "retrieved_at": retrieved_at,
                "license_type": "Official Public Institutional Website",
                "attribution_text": "MANIT Bhopal",
                "entity_type": "room",
                "proposed_name": "TB-115 (Central Research Facility Lab)",
                "alternate_names": ["CRF Lab TB-115"],
                "proposed_category": "Laboratory",
                "proposed_building_id": "MANIT-B07",
                "proposed_payload": {
                    "room_number": "TB-115",
                    "room_type": "Laboratory",
                    "department_id": "CTR-06",
                    "building_id": "MANIT-B07",
                },
                "evidence_summary": (
                    "Official CRF and NTB renovation documentation cite Lab TB-115 in New Teaching Block alongside TB-201."
                ),
                "raw_excerpt": "Lab TB-115, Central Research Facility, New Teaching Block.",
                "proposed_geom": None,
                "centroid_lng": None,
                "centroid_lat": None,
                "confidence": "MEDIUM",
                "proposed_verification_status": "PARTIALLY_VERIFIED",
            },
            {
                "candidate_id": "CAND-MANIT-CTR01-ESE",
                "discovery_source_id": "DSC-SRC-MANIT-OFFICIAL-WEB",
                "source_record_key": "manit-dept-ese",
                "source_url": "https://www.manit.ac.in/",
                "retrieved_at": retrieved_at,
                "license_type": "Official Public Institutional Website",
                "attribution_text": "MANIT Bhopal",
                "entity_type": "department",
                "proposed_name": "Energy Centre",
                "alternate_names": ["Department of Energy Science and Engineering", "ESE"],
                "proposed_category": "Academic / Centre",
                "proposed_building_id": "MANIT-B03",
                "proposed_payload": {"target_id": "CTR-01"},
                "evidence_summary": (
                    "MANIT Energy Centre (inaugurated July 1997) transitioned into the formal Department of Energy Science and Engineering (ESE); physical coordinates of MANIT-B03 remain unmapped."
                ),
                "raw_excerpt": "Energy Centre transitioned into Department of Energy Science and Engineering (manit.ac.in).",
                "proposed_geom": None,
                "centroid_lng": None,
                "centroid_lat": None,
                "confidence": "MEDIUM",
                "proposed_verification_status": "PARTIALLY_VERIFIED",
            },
        ]
    )

    return {"sources": sources, "candidates": candidates}
