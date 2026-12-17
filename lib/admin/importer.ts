import ExcelJS from "exceljs";
import type {
  GeoJsonGeometry,
  ManagedBuilding,
  ManagedDepartment,
  ManagedFacility,
  ManagedFloor,
  ManagedHostel,
  ManagedRoom,
} from "./types";
import {
  BuildingInputSchema,
  DepartmentInputSchema,
  FacilityInputSchema,
  FloorInputSchema,
  HostelInputSchema,
  RoomInputSchema,
} from "./validation";
import { validateOutdoorGeoJson } from "./geometry";

export type ImportFormat = "xlsx" | "csv" | "geojson";
export type ImportTargetHint =
  | "auto"
  | "buildings"
  | "departments"
  | "hostels"
  | "floors"
  | "rooms"
  | "facilities"
  | "geojson";

export interface ImportIssue {
  sheet: string;
  rowNumber: number;
  recordId: string | null;
  severity: "error" | "warning";
  kind: "validation" | "duplicate" | "missing_relationship" | "geometry";
  message: string;
}

export interface ParsedImportBundle {
  format: ImportFormat;
  fileName: string;
  fileSizeBytes: number;
  sheetsDetected: string[];
  buildings: Array<ReturnType<typeof BuildingInputSchema.parse>>;
  departments: Array<ReturnType<typeof DepartmentInputSchema.parse>>;
  hostels: Array<ReturnType<typeof HostelInputSchema.parse>>;
  floors: Array<ReturnType<typeof FloorInputSchema.parse>>;
  rooms: Array<ReturnType<typeof RoomInputSchema.parse>>;
  facilities: Array<ReturnType<typeof FacilityInputSchema.parse>>;
  geometries: Array<{
    id: string;
    label: string | null;
    entityType: "building" | "entrance" | "path" | "poi";
    entityId: string | null;
    osmId: string | null;
    geometry: GeoJsonGeometry;
  }>;
  issues: ImportIssue[];
  duplicates: ImportIssue[];
  missingRelationships: ImportIssue[];
  totalRowsParsed: number;
}

const MISSING_SET = new Set(["", "NOT FOUND", "NOT_FOUND", "UNRESOLVED", "UNKNOWN"]);

function cleanStr(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "object" && "text" in val) {
    return String((val as { text: unknown }).text).trim() || null;
  }
  const s = String(val).trim();
  return s || null;
}

function splitSources(val: string | null): string[] {
  if (!val || MISSING_SET.has(val.toUpperCase())) return [];
  return val
    .replace(/,/g, ";")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseCsvText(csvText: string): Record<string, string | null>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i];
    const next = csvText[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 1;
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  const records: Record<string, string | null>[] = [];
  for (let r = 1; r < rows.length; r += 1) {
    const vals = rows[r];
    if (!vals.some((v) => v.trim() !== "")) continue;
    const obj: Record<string, string | null> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = cleanStr(vals[idx] ?? null);
    });
    records.push(obj);
  }
  return records;
}

function normalizeVerif(raw: string | null): "VERIFIED" | "PARTIALLY_VERIFIED" | "UNVERIFIED" | "NOT_FOUND" | "CONFLICTING" {
  const u = (raw ?? "UNVERIFIED").toUpperCase();
  if (
    u === "VERIFIED" ||
    u === "PARTIALLY_VERIFIED" ||
    u === "UNVERIFIED" ||
    u === "NOT_FOUND" ||
    u === "CONFLICTING"
  ) {
    return u;
  }
  return "UNVERIFIED";
}

