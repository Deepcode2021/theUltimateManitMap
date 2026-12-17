import type { GeoJsonGeometry } from "./types";

export interface TerraDrawFeatureLike {
  id?: string | number;
  type?: string;
  geometry?: {
    type: string;
    coordinates: unknown;
  };
  properties?: Record<string, unknown>;
}

export interface TerraDrawLike {
  getMode(): string;
  setMode(mode: string): void;
  hasFeature(id: string | number): boolean;
  deselectFeature(id: string | number): void;
  selectFeature(id: string | number): void;
  removeFeatures(ids: (string | number)[]): void;
  clear(): void;
  getSnapshot?(): TerraDrawFeatureLike[];
  getSnapshotFeature?(id: string | number): TerraDrawFeatureLike | undefined;
}

const EDITABLE_SKETCH_MODES = new Set([
  "polygon",
  "rectangle",
  "circle",
  "linestring",
  "point",
]);

/**
 * Returns true if a Terra Draw store feature is an internal handle/guidance
 * geometry (selection handle, midpoint, closing point, snapped vertex, or currently drawing).
 */
export function isTerraDrawGuidanceFeature(
  feature: TerraDrawFeatureLike | null | undefined
): boolean {
  if (!feature) return true;
  const props = feature.properties ?? {};
  if (
    props.selectionPoint ||
    props.midPoint ||
    props.closingPoint ||
    props.snappingPoint ||
    props.coordinatePoint
  ) {
    return true;
  }
  const mode = typeof props.mode === "string" ? props.mode : "";
  if (mode && !EDITABLE_SKETCH_MODES.has(mode)) {
    return true;
  }
  return false;
}

/**
 * Reads user-drawn sketches from Terra Draw while filtering out selection/midpoint handles.
 */
export function getEditableTerraDrawSketches(
  draw: TerraDrawLike | null | undefined
): TerraDrawFeatureLike[] {
  if (!draw?.getSnapshot) return [];
  try {
    return draw
      .getSnapshot()
      .filter((f) => !isTerraDrawGuidanceFeature(f) && f.id !== undefined && f.id !== null);
  } catch {
    return [];
  }
}

/**
 * Removes specific Terra Draw features without clearing the entire canvas or
 * leaving dangling selection handles.
 */
export function safeRemoveTerraDrawFeatures(
  draw: TerraDrawLike | null | undefined,
  ids: (string | number)[],
  activeFeatureId?: string | number | null
): void {
  if (!draw || ids.length === 0) return;

  const existingIds = ids.filter((id) => {
    try {
      return draw.hasFeature(id);
    } catch {
      return false;
    }
  });
  if (existingIds.length === 0) return;

  const existingStr = new Set(existingIds.map(String));

  try {
    const mode = draw.getMode();
    if (mode === "select") {
      if (
        activeFeatureId !== null &&
        activeFeatureId !== undefined &&
        existingStr.has(String(activeFeatureId)) &&
        draw.hasFeature(activeFeatureId)
      ) {
        draw.deselectFeature(activeFeatureId);
      }
      for (const id of existingIds) {
        const snap = draw.getSnapshotFeature?.(id);
        if (snap?.properties?.selected) {
          draw.deselectFeature(id);
        }
      }
    }
  } catch {
    // Ignore stale selection state before feature removal
  }

  try {
    draw.removeFeatures(existingIds);
  } catch {
    // Fallback if Terra Draw selection handles blocked removal
    try {
      draw.setMode("render");
      const remaining = existingIds.filter((id) => draw.hasFeature(id));
      if (remaining.length > 0) {
        draw.removeFeatures(remaining);
      }
    } catch {
      // Ignore already-deleted feature errors
    }
  }
}

/**
 * Safely exits select mode and clears Terra Draw features without leaving
 * dangling midpoint/selection references that trigger `getGeometryCopy` crashes.
 */
export function safeClearTerraDraw(
  draw: TerraDrawLike | null | undefined,
  activeFeatureId?: string | number | null
): void {
  if (!draw) return;

  try {
    if (
      draw.getMode() === "select" &&
      activeFeatureId !== null &&
      activeFeatureId !== undefined &&
      draw.hasFeature(activeFeatureId)
    ) {
      draw.deselectFeature(activeFeatureId);
    }
  } catch {
    // Ignore stale selection state during teardown
  }

  try {
    if (draw.getMode() !== "render") {
      draw.setMode("render");
    }
  } catch {
    // Ignore mode transition edge cases
  }

  try {
    draw.clear();
  } catch {
    if (
      activeFeatureId !== null &&
      activeFeatureId !== undefined &&
      draw.hasFeature(activeFeatureId)
    ) {
      draw.removeFeatures([activeFeatureId]);
    }
  }
}

/**
 * Switches Terra Draw mode while safely deselecting any currently selected
 * feature when leaving `select` mode.
 */
export function safeSwitchTerraDrawMode(
  draw: TerraDrawLike | null | undefined,
  nextMode: string,
  activeFeatureId?: string | number | null
): void {
  if (!draw) return;

  try {
    if (
      draw.getMode() === "select" &&
      nextMode !== "select" &&
      activeFeatureId !== null &&
      activeFeatureId !== undefined &&
      draw.hasFeature(activeFeatureId)
    ) {
      draw.deselectFeature(activeFeatureId);
    }
  } catch {
    // Ignore if feature was already deselected
  }

  draw.setMode(nextMode);
}

function roundCoord7(pt: [number, number]): [number, number] {
  return [Number(pt[0].toFixed(7)), Number(pt[1].toFixed(7))];
}

function cleanRingForTerraDraw(ring: [number, number][]): [number, number][] {
  const rounded: [number, number][] = [];
  for (const pt of ring) {
    const r = roundCoord7(pt);
    const prev = rounded[rounded.length - 1];
    if (!prev || prev[0] !== r[0] || prev[1] !== r[1]) {
      rounded.push(r);
    }
  }
  if (rounded.length >= 2) {
    const first = rounded[0];
    const last = rounded[rounded.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      rounded.push([first[0], first[1]]);
    }
  }
  return rounded;
}

/**
 * Normalizes GeoJSON coordinates for Terra Draw ingestion:
 * - Rounds coordinates to 7 decimals (satisfying Terra Draw's default coordinatePrecision=9),
 *   preventing silent rejections of vector-tile `queryRenderedFeatures` or PostGIS >9-decimal coords.
 * - Normalizes Polygon to a single clean exterior closed ring (Terra Draw PolygonMode rejects >1 rings)
 *   and MultiPolygon exterior part when passed individually.
 */
export function normalizeGeometryForTerraDraw(geom: GeoJsonGeometry): GeoJsonGeometry {
  if (geom.type === "Point") {
    const c = geom.coordinates as [number, number];
    return { type: "Point", coordinates: roundCoord7(c) };
  }
  if (geom.type === "LineString") {
    const coords = geom.coordinates as [number, number][];
    const out: [number, number][] = [];
    for (const pt of coords) {
      const r = roundCoord7(pt);
      const prev = out[out.length - 1];
      if (!prev || prev[0] !== r[0] || prev[1] !== r[1]) {
        out.push(r);
      }
    }
    return { type: "LineString", coordinates: out };
  }
  if (geom.type === "Polygon") {
    const rings = geom.coordinates as [number, number][][];
    const outer = cleanRingForTerraDraw(rings[0] ?? []);
    return { type: "Polygon", coordinates: [outer] };
  }
  const firstPoly = (geom.coordinates as [number, number][][][])[0] ?? [];
  return {
    type: "Polygon",
    coordinates: [cleanRingForTerraDraw(firstPoly[0] ?? [])],
  };
}
