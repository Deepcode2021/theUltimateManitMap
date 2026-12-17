import { describe, expect, it, vi } from "vitest";
import { buildCampusMapStyle } from "@/features/map/mapStyle";
import {
  DEFAULT_BASEMAP_OVERLAYS,
  ESRI_WORLD_IMAGERY_ATTRIBUTION,
  MAPTILER_SATELLITE_ATTRIBUTION,
  OSM_VECTOR_ATTRIBUTION,
  buildCombinedBasemapAttribution,
  resolveSatelliteProviderConfig,
} from "@/lib/maps/basemap-config";
import {
  SATELLITE_LAYER_ID,
  SATELLITE_SOURCE_ID,
  applyBasemapToMap,
  type MapLibreLike,
} from "@/lib/maps/basemap-controller";
import {
  DEFAULT_SNAP_CONFIG,
  findClosestSnapHit,
} from "@/lib/admin/gis/geometry-ops";

class MockMapLibre implements MapLibreLike {
  sources = new Map<string, unknown>();
  layers: Array<{
    id: string;
    type: string;
    layout: Record<string, unknown>;
    paint: Record<string, unknown>;
  }> = [];
  setStyleCalled = false;
  camera = { lng: 77.4083, lat: 23.2143, zoom: 17.2, bearing: 18 };

  constructor() {
    const style = buildCampusMapStyle(false);
    for (const [id, src] of Object.entries(style.sources)) {
      this.sources.set(id, src);
    }
    for (const layer of style.layers) {
      const lObj = layer as {
        id: string;
        type: string;
        layout?: Record<string, unknown>;
        paint?: Record<string, unknown>;
      };
      this.layers.push({
        id: lObj.id,
        type: lObj.type,
        layout: { ...(lObj.layout ?? {}) },
        paint: { ...(lObj.paint ?? {}) },
      });
    }
    // Simulate Admin GIS layers & Terra Draw layers placed at top of stack
    this.layers.push(
      { id: "admin-app-polygons", type: "fill", layout: {}, paint: { "fill-opacity": 0.45 } },
      { id: "admin-entrances-points", type: "circle", layout: {}, paint: {} },
      { id: "td-polygon", type: "fill", layout: {}, paint: {} }
    );
  }

  getSource(id: string) {
    return this.sources.get(id);
  }

  addSource = vi.fn((id: string, source: unknown) => {
    this.sources.set(id, source);
  });

  getLayer(id: string) {
    return this.layers.find((l) => l.id === id);
  }

  addLayer = vi.fn((layer: { id: string; type: string; layout?: Record<string, unknown>; paint?: Record<string, unknown> }, beforeId?: string) => {
    const item = {
      id: layer.id,
      type: layer.type,
      layout: { ...(layer.layout ?? {}) },
      paint: { ...(layer.paint ?? {}) },
    };
    if (beforeId) {
      const idx = this.layers.findIndex((l) => l.id === beforeId);
      if (idx >= 0) {
        this.layers.splice(idx, 0, item);
        return;
      }
    }
    this.layers.push(item);
  });

  setLayoutProperty(layerId: string, name: string, value: unknown) {
    const l = this.layers.find((x) => x.id === layerId);
    if (l) l.layout[name] = value;
  }

  setPaintProperty(layerId: string, name: string, value: unknown) {
    const l = this.layers.find((x) => x.id === layerId);
    if (l) l.paint[name] = value;
  }

  getLayout(layerId: string, name: string) {
    return this.layers.find((x) => x.id === layerId)?.layout[name];
  }

  getPaint(layerId: string, name: string) {
    return this.layers.find((x) => x.id === layerId)?.paint[name];
  }
}