function processSheetRows(
  sheetName: string,
  rows: Record<string, string | null>[],
  bundle: ParsedImportBundle,
  existingIds: {
    buildings: Set<string>;
    departments: Set<string>;
    hostels: Set<string>;
    floors: Set<string>;
    rooms: Set<string>;
    facilities: Set<string>;
  }
) {
  const sLower = sheetName.toLowerCase();
  const seenBuildings = new Set<string>();
  const seenDepts = new Set<string>();
  const seenHostels = new Set<string>();
  const seenFloors = new Set<string>();
  const seenRooms = new Set<string>();
  const seenFacilities = new Set<string>();

  rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const firstVal = Object.values(row)[0];
    if (firstVal && firstVal.toLowerCase().startsWith("note:")) return;
    bundle.totalRowsParsed += 1;

    if (sLower.includes("building")) {
      const bid = row.building_id ?? "";
      const parsed = BuildingInputSchema.safeParse({
        building_id: bid,
        name: row.name ?? "",
        common_name: row.common_name ?? row.alternate_names ?? null,
        aliases: row.alternate_names
          ? row.alternate_names.split(";").map((x) => x.trim()).filter(Boolean)
          : [],
        category: row.category ?? "Other",
        description: row.description ?? null,
        floors_declared:
          row.floors && !MISSING_SET.has(row.floors.toUpperCase()) ? row.floors : null,
        floors_status: row.floors_status ?? "NOT_FOUND",
        verification_status: normalizeVerif(row.verification_status ?? null),
        osm_source_id:
          row.osm_id && !MISSING_SET.has(row.osm_id.toUpperCase()) ? row.osm_id : null,
        osm_match_status: "unmatched",
        mapping_note: row.mapping_note ?? null,
        source_ids: splitSources(row.source_ids ?? row.source ?? null),
        notes: row.notes ?? null,
        is_provisional: bid.startsWith("MANIT-P"),
      });

      if (!parsed.success) {
        bundle.issues.push({
          sheet: sheetName,
          rowNumber,
          recordId: bid || null,
          severity: "error",
          kind: "validation",
          message: parsed.error.issues.map((i) => i.message).join("; "),
        });
        return;
      }

      if (seenBuildings.has(parsed.data.building_id) || existingIds.buildings.has(parsed.data.building_id)) {
        bundle.duplicates.push({
          sheet: sheetName,
          rowNumber,
          recordId: parsed.data.building_id,
          severity: "warning",
          kind: "duplicate",
          message: `Building ID '${parsed.data.building_id}' already exists or is duplicated in file (will not overwrite silently).`,
        });
      }
      seenBuildings.add(parsed.data.building_id);
      bundle.buildings.push(parsed.data);
    } else if (sLower.includes("department")) {
      const did = row.department_id ?? "";
      const rawBld = row.building_id ?? null;
      const cleanBld = rawBld && !MISSING_SET.has(rawBld.toUpperCase()) ? rawBld.split(" ")[0] : null;
      const parsed = DepartmentInputSchema.safeParse({
        department_id: did,
        name: row.name ?? "",
        dept_type: row.type ?? row.dept_type ?? "Academic",
        building_id: cleanBld,
        floor_label: row.floor && !MISSING_SET.has(row.floor.toUpperCase()) ? row.floor : null,
        hod_office_room:
          row.hod_office_room && !MISSING_SET.has(row.hod_office_room.toUpperCase())
            ? row.hod_office_room
            : null,
        dept_office_room:
          row.dept_office_room && !MISSING_SET.has(row.dept_office_room.toUpperCase())
            ? row.dept_office_room
            : null,
        official_url:
          row.official_url && !MISSING_SET.has(row.official_url.toUpperCase())
            ? row.official_url
            : null,
        verification_status: normalizeVerif(row.verification_status ?? null),
        source_ids: splitSources(row.source_ids ?? null),
        notes: row.notes ?? null,
      });

      if (!parsed.success) {
        bundle.issues.push({
          sheet: sheetName,
          rowNumber,
          recordId: did || null,
          severity: "error",
          kind: "validation",
          message: parsed.error.issues.map((i) => i.message).join("; "),
        });
        return;
      }

      if (seenDepts.has(parsed.data.department_id) || existingIds.departments.has(parsed.data.department_id)) {
        bundle.duplicates.push({
          sheet: sheetName,
          rowNumber,
          recordId: parsed.data.department_id,
          severity: "warning",
          kind: "duplicate",
          message: `Department '${parsed.data.department_id}' already exists or is duplicated.`,
        });
      }
      if (
        parsed.data.building_id &&
        !existingIds.buildings.has(parsed.data.building_id) &&
        !seenBuildings.has(parsed.data.building_id)
      ) {
        bundle.missingRelationships.push({
          sheet: sheetName,
          rowNumber,
          recordId: parsed.data.department_id,
          severity: "warning",
          kind: "missing_relationship",
          message: `Department '${parsed.data.department_id}' references missing building '${parsed.data.building_id}'.`,
        });
      }
      seenDepts.add(parsed.data.department_id);
      bundle.departments.push(parsed.data);
    } else if (sLower === "hostels") {
      const hid = row.hostel_id ?? "";
      const parsed = HostelInputSchema.safeParse({
        hostel_id: hid,
        hostel_number: row.hostel_number ?? row.name ?? hid,
        official_name:
          row.official_name && !MISSING_SET.has(row.official_name.toUpperCase())
            ? row.official_name
            : null,
        gender: row.gender ?? row.gender_section ?? "Unknown",
        building_id:
          row.building_id && !MISSING_SET.has(row.building_id.toUpperCase()) ? row.building_id : null,
        room_data_status: row.room_data_status ?? null,
        allocation_historical: row.allocation_historical ?? null,
        verification_status: normalizeVerif(row.verification_status ?? null),
        source_ids: splitSources(row.source_ids ?? null),
        notes: row.notes ?? null,
      });

      if (!parsed.success) {
        bundle.issues.push({
          sheet: sheetName,
          rowNumber,
          recordId: hid || null,
          severity: "error",
          kind: "validation",
          message: parsed.error.issues.map((i) => i.message).join("; "),
        });
        return;
      }

      if (seenHostels.has(parsed.data.hostel_id) || existingIds.hostels.has(parsed.data.hostel_id)) {
        bundle.duplicates.push({
          sheet: sheetName,
          rowNumber,
          recordId: parsed.data.hostel_id,
          severity: "warning",
          kind: "duplicate",
          message: `Hostel '${parsed.data.hostel_id}' already exists or is duplicated.`,
        });
      }
      seenHostels.add(parsed.data.hostel_id);
      bundle.hostels.push(parsed.data);
    } else if (sLower === "floors") {
      const fid = row.floor_id ?? "";
      const parsed = FloorInputSchema.safeParse({
        floor_id: fid,
        building_id: row.building_id ?? "",
        floor_name: row.floor_name ?? "",
        floor_number:
          row.floor_number && !Number.isNaN(Number(row.floor_number))
            ? Number(row.floor_number)
            : null,
        floor_order:
          row.floor_order && !Number.isNaN(Number(row.floor_order)) ? Number(row.floor_order) : 0,
        verification_status: normalizeVerif(row.verification_status ?? null),
        source_ids: splitSources(row.source_ids ?? null),
        notes: row.notes ?? null,
      });

      if (!parsed.success) {
        bundle.issues.push({
          sheet: sheetName,
          rowNumber,
          recordId: fid || null,
          severity: "error",
          kind: "validation",
          message: parsed.error.issues.map((i) => i.message).join("; "),
        });
        return;
      }

      if (seenFloors.has(parsed.data.floor_id) || existingIds.floors.has(parsed.data.floor_id)) {
        bundle.duplicates.push({
          sheet: sheetName,
          rowNumber,
          recordId: parsed.data.floor_id,
          severity: "warning",
          kind: "duplicate",
          message: `Floor '${parsed.data.floor_id}' already exists or is duplicated.`,
        });
      }
      if (
        !existingIds.buildings.has(parsed.data.building_id) &&
        !seenBuildings.has(parsed.data.building_id)
      ) {
        bundle.missingRelationships.push({
          sheet: sheetName,
          rowNumber,
          recordId: parsed.data.floor_id,
          severity: "error",
          kind: "missing_relationship",
          message: `Floor '${parsed.data.floor_id}' references non-existent building '${parsed.data.building_id}'.`,
        });
      }
      seenFloors.add(parsed.data.floor_id);
      bundle.floors.push(parsed.data);
    } else if (sLower === "rooms" || sLower === "indoor_spaces") {
      const rid = row.room_id ?? row.space_id ?? "";
      const rawBld = row.building_id ?? "";
      const bldId = !MISSING_SET.has(rawBld.toUpperCase()) ? rawBld : "";
      const parsed = RoomInputSchema.safeParse({
        room_id: rid,
        building_id: bldId,
        floor_id: row.floor_id && !MISSING_SET.has(row.floor_id.toUpperCase()) ? row.floor_id : null,
        department_id:
          row.department_id && !MISSING_SET.has(row.department_id.toUpperCase())
            ? row.department_id
            : null,
        room_number: row.room_number ?? "",
        room_name: row.room_name ?? null,
        room_type: row.room_type ?? row.type ?? "Room",
        person_name:
          row.person && !MISSING_SET.has(row.person.toUpperCase()) ? row.person : null,
        evidence: row.evidence ?? row.evidence_note ?? null,
        verification_status: normalizeVerif(row.verification_status ?? null),
        source_ids: splitSources(row.source_ids ?? null),
        notes: row.notes ?? null,
      });

      if (!parsed.success) {
        bundle.issues.push({
          sheet: sheetName,
          rowNumber,
          recordId: rid || null,
          severity: "error",
          kind: "validation",
          message: parsed.error.issues.map((i) => i.message).join("; "),
        });
        return;
      }

      if (seenRooms.has(parsed.data.room_id) || existingIds.rooms.has(parsed.data.room_id)) {
        bundle.duplicates.push({
          sheet: sheetName,
          rowNumber,
          recordId: parsed.data.room_id,
          severity: "warning",
          kind: "duplicate",
          message: `Room '${parsed.data.room_id}' already exists or is duplicated.`,
        });
      }
      if (
        !existingIds.buildings.has(parsed.data.building_id) &&
        !seenBuildings.has(parsed.data.building_id)
      ) {
        bundle.missingRelationships.push({
          sheet: sheetName,
          rowNumber,
          recordId: parsed.data.room_id,
          severity: "error",
          kind: "missing_relationship",
          message: `Room '${parsed.data.room_id}' requires valid building_id (got '${bldId || "MISSING"}').`,
        });
      }
      seenRooms.add(parsed.data.room_id);
      bundle.rooms.push(parsed.data);
    } else if (sLower.includes("poi") || sLower.includes("facilit")) {
      const pid = row.poi_id ?? "";
      const rawBld = row.building_id ?? null;
      const cleanBld =
        rawBld && !MISSING_SET.has(rawBld.toUpperCase()) && rawBld.startsWith("MANIT-")
          ? rawBld.split(" ")[0]
          : null;
      const parsed = FacilityInputSchema.safeParse({
        poi_id: pid,
        name: row.name ?? "",
        facility_type: row.type ?? row.facility_type ?? "Facility",
        building_id: cleanBld,
        verification_status: normalizeVerif(row.verification_status ?? null),
        source_ids: splitSources(row.source_ids ?? null),
        notes: row.note ?? row.notes ?? null,
      });

      if (!parsed.success) {
        bundle.issues.push({
          sheet: sheetName,
          rowNumber,
          recordId: pid || null,
          severity: "error",
          kind: "validation",
          message: parsed.error.issues.map((i) => i.message).join("; "),
        });
        return;
      }

      if (seenFacilities.has(parsed.data.poi_id) || existingIds.facilities.has(parsed.data.poi_id)) {
        bundle.duplicates.push({
          sheet: sheetName,
          rowNumber,
          recordId: parsed.data.poi_id,
          severity: "warning",
          kind: "duplicate",
          message: `Facility '${parsed.data.poi_id}' already exists or is duplicated.`,
        });
      }
      seenFacilities.add(parsed.data.poi_id);
      bundle.facilities.push(parsed.data);
    }
  });
}

