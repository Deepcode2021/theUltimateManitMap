import type { GeoJsonGeometry } from "../types";
import { validateOutdoorGeoJson } from "../geometry";

export type LngLat = [number, number];
export type XY = [number, number];

export const MANIT_REF_ORIGIN: LngLat = [77.4083382, 23.2142858];

const METERS_PER_DEG_LAT = 110574.0;
const EARTH_RADIUS_M = 6371000.0;
const EPS = 1e-7;

export interface GeometryMeasurementSummary {
  kind: GeoJsonGeometry["type"];
  vertexCount: number;
  lengthMeters: number;
  perimeterMeters: number;
  areaSqMeters: number;
  areaSqFeet: number;
  areaHectares: number;
  bbox: [number, number, number, number] | null;
  centroid: LngLat | null;
}

export interface SnapConfig {
  enabled: boolean;
  tolerancePx: number;
  toleranceMeters: number;
  snapToVertices: boolean;
  snapToEdges: boolean;
  snapToBuildings: boolean;
  snapToRoads: boolean;
  snapToCanvas: boolean;
  snapToGrid: boolean;
  gridSpacingMeters: number;
}

export const DEFAULT_SNAP_CONFIG: SnapConfig = {
  enabled: true,
  tolerancePx: 14,
  toleranceMeters: 12,
  snapToVertices: true,
  snapToEdges: true,
  snapToBuildings: true,
  snapToRoads: true,
  snapToCanvas: true,
  snapToGrid: false,
  gridSpacingMeters: 10,
};

export interface SnapTargetSource {
  id: string;
  kind: "canvas" | "building" | "road" | "path";
  geometry: GeoJsonGeometry;
}

export interface SnapHit {
  coordinate: LngLat;
  kind: "vertex" | "edge" | "grid";
  sourceKind: SnapTargetSource["kind"] | "grid";
  sourceId: string | null;
  distanceMeters: number;
}

function metersPerDegLon(latDeg: number): number {
  return 111320.0 * Math.cos((latDeg * Math.PI) / 180);
}

export function projectToLocalMeters(
  pt: LngLat,
  origin: LngLat = MANIT_REF_ORIGIN
): XY {
  const mLon = metersPerDegLon(origin[1]);
  return [(pt[0] - origin[0]) * mLon, (pt[1] - origin[1]) * METERS_PER_DEG_LAT];
}

export function unprojectFromLocalMeters(
  xy: XY,
  origin: LngLat = MANIT_REF_ORIGIN
): LngLat {
  const mLon = metersPerDegLon(origin[1]);
  return [
    Number((origin[0] + xy[0] / mLon).toFixed(7)),
    Number((origin[1] + xy[1] / METERS_PER_DEG_LAT).toFixed(7)),
  ];
}

export function haversineDistanceMeters(a: LngLat, b: LngLat): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function calculatePolylineLengthMeters(coords: LngLat[]): number {
  let total = 0;
  for (let i = 0; i < coords.length - 1; i += 1) {
    total += haversineDistanceMeters(coords[i], coords[i + 1]);
  }
  return total;
}

export function calculateRingAreaSqMeters(ring: LngLat[]): number {
  if (ring.length < 4) return 0;
  const origin = ring[0];
  const pts = ring.map((p) => projectToLocalMeters(p, origin));
  let area2 = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    area2 += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
  }
  return Math.abs(area2) / 2;
}

export function calculatePolygonAreaSqMeters(rings: LngLat[][]): number {
  if (rings.length === 0) return 0;
  let area = calculateRingAreaSqMeters(rings[0]);
  for (let i = 1; i < rings.length; i += 1) {
    area = Math.max(0, area - calculateRingAreaSqMeters(rings[i]));
  }
  return area;
}

export function computeGeometryCentroidLngLat(geom: GeoJsonGeometry): LngLat | null {
  if (geom.type === "Point") {
    const c = geom.coordinates as LngLat;
    return Array.isArray(c) && c.length >= 2 ? [c[0], c[1]] : null;
  }
  if (geom.type === "LineString") {
    const coords = geom.coordinates as LngLat[];
    if (coords.length === 0) return null;
    const sx = coords.reduce((acc, p) => acc + p[0], 0);
    const sy = coords.reduce((acc, p) => acc + p[1], 0);
    return [Number((sx / coords.length).toFixed(7)), Number((sy / coords.length).toFixed(7))];
  }
  const ring =
    geom.type === "Polygon"
      ? (geom.coordinates as LngLat[][])[0]
      : (geom.coordinates as LngLat[][][])[0]?.[0];
  if (!ring || ring.length < 2) return null;
  const open = ring.slice(0, ring.length - 1);
  if (open.length === 0) return null;
  const sx = open.reduce((acc, p) => acc + p[0], 0);
  const sy = open.reduce((acc, p) => acc + p[1], 0);
  return [Number((sx / open.length).toFixed(7)), Number((sy / open.length).toFixed(7))];
}

