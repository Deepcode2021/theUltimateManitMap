import type { GeoJsonGeometry, GeometryOriginKind, IndoorLocalGeom } from "./types";

export interface GeometryValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

const MANIT_SANITY_BOUNDS = {
  minLon: 77.35,
  maxLon: 77.47,
  minLat: 23.16,
  maxLat: 23.27,
};

function isFiniteCoordPair(pt: unknown): pt is [number, number] {
  return (
    Array.isArray(pt) &&
    pt.length >= 2 &&
    typeof pt[0] === "number" &&
    typeof pt[1] === "number" &&
    Number.isFinite(pt[0]) &&
    Number.isFinite(pt[1]) &&
    pt[0] >= -180 &&
    pt[0] <= 180 &&
    pt[1] >= -90 &&
    pt[1] <= 90
  );
}

function checkCampusProximity(lon: number, lat: number): string | null {
  if (
    lon < MANIT_SANITY_BOUNDS.minLon ||
    lon > MANIT_SANITY_BOUNDS.maxLon ||
    lat < MANIT_SANITY_BOUNDS.minLat ||
    lat > MANIT_SANITY_BOUNDS.maxLat
  ) {
    return `Coordinate [${lon.toFixed(5)}, ${lat.toFixed(5)}] lies outside the Bhopal/MANIT reference bounding box.`;
  }
  return null;
}

function segmentsIntersect(
  a1: [number, number],
  a2: [number, number],
  b1: [number, number],
  b2: [number, number]
): boolean {
  const ccw = (p1: [number, number], p2: [number, number], p3: [number, number]) =>
    (p3[1] - p1[1]) * (p2[0] - p1[0]) > (p2[1] - p1[1]) * (p3[0] - p1[0]);

  return (
    ccw(a1, b1, b2) !== ccw(a2, b1, b2) &&
    ccw(a1, a2, b1) !== ccw(a1, a2, b2)
  );
}

function ringHasSelfIntersection(ring: [number, number][]): boolean {
  const edgeCount = ring.length - 1;
  if (edgeCount < 4) return false;
  for (let i = 0; i < edgeCount; i += 1) {
    for (let j = i + 2; j < edgeCount; j += 1) {
      if (i === 0 && j === edgeCount - 1) continue;
      if (segmentsIntersect(ring[i], ring[i + 1], ring[j], ring[j + 1])) {
        return true;
      }
    }
  }
  return false;
}

function validatePolygonRings(rings: unknown, label: string, errors: string[], warnings: string[]) {
  if (!Array.isArray(rings) || rings.length === 0) {
    errors.push(`${label}: polygon must have at least one exterior ring.`);
    return;
  }

  for (let rIdx = 0; rIdx < rings.length; rIdx += 1) {
    const ring = rings[rIdx];
    if (!Array.isArray(ring) || ring.length < 4) {
      errors.push(`${label} ring ${rIdx}: must contain at least 4 coordinates (closed loop).`);
      continue;
    }

    const validCoords: [number, number][] = [];
    for (const pt of ring) {
      if (!isFiniteCoordPair(pt)) {
        errors.push(`${label} ring ${rIdx}: invalid [lon, lat] coordinate.`);
        return;
      }
      validCoords.push([pt[0], pt[1]]);
    }

    const first = validCoords[0];
    const last = validCoords[validCoords.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      errors.push(`${label} ring ${rIdx}: first and last coordinates must match to close ring.`);
    }

    // Shoelace signed area check
    let area = 0;
    for (let i = 0; i < validCoords.length - 1; i += 1) {
      area +=
        validCoords[i][0] * validCoords[i + 1][1] -
        validCoords[i + 1][0] * validCoords[i][1];
    }
    if (Math.abs(area) < 1e-12) {
      errors.push(`${label} ring ${rIdx}: polygon area is zero or degenerate.`);
    }

    if (ringHasSelfIntersection(validCoords)) {
      errors.push(`${label} ring ${rIdx}: polygon edges self-intersect (invalid topology).`);
    }

    const proxWarn = checkCampusProximity(first[0], first[1]);
    if (proxWarn && !warnings.includes(proxWarn)) warnings.push(proxWarn);
  }
}

export function validateOutdoorGeoJson(geom: GeoJsonGeometry): GeometryValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!geom || typeof geom !== "object") {
    return { valid: false, errors: ["Geometry object is required."], warnings };
  }

  if (geom.type === "Point") {
    if (!isFiniteCoordPair(geom.coordinates)) {
      errors.push("Point geometry requires valid finite [lon, lat] coordinates.");
    } else {
      const warn = checkCampusProximity(geom.coordinates[0], geom.coordinates[1]);
      if (warn) warnings.push(warn);
    }
  } else if (geom.type === "LineString") {
    const coords = geom.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) {
      errors.push("LineString requires at least 2 coordinate vertices.");
    } else {
      for (const pt of coords) {
        if (!isFiniteCoordPair(pt)) {
          errors.push("LineString contains invalid [lon, lat] coordinate.");
          break;
        }
      }
      if (errors.length === 0 && coords.length === 2) {
        const [a, b] = coords as [number, number][];
        if (a[0] === b[0] && a[1] === b[1]) {
          errors.push("LineString endpoints cannot be identical (zero length).");
        }
      }
      if (errors.length === 0) {
        const first = coords[0] as [number, number];
        const warn = checkCampusProximity(first[0], first[1]);
        if (warn) warnings.push(warn);
      }
    }
  } else if (geom.type === "Polygon") {
    validatePolygonRings(geom.coordinates, "Polygon", errors, warnings);
  } else if (geom.type === "MultiPolygon") {
    if (!Array.isArray(geom.coordinates) || geom.coordinates.length === 0) {
      errors.push("MultiPolygon must contain at least one polygon.");
    } else {
      geom.coordinates.forEach((poly, idx) =>
        validatePolygonRings(poly, `MultiPolygon[${idx}]`, errors, warnings)
      );
    }
  } else {
    errors.push(`Unsupported geometry type: ${String((geom as { type?: unknown }).type)}`);
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function validateFloorLocalGeometry(
  localGeom: IndoorLocalGeom,
  localWidth: number,
  localHeight: number
): GeometryValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!localGeom || !Array.isArray(localGeom.points) || localGeom.points.length === 0) {
    return { valid: false, errors: ["Indoor geometry requires at least one [x, y] point."], warnings };
  }

  if (localGeom.kind === "polygon" && localGeom.points.length < 3) {
    errors.push("Indoor room/corridor polygon requires at least 3 floor-local vertices.");
  }
  if (localGeom.kind === "polyline" && localGeom.points.length < 2) {
    errors.push("Indoor corridor line requires at least 2 floor-local vertices.");
  }

  for (const pt of localGeom.points) {
    if (!Array.isArray(pt) || pt.length < 2 || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
      errors.push("Indoor geometry contains non-numeric floor-local coordinates.");
      break;
    }
    if (pt[0] < 0 || pt[0] > localWidth || pt[1] < 0 || pt[1] > localHeight) {
      errors.push(
        `Indoor coordinate [${pt[0]}, ${pt[1]}] exceeds floor-local canvas bounds (0..${localWidth}, 0..${localHeight}).`
      );
      break;
    }
  }

  return { valid: errors.length === 0, errors, warnings };
}

export function assertOsmOriginalProtected(originKind: GeometryOriginKind): void {
  if (originKind === "osm_original") {
    throw new Error(
      "Source protection rule: original OpenStreetMap geometry cannot be overwritten or deleted. Create an application-managed geometry layer instead."
    );
  }
}