export async function parseImportFile(params: {
  buffer: Buffer;
  fileName: string;
  targetHint?: ImportTargetHint;
  existingState: {
    buildings: ManagedBuilding[];
    departments: ManagedDepartment[];
    hostels: ManagedHostel[];
    floors: ManagedFloor[];
    rooms: ManagedRoom[];
    facilities: ManagedFacility[];
  };
}): Promise<ParsedImportBundle> {
  const { buffer, fileName, targetHint = "auto", existingState } = params;
  const lower = fileName.toLowerCase();
  const format: ImportFormat = lower.endsWith(".geojson") || lower.endsWith(".json")
    ? "geojson"
    : lower.endsWith(".csv")
      ? "csv"
      : "xlsx";

  const bundle: ParsedImportBundle = {
    format,
    fileName,
    fileSizeBytes: buffer.byteLength,
    sheetsDetected: [],
    buildings: [],
    departments: [],
    hostels: [],
    floors: [],
    rooms: [],
    facilities: [],
    geometries: [],
    issues: [],
    duplicates: [],
    missingRelationships: [],
    totalRowsParsed: 0,
  };

  const existingIds = {
    buildings: new Set(existingState.buildings.map((b) => b.building_id)),
    departments: new Set(existingState.departments.map((d) => d.department_id)),
    hostels: new Set(existingState.hostels.map((h) => h.hostel_id)),
    floors: new Set(existingState.floors.map((f) => f.floor_id)),
    rooms: new Set(existingState.rooms.map((r) => r.room_id)),
    facilities: new Set(existingState.facilities.map((f) => f.poi_id)),
  };

  if (format === "geojson") {
    const parsedJson = JSON.parse(buffer.toString("utf8")) as {
      type?: string;
      features?: Array<{
        id?: string;
        properties?: Record<string, unknown>;
        geometry?: GeoJsonGeometry;
      }>;
    };
    const features =
      parsedJson.type === "FeatureCollection" && Array.isArray(parsedJson.features)
        ? parsedJson.features
        : [];
    bundle.sheetsDetected = ["GeoJSON Features"];
    features.forEach((feat, idx) => {
      bundle.totalRowsParsed += 1;
      const props = feat.properties ?? {};
      const fid = String(props.osm_id ?? feat.id ?? `feature-${idx + 1}`);
      if (!feat.geometry) {
        bundle.issues.push({
          sheet: "GeoJSON",
          rowNumber: idx + 1,
          recordId: fid,
          severity: "error",
          kind: "geometry",
          message: "Feature is missing geometry.",
        });
        return;
      }
      const gCheck = validateOutdoorGeoJson(feat.geometry);
      if (!gCheck.valid) {
        bundle.issues.push({
          sheet: "GeoJSON",
          rowNumber: idx + 1,
          recordId: fid,
          severity: "error",
          kind: "geometry",
          message: gCheck.errors.join("; "),
        });
        return;
      }
      gCheck.warnings.forEach((w) =>
        bundle.issues.push({
          sheet: "GeoJSON",
          rowNumber: idx + 1,
          recordId: fid,
          severity: "warning",
          kind: "geometry",
          message: w,
        })
      );

      const geomType = feat.geometry.type;
      const entityType =
        geomType === "Point" ? "poi" : geomType === "LineString" ? "path" : "building";
      const entityId = props.building_id ? String(props.building_id) : null;
      if (entityId && !existingIds.buildings.has(entityId)) {
        bundle.missingRelationships.push({
          sheet: "GeoJSON",
          rowNumber: idx + 1,
          recordId: fid,
          severity: "warning",
          kind: "missing_relationship",
          message: `Feature references building_id '${entityId}' which was not found.`,
        });
      }

      bundle.geometries.push({
        id: fid,
        label: props.name ? String(props.name) : null,
        entityType,
        entityId,
        osmId: props.osm_id ? String(props.osm_id) : null,
        geometry: feat.geometry,
      });
    });
    return bundle;
  }

  if (format === "csv") {
    const rows = parseCsvText(buffer.toString("utf8"));
    const inferredSheet =
      targetHint !== "auto"
        ? targetHint
        : lower.includes("building")
          ? "Buildings"
          : lower.includes("department")
            ? "Departments"
            : lower.includes("hostel")
              ? "Hostels"
              : lower.includes("floor")
                ? "Floors"
                : lower.includes("room")
                  ? "Rooms"
                  : lower.includes("poi") || lower.includes("facilit")
                    ? "POIs_Facilities"
                    : "Buildings";
    bundle.sheetsDetected = [inferredSheet];
    processSheetRows(inferredSheet, rows, bundle, existingIds);
    return bundle;
  }

  // XLSX parsing via ExcelJS
  const wb = new ExcelJS.Workbook();
  const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  await wb.xlsx.load(ab);

  wb.eachSheet((ws) => {
    const sName = ws.name;
    if (sName.toUpperCase() === "README") return;
    bundle.sheetsDetected.push(sName);
    const headers: string[] = [];
    const sheetRows: Record<string, string | null>[] = [];

    ws.eachRow({ includeEmpty: false }, (row, rowIdx) => {
      const values = row.values as unknown[];
      if (rowIdx === 1) {
        for (let c = 1; c < values.length; c += 1) {
          headers[c] = cleanStr(values[c]) ?? `col_${c}`;
        }
        return;
      }
      const record: Record<string, string | null> = {};
      let hasAny = false;
      for (let c = 1; c < headers.length; c += 1) {
        const key = headers[c];
        if (!key) continue;
        const val = cleanStr(values[c] ?? null);
        if (val !== null) hasAny = true;
        record[key] = val;
      }
      if (hasAny) sheetRows.push(record);
    });

    processSheetRows(sName, sheetRows, bundle, existingIds);
  });

  return bundle;
}