export function computeGeometryBbox(
  geometries: Array<GeoJsonGeometry | null | undefined>
): [number, number, number, number] | null {
  const pts: LngLat[] = [];
  const walk = (node: unknown) => {
    if (!Array.isArray(node)) return;
    if (
      node.length >= 2 &&
      typeof node[0] === "number" &&
      typeof node[1] === "number" &&
      Number.isFinite(node[0]) &&
      Number.isFinite(node[1])
    ) {
      pts.push([node[0], node[1]]);
      return;
    }
    for (const c of node) walk(c);
  };
  for (const g of geometries) {
    if (g?.coordinates) walk(g.coordinates);
  }
  if (pts.length === 0) return null;
  let minX = pts[0][0];
  let maxX = pts[0][0];
  let minY = pts[0][1];
  let maxY = pts[0][1];
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

export function measureGeometry(geom: GeoJsonGeometry): GeometryMeasurementSummary {
  const bbox = computeGeometryBbox([geom]);
  const centroid = computeGeometryCentroidLngLat(geom);

  if (geom.type === "Point") {
    return {
      kind: "Point",
      vertexCount: 1,
      lengthMeters: 0,
      perimeterMeters: 0,
      areaSqMeters: 0,
      areaSqFeet: 0,
      areaHectares: 0,
      bbox,
      centroid,
    };
  }

  if (geom.type === "LineString") {
    const coords = geom.coordinates as LngLat[];
    const lengthMeters = calculatePolylineLengthMeters(coords);
    return {
      kind: "LineString",
      vertexCount: coords.length,
      lengthMeters,
      perimeterMeters: lengthMeters,
      areaSqMeters: 0,
      areaSqFeet: 0,
      areaHectares: 0,
      bbox,
      centroid,
    };
  }

  if (geom.type === "Polygon") {
    const rings = geom.coordinates as LngLat[][];
    const outer = rings[0] ?? [];
    const perimeterMeters = calculatePolylineLengthMeters(outer);
    const areaSqMeters = calculatePolygonAreaSqMeters(rings);
    return {
      kind: "Polygon",
      vertexCount: Math.max(0, outer.length - 1),
      lengthMeters: perimeterMeters,
      perimeterMeters,
      areaSqMeters,
      areaSqFeet: areaSqMeters * 10.7639104,
      areaHectares: areaSqMeters / 10000,
      bbox,
      centroid,
    };
  }

  const polys = geom.coordinates as LngLat[][][];
  let totalArea = 0;
  let totalPerim = 0;
  let totalVerts = 0;
  for (const rings of polys) {
    totalArea += calculatePolygonAreaSqMeters(rings);
    const outer = rings[0] ?? [];
    totalPerim += calculatePolylineLengthMeters(outer);
    totalVerts += Math.max(0, outer.length - 1);
  }
  return {
    kind: "MultiPolygon",
    vertexCount: totalVerts,
    lengthMeters: totalPerim,
    perimeterMeters: totalPerim,
    areaSqMeters: totalArea,
    areaSqFeet: totalArea * 10.7639104,
    areaHectares: totalArea / 10000,
    bbox,
    centroid,
  };
}

function mapCoords(geom: GeoJsonGeometry, fn: (pt: LngLat) => LngLat): GeoJsonGeometry {
  if (geom.type === "Point") {
    return { type: "Point", coordinates: fn(geom.coordinates as LngLat) };
  }
  if (geom.type === "LineString") {
    return {
      type: "LineString",
      coordinates: (geom.coordinates as LngLat[]).map(fn),
    };
  }
  if (geom.type === "Polygon") {
    return {
      type: "Polygon",
      coordinates: (geom.coordinates as LngLat[][]).map((ring) => ring.map(fn)),
    };
  }
  return {
    type: "MultiPolygon",
    coordinates: (geom.coordinates as LngLat[][][]).map((poly) =>
      poly.map((ring) => ring.map(fn))
    ),
  };
}

export function translateGeometryMeters(
  geom: GeoJsonGeometry,
  dxMeters: number,
  dyMeters: number
): GeoJsonGeometry {
  const origin = computeGeometryCentroidLngLat(geom) ?? MANIT_REF_ORIGIN;
  return mapCoords(geom, (pt) => {
    const [x, y] = projectToLocalMeters(pt, origin);
    return unprojectFromLocalMeters([x + dxMeters, y + dyMeters], origin);
  });
}

export function rotateGeometryDegrees(
  geom: GeoJsonGeometry,
  angleDegrees: number,
  pivot?: LngLat
): GeoJsonGeometry {
  const origin = pivot ?? computeGeometryCentroidLngLat(geom) ?? MANIT_REF_ORIGIN;
  const rad = (-angleDegrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return mapCoords(geom, (pt) => {
    const [x, y] = projectToLocalMeters(pt, origin);
    return unprojectFromLocalMeters([x * cos - y * sin, x * sin + y * cos], origin);
  });
}

export function scaleGeometry(
  geom: GeoJsonGeometry,
  scaleX: number,
  scaleY = scaleX,
  pivot?: LngLat
): GeoJsonGeometry {
  if (scaleX <= 0 || scaleY <= 0) {
    throw new Error("Scale factors must be positive.");
  }
  const origin = pivot ?? computeGeometryCentroidLngLat(geom) ?? MANIT_REF_ORIGIN;
  return mapCoords(geom, (pt) => {
    const [x, y] = projectToLocalMeters(pt, origin);
    return unprojectFromLocalMeters([x * scaleX, y * scaleY], origin);
  });
}

export function insertVertexOnEdge(
  geom: GeoJsonGeometry,
  edgeIndex: number
): GeoJsonGeometry {
  if (geom.type === "LineString") {
    const coords = [...(geom.coordinates as LngLat[])];
    if (edgeIndex < 0 || edgeIndex >= coords.length - 1) return geom;
    const a = coords[edgeIndex];
    const b = coords[edgeIndex + 1];
    coords.splice(edgeIndex + 1, 0, [
      Number(((a[0] + b[0]) / 2).toFixed(7)),
      Number(((a[1] + b[1]) / 2).toFixed(7)),
    ]);
    return { type: "LineString", coordinates: coords };
  }
  if (geom.type === "Polygon") {
    const rings = (geom.coordinates as LngLat[][]).map((r) => [...r]);
    const outer = rings[0];
    if (!outer || outer.length < 4 || edgeIndex < 0 || edgeIndex >= outer.length - 1) {
      return geom;
    }
    const a = outer[edgeIndex];
    const b = outer[edgeIndex + 1];
    outer.splice(edgeIndex + 1, 0, [
      Number(((a[0] + b[0]) / 2).toFixed(7)),
      Number(((a[1] + b[1]) / 2).toFixed(7)),
    ]);
    rings[0] = outer;
    return { type: "Polygon", coordinates: rings };
  }
  return geom;
}

export function deleteVertexFromGeometry(
  geom: GeoJsonGeometry,
  vertexIndex: number
): GeoJsonGeometry {
  if (geom.type === "LineString") {
    const coords = [...(geom.coordinates as LngLat[])];
    if (coords.length <= 2) {
      throw new Error("LineString must retain at least 2 vertices.");
    }
    if (vertexIndex < 0 || vertexIndex >= coords.length) return geom;
    coords.splice(vertexIndex, 1);
    return { type: "LineString", coordinates: coords };
  }
  if (geom.type === "Polygon") {
    const rings = (geom.coordinates as LngLat[][]).map((r) => [...r]);
    const outer = rings[0];
    if (!outer || outer.length <= 4) {
      throw new Error("Polygon must retain at least 3 distinct vertices.");
    }
    const open = outer.slice(0, outer.length - 1);
    if (vertexIndex < 0 || vertexIndex >= open.length) return geom;
    open.splice(vertexIndex, 1);
    open.push([...open[0]] as LngLat);
    rings[0] = open;
    return { type: "Polygon", coordinates: rings };
  }
  return geom;
}

export function updateVertexCoordinate(
  geom: GeoJsonGeometry,
  vertexIndex: number,
  nextCoord: LngLat
): GeoJsonGeometry {
  if (geom.type === "Point") {
    return { type: "Point", coordinates: nextCoord };
  }
  if (geom.type === "LineString") {
    const coords = [...(geom.coordinates as LngLat[])];
    if (vertexIndex < 0 || vertexIndex >= coords.length) return geom;
    coords[vertexIndex] = nextCoord;
    return { type: "LineString", coordinates: coords };
  }
  if (geom.type === "Polygon") {
    const rings = (geom.coordinates as LngLat[][]).map((r) => [...r]);
    const outer = rings[0];
    const openCount = outer.length - 1;
    if (vertexIndex < 0 || vertexIndex >= openCount) return geom;
    outer[vertexIndex] = nextCoord;
    if (vertexIndex === 0) {
      outer[outer.length - 1] = [...nextCoord];
    }
    rings[0] = outer;
    return { type: "Polygon", coordinates: rings };
  }
  return geom;
}

// ---- Grid Overlay & Snapping ----

export function snapCoordToLocalGrid(
  pt: LngLat,
  spacingMeters: number,
  origin: LngLat = MANIT_REF_ORIGIN
): LngLat {
  const step = Math.max(1, spacingMeters);
  const [x, y] = projectToLocalMeters(pt, origin);
  const sx = Math.round(x / step) * step;
  const sy = Math.round(y / step) * step;
  return unprojectFromLocalMeters([sx, sy], origin);
}

export function generateLocalGridGeoJson(
  center: LngLat,
  spacingMeters: number,
  halfExtentMeters = 600,
  origin: LngLat = MANIT_REF_ORIGIN
) {
  const step = Math.max(2, spacingMeters);
  const [cx, cy] = projectToLocalMeters(center, origin);
  const startX = Math.floor((cx - halfExtentMeters) / step) * step;
  const endX = Math.ceil((cx + halfExtentMeters) / step) * step;
  const startY = Math.floor((cy - halfExtentMeters) / step) * step;
  const endY = Math.ceil((cy + halfExtentMeters) / step) * step;

  const features: Array<{
    type: "Feature";
    properties: { axis: "x" | "y" };
    geometry: { type: "LineString"; coordinates: LngLat[] };
  }> = [];

  for (let x = startX; x <= endX; x += step) {
    features.push({
      type: "Feature",
      properties: { axis: "x" },
      geometry: {
        type: "LineString",
        coordinates: [
          unprojectFromLocalMeters([x, startY], origin),
          unprojectFromLocalMeters([x, endY], origin),
        ],
      },
    });
  }
  for (let y = startY; y <= endY; y += step) {
    features.push({
      type: "Feature",
      properties: { axis: "y" },
      geometry: {
        type: "LineString",
        coordinates: [
          unprojectFromLocalMeters([startX, y], origin),
          unprojectFromLocalMeters([endX, y], origin),
        ],
      },
    });
  }

  return { type: "FeatureCollection" as const, features };
}

function closestPointOnSegmentXY(p: XY, a: XY, b: XY): XY {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-12) return [a[0], a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return [a[0] + t * dx, a[1] + t * dy];
}

function extractGeometryRingsAndLines(geom: GeoJsonGeometry): LngLat[][] {
  if (geom.type === "Point") return [[geom.coordinates as LngLat]];
  if (geom.type === "LineString") return [geom.coordinates as LngLat[]];
  if (geom.type === "Polygon") return geom.coordinates as LngLat[][];
  const out: LngLat[][] = [];
  for (const poly of geom.coordinates as LngLat[][][]) {
    for (const r of poly) out.push(r);
  }
  return out;
}

export function findClosestSnapHit(
  cursor: LngLat,
  targets: SnapTargetSource[],
  config: SnapConfig,
  projectPx?: (lng: number, lat: number) => { x: number; y: number }
): SnapHit | null {
  if (!config.enabled) return null;

  const cursorXY = projectToLocalMeters(cursor, cursor);
  const cursorPx = projectPx ? projectPx(cursor[0], cursor[1]) : null;
  let bestVertex: SnapHit | null = null;
  let bestEdge: SnapHit | null = null;

  const withinTolerance = (cand: LngLat, distM: number) => {
    if (cursorPx && projectPx) {
      const p = projectPx(cand[0], cand[1]);
      const pxDist = Math.hypot(p.x - cursorPx.x, p.y - cursorPx.y);
      return pxDist <= config.tolerancePx;
    }
    return distM <= config.toleranceMeters;
  };

  for (const src of targets) {
    if (src.kind === "canvas" && !config.snapToCanvas) continue;
    if (src.kind === "building" && !config.snapToBuildings) continue;
    if ((src.kind === "road" || src.kind === "path") && !config.snapToRoads) continue;

    const chains = extractGeometryRingsAndLines(src.geometry);
    for (const chain of chains) {
      if (config.snapToVertices) {
        for (const v of chain) {
          const [vx, vy] = projectToLocalMeters(v, cursor);
          const distM = Math.hypot(vx - cursorXY[0], vy - cursorXY[1]);
          if (withinTolerance(v, distM) && (!bestVertex || distM < bestVertex.distanceMeters)) {
            bestVertex = {
              coordinate: v,
              kind: "vertex",
              sourceKind: src.kind,
              sourceId: src.id,
              distanceMeters: distM,
            };
          }
        }
      }

      if (config.snapToEdges && chain.length >= 2) {
        for (let i = 0; i < chain.length - 1; i += 1) {
          const aXY = projectToLocalMeters(chain[i], cursor);
          const bXY = projectToLocalMeters(chain[i + 1], cursor);
          const nearXY = closestPointOnSegmentXY(cursorXY, aXY, bXY);
          const distM = Math.hypot(nearXY[0] - cursorXY[0], nearXY[1] - cursorXY[1]);
          const nearLngLat = unprojectFromLocalMeters(nearXY, cursor);
          if (withinTolerance(nearLngLat, distM) && (!bestEdge || distM < bestEdge.distanceMeters)) {
            bestEdge = {
              coordinate: nearLngLat,
              kind: "edge",
              sourceKind: src.kind,
              sourceId: src.id,
              distanceMeters: distM,
            };
          }
        }
      }
    }
  }

  // Prefer snapping directly onto a vertex over edge when both are within tolerance
  if (bestVertex) return bestVertex;
  if (bestEdge) return bestEdge;

  if (config.snapToGrid) {
    const snapped = snapCoordToLocalGrid(cursor, config.gridSpacingMeters);
    const distM = haversineDistanceMeters(cursor, snapped);
    return {
      coordinate: snapped,
      kind: "grid",
      sourceKind: "grid",
      sourceId: null,
      distanceMeters: distM,
    };
  }

  return null;
}

// ---- Planar Polygon Split & Polygon Merge (Local Tangent Meters) ----

function signedAreaXY(ring: XY[]): number {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return a / 2;
}

function ensureCCWXY(ring: XY[]): XY[] {
  const closed = closeRingXY(ring);
  return signedAreaXY(closed) >= 0 ? closed : [...closed].reverse();
}

function closeRingXY(ring: XY[]): XY[] {
  const clean: XY[] = [];
  for (const pt of ring) {
    const prev = clean[clean.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > EPS) {
      clean.push([pt[0], pt[1]]);
    }
  }
  if (clean.length >= 2) {
    const f = clean[0];
    const l = clean[clean.length - 1];
    if (Math.hypot(f[0] - l[0], f[1] - l[1]) <= EPS) {
      clean[clean.length - 1] = [f[0], f[1]];
    } else {
      clean.push([f[0], f[1]]);
    }
  }
  return clean;
}

function pointInRingXY(pt: XY, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    const intersect =
      y1 > pt[1] !== y2 > pt[1] &&
      pt[0] < ((x2 - x1) * (pt[1] - y1)) / (y2 - y1 + 1e-18) + x1;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygonXY(pt: XY, rings: XY[][]): boolean {
  if (rings.length === 0 || !pointInRingXY(pt, rings[0])) return false;
  for (let i = 1; i < rings.length; i += 1) {
    if (pointInRingXY(pt, rings[i])) return false;
  }
  return true;
}

function segmentIntersectionParams(
  a1: XY,
  a2: XY,
  b1: XY,
  b2: XY
): { tA: number; tB: number; point: XY } | null {
  const rx = a2[0] - a1[0];
  const ry = a2[1] - a1[1];
  const sx = b2[0] - b1[0];
  const sy = b2[1] - b1[1];
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-10) return null;

  const qpx = b1[0] - a1[0];
  const qpy = b1[1] - a1[1];
  const tA = (qpx * sy - qpy * sx) / denom;
  const tB = (qpx * ry - qpy * rx) / denom;

  if (tA >= -1e-6 && tA <= 1 + 1e-6 && tB >= -1e-6 && tB <= 1 + 1e-6) {
    const ctA = Math.max(0, Math.min(1, tA));
    const ctB = Math.max(0, Math.min(1, tB));
    return {
      tA: ctA,
      tB: ctB,
      point: [a1[0] + ctA * rx, a1[1] + ctA * ry],
    };
  }
  return null;
}

function sliceOpenRingPath(openVerts: XY[], startEdgeIdx: number, endEdgeIdx: number): XY[] {
  const n = openVerts.length;
  const out: XY[] = [];
  let idx = (startEdgeIdx + 1) % n;
  const stop = (endEdgeIdx + 1) % n;
  let guard = 0;
  while (idx !== stop && guard <= n + 2) {
    out.push(openVerts[idx]);
    idx = (idx + 1) % n;
    guard += 1;
  }
  return out;
}

function extractCutSubPolyline(
  cutPts: XY[],
  hitStart: { cutSegIdx: number; cutT: number; point: XY },
  hitEnd: { cutSegIdx: number; cutT: number; point: XY }
): XY[] {
  const startParam = hitStart.cutSegIdx + hitStart.cutT;
  const endParam = hitEnd.cutSegIdx + hitEnd.cutT;
  const forward = startParam <= endParam;
  const low = forward ? hitStart : hitEnd;
  const high = forward ? hitEnd : hitStart;

  const pts: XY[] = [low.point];
  for (let s = low.cutSegIdx + 1; s <= high.cutSegIdx; s += 1) {
    pts.push(cutPts[s]);
  }
  pts.push(high.point);
  return forward ? pts : pts.reverse();
}

export function splitPolygonByLine(
  polygon: GeoJsonGeometry,
  cutLine: GeoJsonGeometry
): { ok: true; polygons: [GeoJsonGeometry, GeoJsonGeometry] } | { ok: false; error: string } {
  if (polygon.type !== "Polygon") {
    return { ok: false, error: "Split requires a single Polygon selection." };
  }
  if (cutLine.type !== "LineString") {
    return { ok: false, error: "Split requires a LineString cut line." };
  }

  const rings = polygon.coordinates as LngLat[][];
  const outerLngLat = rings[0];
  const cutLngLat = cutLine.coordinates as LngLat[];
  if (!outerLngLat || outerLngLat.length < 4 || cutLngLat.length < 2) {
    return { ok: false, error: "Invalid polygon or cut line coordinates." };
  }

  const origin = computeGeometryCentroidLngLat(polygon) ?? MANIT_REF_ORIGIN;
  const outerXY = ensureCCWXY(outerLngLat.map((p) => projectToLocalMeters(p, origin)));
  const holesXY = rings.slice(1).map((h) => closeRingXY(h.map((p) => projectToLocalMeters(p, origin))));
  const cutXY = cutLngLat.map((p) => projectToLocalMeters(p, origin));
  const openVerts = outerXY.slice(0, outerXY.length - 1);
  const edgeCount = openVerts.length;

  interface RingCrossing {
    ringEdgeIdx: number;
    ringT: number;
    cutSegIdx: number;
    cutT: number;
    point: XY;
  }

  const rawCrossings: RingCrossing[] = [];
  for (let cIdx = 0; cIdx < cutXY.length - 1; cIdx += 1) {
    for (let rIdx = 0; rIdx < edgeCount; rIdx += 1) {
      const hit = segmentIntersectionParams(
        cutXY[cIdx],
        cutXY[cIdx + 1],
        outerXY[rIdx],
        outerXY[rIdx + 1]
      );
      if (hit) {
        rawCrossings.push({
          ringEdgeIdx: rIdx,
          ringT: hit.tB,
          cutSegIdx: cIdx,
          cutT: hit.tA,
          point: hit.point,
        });
      }
    }
  }

  // Deduplicate crossings hitting the same shared vertex
  const crossings: RingCrossing[] = [];
  for (const cr of rawCrossings.sort(
    (a, b) => a.cutSegIdx + a.cutT - (b.cutSegIdx + b.cutT)
  )) {
    const dup = crossings.some(
      (prev) => Math.hypot(prev.point[0] - cr.point[0], prev.point[1] - cr.point[1]) < 0.05
    );
    if (!dup) crossings.push(cr);
  }

  if (crossings.length !== 2) {
    return {
      ok: false,
      error: `Cut line must enter and exit the polygon exterior boundary at cleanly 2 points (found ${crossings.length}).`,
    };
  }

  const [c1, c2] = crossings;
  // Walk perimeter from c1 -> c2 (CCW), then cut polyline back c2 -> c1
  const pathA: XY[] = [
    c1.point,
    ...(c1.ringEdgeIdx === c2.ringEdgeIdx && c1.ringT < c2.ringT
      ? []
      : sliceOpenRingPath(openVerts, c1.ringEdgeIdx, c2.ringEdgeIdx)),
    c2.point,
    ...extractCutSubPolyline(cutXY, c2, c1),
  ];

  // Walk perimeter from c2 -> c1 (CCW), then cut polyline back c1 -> c2
  const pathB: XY[] = [
    c2.point,
    ...(c2.ringEdgeIdx === c1.ringEdgeIdx && c2.ringT < c1.ringT
      ? []
      : sliceOpenRingPath(openVerts, c2.ringEdgeIdx, c1.ringEdgeIdx)),
    c1.point,
    ...extractCutSubPolyline(cutXY, c1, c2),
  ];

  const ringA = closeRingXY(pathA);
  const ringB = closeRingXY(pathB);

  if (ringA.length < 4 || ringB.length < 4) {
    return { ok: false, error: "Split resulted in a degenerate ring." };
  }

  const holesA: XY[][] = [];
  const holesB: XY[][] = [];
  for (const h of holesXY) {
    if (h.length < 4) continue;
    const sample = h[0];
    if (pointInRingXY(sample, ringA)) holesA.push(h);
    else if (pointInRingXY(sample, ringB)) holesB.push(h);
  }

  const polyA: GeoJsonGeometry = {
    type: "Polygon",
    coordinates: [ringA, ...holesA].map((r) =>
      r.map((pt) => unprojectFromLocalMeters(pt, origin))
    ),
  };
  const polyB: GeoJsonGeometry = {
    type: "Polygon",
    coordinates: [ringB, ...holesB].map((r) =>
      r.map((pt) => unprojectFromLocalMeters(pt, origin))
    ),
  };

  const checkA = validateOutdoorGeoJson(polyA);
  const checkB = validateOutdoorGeoJson(polyB);
  if (!checkA.valid || !checkB.valid) {
    return {
      ok: false,
      error: `Split produced invalid geometry (${[...checkA.errors, ...checkB.errors].join("; ")})`,
    };
  }

  return { ok: true, polygons: [polyA, polyB] };
}

function pointOnSegmentParam(p: XY, a: XY, b: XY): number | null {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const len = Math.hypot(vx, vy);
  if (len <= 1e-8) return null;
  const cross = Math.abs((p[0] - a[0]) * vy - (p[1] - a[1]) * vx) / len;
  if (cross > 0.01) return null;
  const t = ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / (len * len);
  if (t > 1e-5 && t < 1 - 1e-5) return t;
  return null;
}

/**
 * Computes planar boolean union of 2+ Polygons via noded segment arrangement &
 * exterior-boundary classification. Merges touching/overlapping polygons into a single
 * Polygon, or returns MultiPolygon cleanly when polygons are disjoint islands.
 */
export function mergePolygons(
  polygons: GeoJsonGeometry[]
):
  | { ok: true; geometry: GeoJsonGeometry; isDisjoint: boolean }
  | { ok: false; error: string } {
  if (polygons.length < 2) {
    return { ok: false, error: "Select at least 2 polygons to merge." };
  }

  const origin = computeGeometryCentroidLngLat(polygons[0]) ?? MANIT_REF_ORIGIN;
  const xyPolys: XY[][][] = [];
  for (const p of polygons) {
    const check = validateOutdoorGeoJson(p);
    if (!check.valid) {
      return { ok: false, error: `Invalid input polygon: ${check.errors.join("; ")}` };
    }
    if (p.type === "Polygon") {
      const rings = p.coordinates as LngLat[][];
      xyPolys.push(
        rings.map((r, idx) => {
          const mapped = r.map((pt) => projectToLocalMeters(pt, origin));
          if (idx === 0) return ensureCCWXY(mapped);
          const ccw = ensureCCWXY(mapped);
          return [...ccw].reverse();
        })
      );
    } else if (p.type === "MultiPolygon") {
      for (const poly of p.coordinates as LngLat[][][]) {
        xyPolys.push(
          poly.map((r, idx) => {
            const mapped = r.map((pt) => projectToLocalMeters(pt, origin));
            if (idx === 0) return ensureCCWXY(mapped);
            const ccw = ensureCCWXY(mapped);
            return [...ccw].reverse();
          })
        );
      }
    } else {
      return { ok: false, error: "Merge supports Polygon or MultiPolygon features only." };
    }
  }

  // Gather all directed edges across all input rings
  interface Seg {
    a: XY;
    b: XY;
    polyIdx: number;
  }
  const allSegs: Seg[] = [];
  xyPolys.forEach((rings, polyIdx) => {
    for (const r of rings) {
      for (let i = 0; i < r.length - 1; i += 1) {
        if (Math.hypot(r[i + 1][0] - r[i][0], r[i + 1][1] - r[i][1]) > 0.01) {
          allSegs.push({ a: r[i], b: r[i + 1], polyIdx });
        }
      }
    }
  });

  // Node every segment at mutual crossings and touching vertices
  const keptEdges: Array<{ a: XY; b: XY }> = [];
  const snapKey = (p: XY) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;

  for (let i = 0; i < allSegs.length; i += 1) {
    const s = allSegs[i];
    const params = [0, 1];
    for (let j = 0; j < allSegs.length; j += 1) {
      if (i === j) continue;
      const o = allSegs[j];
      const hit = segmentIntersectionParams(s.a, s.b, o.a, o.b);
      if (hit && hit.tA > 1e-5 && hit.tA < 1 - 1e-5) {
        params.push(hit.tA);
      }
      const pA = pointOnSegmentParam(o.a, s.a, s.b);
      if (pA !== null) params.push(pA);
      const pB = pointOnSegmentParam(o.b, s.a, s.b);
      if (pB !== null) params.push(pB);
    }

    params.sort((x, y) => x - y);
    const uniqueT: number[] = [];
    for (const t of params) {
      if (uniqueT.length === 0 || t - uniqueT[uniqueT.length - 1] > 1e-5) {
        uniqueT.push(t);
      }
    }

    for (let k = 0; k < uniqueT.length - 1; k += 1) {
      const t0 = uniqueT[k];
      const t1 = uniqueT[k + 1];
      const p0: XY = [s.a[0] + (s.b[0] - s.a[0]) * t0, s.a[1] + (s.b[1] - s.a[1]) * t0];
      const p1: XY = [s.a[0] + (s.b[0] - s.a[0]) * t1, s.a[1] + (s.b[1] - s.a[1]) * t1];
      const segLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      if (segLen < 0.02) continue;

      const mid: XY = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
      // Outward right normal of CCW ring: (dy, -dx) / len
      const epsN = Math.min(0.05, segLen * 0.15);
      const nx = ((p1[1] - p0[1]) / segLen) * epsN;
      const ny = (-(p1[0] - p0[0]) / segLen) * epsN;
      const rightPt: XY = [mid[0] + nx, mid[1] + ny];
      const leftPt: XY = [mid[0] - nx, mid[1] - ny];

      const insideAnyRight = xyPolys.some((rings) => pointInPolygonXY(rightPt, rings));
      const insideAnyLeft = xyPolys.some((rings) => pointInPolygonXY(leftPt, rings));

      // For a union exterior boundary: outside lies on right (NOT inside any polygon)
      // and interior lies on left (inside at least one polygon).
      if (!insideAnyRight && insideAnyLeft) {
        // Deduplicate coinciding same-direction boundary edges
        const existsSame = keptEdges.some(
          (e) =>
            Math.hypot(e.a[0] - p0[0], e.a[1] - p0[1]) < 0.02 &&
            Math.hypot(e.b[0] - p1[0], e.b[1] - p1[1]) < 0.02
        );
        if (!existsSame) {
          keptEdges.push({ a: p0, b: p1 });
        }
      }
    }
  }

  if (keptEdges.length < 3) {
    return { ok: false, error: "Unable to stitch a valid merged boundary from selected polygons." };
  }

  // Chain directed segments into closed rings
  const used = new Array<boolean>(keptEdges.length).fill(false);
  const byStart = new Map<string, number[]>();
  keptEdges.forEach((e, idx) => {
    const key = snapKey(e.a);
    const list = byStart.get(key) ?? [];
    list.push(idx);
    byStart.set(key, list);
  });

  const closedLoops: XY[][] = [];
  for (let startIdx = 0; startIdx < keptEdges.length; startIdx += 1) {
    if (used[startIdx]) continue;
    used[startIdx] = true;
    const loop: XY[] = [keptEdges[startIdx].a, keptEdges[startIdx].b];
    let curPt = keptEdges[startIdx].b;
    let closed = false;

    for (let step = 0; step < keptEdges.length + 2; step += 1) {
      if (Math.hypot(curPt[0] - loop[0][0], curPt[1] - loop[0][1]) < 0.03) {
        loop[loop.length - 1] = loop[0];
        closed = true;
        break;
      }
      const candidates = (byStart.get(snapKey(curPt)) ?? []).filter((idx) => !used[idx]);
      let nextIdx = candidates[0] ?? -1;
      if (nextIdx === -1) {
        // Nearest fallback within 5cm for floating-point edge intersection tolerance
        let bestD = 0.05;
        for (let k = 0; k < keptEdges.length; k += 1) {
          if (used[k]) continue;
          const d = Math.hypot(keptEdges[k].a[0] - curPt[0], keptEdges[k].a[1] - curPt[1]);
          if (d < bestD) {
            bestD = d;
            nextIdx = k;
          }
        }
      }
      if (nextIdx === -1) break;
      used[nextIdx] = true;
      curPt = keptEdges[nextIdx].b;
      loop.push(keptEdges[nextIdx].b);
    }

    if (closed && loop.length >= 4) {
      // Remove redundant collinear points along merged edges
      const simplified: XY[] = [loop[0]];
      for (let i = 1; i < loop.length - 1; i += 1) {
        const prev = simplified[simplified.length - 1];
        const cur = loop[i];
        const next = loop[i + 1];
        const area2 = Math.abs(
          (cur[0] - prev[0]) * (next[1] - prev[1]) - (cur[1] - prev[1]) * (next[0] - prev[0])
        );
        const base = Math.hypot(next[0] - prev[0], next[1] - prev[1]);
        if (base > 1e-6 && area2 / base > 0.005) {
          simplified.push(cur);
        }
      }
      simplified.push([simplified[0][0], simplified[0][1]]);
      if (simplified.length >= 4) {
        closedLoops.push(simplified);
      }
    }
  }

  const outers = closedLoops.filter((r) => signedAreaXY(r) > 0);
  const holes = closedLoops.filter((r) => signedAreaXY(r) < 0);

  if (outers.length === 0) {
    return { ok: false, error: "Merge produced no valid exterior boundary." };
  }

  const builtPolys: LngLat[][][] = outers.map((outer) => {
    const polyHoles = holes.filter((h) => h.length >= 4 && pointInRingXY(h[0], outer));
    return [outer, ...polyHoles].map((r) => r.map((pt) => unprojectFromLocalMeters(pt, origin)));
  });

  const mergedGeom: GeoJsonGeometry =
    builtPolys.length === 1
      ? { type: "Polygon", coordinates: builtPolys[0] }
      : { type: "MultiPolygon", coordinates: builtPolys };

  const validation = validateOutdoorGeoJson(mergedGeom);
  if (!validation.valid) {
    return { ok: false, error: validation.errors.join("; ") };
  }

  return {
    ok: true,
    geometry: mergedGeom,
    isDisjoint: builtPolys.length > 1,
  };
}