describe("Satellite & Hybrid Basemap Architecture", () => {
  it("resolves MapTiler, Esri, custom, disabled, and missing-key states cleanly without hardcoded keys", () => {
    // Missing MapTiler key fails gracefully without hardcoding a fake key
    const missingMapTiler = resolveSatelliteProviderConfig({
      NEXT_PUBLIC_SATELLITE_PROVIDER: "maptiler",
      NEXT_PUBLIC_MAPTILER_KEY: "",
    });
    expect(missingMapTiler.provider).toBe("maptiler");
    expect(missingMapTiler.configured).toBe(false);
    expect(missingMapTiler.tileUrls).toEqual([]);
    expect(missingMapTiler.unavailableReason).toMatch(/NEXT_PUBLIC_MAPTILER_KEY/);

    // Configured MapTiler key resolves domain-restricted satellite-v2 URL + attribution
    const validMapTiler = resolveSatelliteProviderConfig({
      NEXT_PUBLIC_SATELLITE_PROVIDER: "auto",
      NEXT_PUBLIC_MAPTILER_KEY: "test_pub_key_123",
    });
    expect(validMapTiler.provider).toBe("maptiler");
    expect(validMapTiler.configured).toBe(true);
    expect(validMapTiler.tileUrls[0]).toContain("api.maptiler.com/tiles/satellite-v2");
    expect(validMapTiler.tileUrls[0]).toContain("key=test_pub_key_123");
    expect(validMapTiler.maxzoom).toBeLessThanOrEqual(18);
    expect(validMapTiler.attribution).toBe(MAPTILER_SATELLITE_ATTRIBUTION);

    // Default/auto without MapTiler key uses permitted non-commercial Esri World Imagery
    const defaultEsri = resolveSatelliteProviderConfig({});
    expect(defaultEsri.provider).toBe("esri");
    expect(defaultEsri.configured).toBe(true);
    expect(defaultEsri.tileUrls[0]).toContain("server.arcgisonline.com");
    expect(defaultEsri.attribution).toBe(ESRI_WORLD_IMAGERY_ATTRIBUTION);

    // Custom missing template rejects gracefully
    const badCustom = resolveSatelliteProviderConfig({
      NEXT_PUBLIC_SATELLITE_PROVIDER: "custom",
      NEXT_PUBLIC_SATELLITE_TILE_URL: "https://example.com/no-placeholders.jpg",
    });
    expect(badCustom.configured).toBe(false);

    // Disabled turns external satellite imagery off cleanly
    const disabled = resolveSatelliteProviderConfig({
      NEXT_PUBLIC_SATELLITE_PROVIDER: "disabled",
    });
    expect(disabled.configured).toBe(false);
    expect(disabled.tileUrls).toEqual([]);
  });

  it("includes imagery and OSM ODbL attributions cleanly when Satellite or Hybrid is active", () => {
    const esri = resolveSatelliteProviderConfig({});
    const standardAttr = buildCombinedBasemapAttribution({
      mode: "standard",
      provider: esri,
      osmVisible: true,
    });
    expect(standardAttr).toContain(OSM_VECTOR_ATTRIBUTION);
    expect(standardAttr).not.toContain(ESRI_WORLD_IMAGERY_ATTRIBUTION);

    const hybridAttr = buildCombinedBasemapAttribution({
      mode: "hybrid",
      provider: esri,
      osmVisible: true,
    });
    expect(hybridAttr).toContain(OSM_VECTOR_ATTRIBUTION);
    expect(hybridAttr).toContain(ESRI_WORLD_IMAGERY_ATTRIBUTION);
  });

  it("switches Standard -> Satellite -> Hybrid -> Standard without calling setStyle, resetting camera, or duplicating raster sources", () => {
    const map = new MockMapLibre();
    const provider = resolveSatelliteProviderConfig({});

    // 1. Standard mode: no satellite source yet, ground fills intact
    applyBasemapToMap(map, {
      mode: "standard",
      provider,
      satelliteOpacity: 0.9,
      overlays: DEFAULT_BASEMAP_OVERLAYS,
    });
    expect(map.getSource(SATELLITE_SOURCE_ID)).toBeUndefined();
    expect(map.getLayout("campus-ground-fill", "visibility")).toBe("visible");
    expect(map.getPaint("buildings-matched-fill", "fill-opacity")).toBe(0.86);

    // 2. Satellite mode: raster inserted strictly BELOW campus-ground-fill and Terra Draw layers
    applyBasemapToMap(map, {
      mode: "satellite",
      provider,
      satelliteOpacity: 0.85,
      overlays: DEFAULT_BASEMAP_OVERLAYS,
    });
    expect(map.addSource).toHaveBeenCalledTimes(1);
    const satIdx = map.layers.findIndex((l) => l.id === SATELLITE_LAYER_ID);
    const groundIdx = map.layers.findIndex((l) => l.id === "campus-ground-fill");
    const tdIdx = map.layers.findIndex((l) => l.id === "td-polygon");
    expect(satIdx).toBeGreaterThan(0);
    expect(satIdx).toBeLessThan(groundIdx);
    expect(tdIdx).toBeGreaterThan(satIdx);
    expect(map.getLayout(SATELLITE_LAYER_ID, "visibility")).toBe("visible");
    expect(map.getPaint(SATELLITE_LAYER_ID, "raster-opacity")).toBe(0.85);
    expect(map.getLayout("campus-ground-fill", "visibility")).toBe("none");
    expect(map.getLayout("buildings-matched-fill", "visibility")).toBe("none");
    // App-owned geometries & selection highlights remain visible in Satellite mode
    expect(map.getLayout("app-published-polygons", "visibility")).toBe("visible");
    expect(map.getLayout("admin-app-polygons", "visibility")).toBe("visible");
    expect(map.getLayout("buildings-selected-outline", "visibility")).toBe("visible");

    // 3. Hybrid mode: does NOT add a second duplicate source; overlays crisp buildings, roads, paths, entrances
    applyBasemapToMap(map, {
      mode: "hybrid",
      provider,
      satelliteOpacity: 0.75,
      overlays: DEFAULT_BASEMAP_OVERLAYS,
    });
    expect(map.addSource).toHaveBeenCalledTimes(1);
    expect(map.getLayout(SATELLITE_LAYER_ID, "visibility")).toBe("visible");
    expect(map.getPaint(SATELLITE_LAYER_ID, "raster-opacity")).toBe(0.75);
    expect(map.getLayout("campus-ground-fill", "visibility")).toBe("none");
    expect(map.getLayout("buildings-matched-fill", "visibility")).toBe("visible");
    expect(map.getPaint("buildings-matched-fill", "fill-opacity")).toBe(0.28);
    expect(map.getLayout("roads-arterial-fill", "visibility")).toBe("visible");
    expect(map.getLayout("walking-paths-line", "visibility")).toBe("visible");
    expect(map.getLayout("app-published-entrances", "visibility")).toBe("visible");
    expect(map.getLayout("admin-entrances-points", "visibility")).toBe("visible");

    // 4. Overlay toggles hide buildings/roads/entrances cleanly in Hybrid mode
    applyBasemapToMap(map, {
      mode: "hybrid",
      provider,
      satelliteOpacity: 0.75,
      overlays: {
        ...DEFAULT_BASEMAP_OVERLAYS,
        buildings: false,
        roadsAndPaths: false,
        entrances: false,
      },
    });
    expect(map.getLayout("buildings-matched-outline", "visibility")).toBe("none");
    expect(map.getLayout("roads-local-fill", "visibility")).toBe("none");
    expect(map.getLayout("walking-paths-line", "visibility")).toBe("none");
    expect(map.getLayout("app-published-entrances", "visibility")).toBe("none");
    expect(map.getLayout("admin-entrances-points", "visibility")).toBe("none");

    // 5. Return to Standard restores exact original cartographic opacities & preserves camera
    applyBasemapToMap(map, {
      mode: "standard",
      provider,
      satelliteOpacity: 0.75,
      overlays: DEFAULT_BASEMAP_OVERLAYS,
    });
    expect(map.getLayout(SATELLITE_LAYER_ID, "visibility")).toBe("none");
    expect(map.getLayout("campus-ground-fill", "visibility")).toBe("visible");
    expect(map.getPaint("buildings-matched-fill", "fill-opacity")).toBe(0.86);
    expect(map.setStyleCalled).toBe(false);
    expect(map.camera).toEqual({ lng: 77.4083, lat: 23.2143, zoom: 17.2, bearing: 18 });
  });

  it("handles unconfigured provider safely without throwing and preserves GIS snapping in Satellite mode", () => {
    const map = new MockMapLibre();
    const missingProvider = resolveSatelliteProviderConfig({
      NEXT_PUBLIC_SATELLITE_PROVIDER: "maptiler",
      NEXT_PUBLIC_MAPTILER_KEY: "",
    });

    applyBasemapToMap(map, {
      mode: "satellite",
      provider: missingProvider,
      satelliteOpacity: 1,
      overlays: DEFAULT_BASEMAP_OVERLAYS,
    });
    expect(map.addSource).not.toHaveBeenCalled();
    expect(map.getSource(SATELLITE_SOURCE_ID)).toBeUndefined();

    // Snapping operates directly on vector GeoJSON targets even when vector fills are hidden in Satellite mode
    const snap = findClosestSnapHit(
      [77.40831, 23.21431],
      [
        {
          id: "osm-bld-1",
          kind: "building",
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [77.4083, 23.2143],
                [77.4085, 23.2143],
                [77.4085, 23.2145],
                [77.4083, 23.2145],
                [77.4083, 23.2143],
              ],
            ],
          },
        },
      ],
      DEFAULT_SNAP_CONFIG
    );
    expect(snap?.kind).toBe("vertex");
    expect(snap?.coordinate).toEqual([77.4083, 23.2143]);
  });
});