export async function exportCampusWorkbook(state: {
  buildings: ManagedBuilding[];
  departments: ManagedDepartment[];
  hostels: ManagedHostel[];
  floors: ManagedFloor[];
  rooms: ManagedRoom[];
  facilities: ManagedFacility[];
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "MANIT Digital Campus Map Admin";
  wb.created = new Date();

  const bSheet = wb.addWorksheet("Buildings");
  bSheet.columns = [
    { header: "building_id", key: "building_id" },
    { header: "name", key: "name" },
    { header: "common_name", key: "common_name" },
    { header: "category", key: "category" },
    { header: "floors_declared", key: "floors_declared" },
    { header: "verification_status", key: "verification_status" },
    { header: "osm_source_id", key: "osm_source_id" },
    { header: "publish_status", key: "publish_status" },
  ];
  state.buildings.forEach((b) => bSheet.addRow(b));

  const dSheet = wb.addWorksheet("Departments");
  dSheet.columns = [
    { header: "department_id", key: "department_id" },
    { header: "name", key: "name" },
    { header: "dept_type", key: "dept_type" },
    { header: "building_id", key: "building_id" },
    { header: "verification_status", key: "verification_status" },
    { header: "publish_status", key: "publish_status" },
  ];
  state.departments.forEach((d) => dSheet.addRow(d));

  const hSheet = wb.addWorksheet("Hostels");
  hSheet.columns = [
    { header: "hostel_id", key: "hostel_id" },
    { header: "hostel_number", key: "hostel_number" },
    { header: "official_name", key: "official_name" },
    { header: "gender", key: "gender" },
    { header: "building_id", key: "building_id" },
    { header: "verification_status", key: "verification_status" },
    { header: "publish_status", key: "publish_status" },
  ];
  state.hostels.forEach((h) => hSheet.addRow(h));

  const fSheet = wb.addWorksheet("Floors");
  fSheet.columns = [
    { header: "floor_id", key: "floor_id" },
    { header: "building_id", key: "building_id" },
    { header: "floor_name", key: "floor_name" },
    { header: "floor_order", key: "floor_order" },
    { header: "local_width", key: "local_width" },
    { header: "local_height", key: "local_height" },
    { header: "publish_status", key: "publish_status" },
  ];
  state.floors.forEach((f) => fSheet.addRow(f));

  const rSheet = wb.addWorksheet("Rooms");
  rSheet.columns = [
    { header: "room_id", key: "room_id" },
    { header: "building_id", key: "building_id" },
    { header: "floor_id", key: "floor_id" },
    { header: "department_id", key: "department_id" },
    { header: "room_number", key: "room_number" },
    { header: "room_name", key: "room_name" },
    { header: "room_type", key: "room_type" },
    { header: "verification_status", key: "verification_status" },
    { header: "publish_status", key: "publish_status" },
  ];
  state.rooms.forEach((r) => rSheet.addRow(r));

  const facSheet = wb.addWorksheet("Facilities");
  facSheet.columns = [
    { header: "poi_id", key: "poi_id" },
    { header: "name", key: "name" },
    { header: "facility_type", key: "facility_type" },
    { header: "building_id", key: "building_id" },
    { header: "verification_status", key: "verification_status" },
    { header: "publish_status", key: "publish_status" },
  ];
  state.facilities.forEach((fac) => facSheet.addRow(fac));

  const arrayBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}
