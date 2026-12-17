export type BasemapMode = "standard" | "satellite" | "hybrid";

export type SatelliteProviderId = "esri" | "maptiler" | "custom" | "disabled";
export type SatelliteProviderSelection = "auto" | SatelliteProviderId;

export interface SatelliteProviderConfig {
  provider: SatelliteProviderId;
  configured: boolean;
  displayName: string;
  tileUrls: string[];
  tileSize: 256 | 512;
  minzoom: number;
  maxzoom: number;
  attribution: string;
  licenseNote: string;
  unavailableReason: string | null;
}

export interface BasemapOverlayState {
  buildings: boolean;
  roadsAndPaths: boolean;
  entrances: boolean;
  labels: boolean;
  campusBoundary: boolean;
}

export const DEFAULT_BASEMAP_OVERLAYS: BasemapOverlayState = {
  buildings: true,
  roadsAndPaths: true,
  entrances: true,
  labels: true,
  campusBoundary: true,
};

export const OSM_VECTOR_ATTRIBUTION = "© OpenStreetMap contributors (ODbL)";

export const ESRI_WORLD_IMAGERY_ATTRIBUTION =
  "Sources: Esri, Maxar, Earthstar Geographics, USDA FSA, USGS, Aerogrid, IGN, IGP, and the GIS User Community";

export const MAPTILER_SATELLITE_ATTRIBUTION = "© MapTiler";

export interface BasemapEnvInput {
  NEXT_PUBLIC_SATELLITE_PROVIDER?: string;
  NEXT_PUBLIC_MAPTILER_KEY?: string;
  NEXT_PUBLIC_ARCGIS_API_KEY?: string;
  NEXT_PUBLIC_SATELLITE_TILE_URL?: string;
  NEXT_PUBLIC_SATELLITE_ATTRIBUTION?: string;
}

function readBrowserSafeEnv(override?: BasemapEnvInput): BasemapEnvInput {
  if (override) return override;
  return {
    NEXT_PUBLIC_SATELLITE_PROVIDER: process.env.NEXT_PUBLIC_SATELLITE_PROVIDER,
    NEXT_PUBLIC_MAPTILER_KEY: process.env.NEXT_PUBLIC_MAPTILER_KEY,
    NEXT_PUBLIC_ARCGIS_API_KEY: process.env.NEXT_PUBLIC_ARCGIS_API_KEY,
    NEXT_PUBLIC_SATELLITE_TILE_URL: process.env.NEXT_PUBLIC_SATELLITE_TILE_URL,
    NEXT_PUBLIC_SATELLITE_ATTRIBUTION: process.env.NEXT_PUBLIC_SATELLITE_ATTRIBUTION,
  };
}

/**
 * Resolves the satellite raster imagery provider cleanly from public environment variables.
 * Never hardcodes unverified API keys and caps native fetch zoom at 18 so zoom 19-20
 * GIS vertex editing smoothly over-zooms without spurious 404 requests.
 */
export function resolveSatelliteProviderConfig(
  envOverride?: BasemapEnvInput
): SatelliteProviderConfig {
  const env = readBrowserSafeEnv(envOverride);
  const rawMode = (env.NEXT_PUBLIC_SATELLITE_PROVIDER ?? "auto").trim().toLowerCase();
  const maptilerKey = env.NEXT_PUBLIC_MAPTILER_KEY?.trim() ?? "";
  const arcgisKey = env.NEXT_PUBLIC_ARCGIS_API_KEY?.trim() ?? "";
  const customUrl = env.NEXT_PUBLIC_SATELLITE_TILE_URL?.trim() ?? "";
  const customAttr =
    env.NEXT_PUBLIC_SATELLITE_ATTRIBUTION?.trim() || "Authorized Satellite Imagery";

  if (rawMode === "disabled" || rawMode === "off" || rawMode === "none") {
    return {
      provider: "disabled",
      configured: false,
      displayName: "Disabled",
      tileUrls: [],
      tileSize: 256,
      minzoom: 0,
      maxzoom: 18,
      attribution: "",
      licenseNote: "Satellite tiles disabled via NEXT_PUBLIC_SATELLITE_PROVIDER.",
      unavailableReason: "Satellite imagery is disabled by configuration.",
    };
  }

  if (rawMode === "custom") {
    if (!customUrl || !customUrl.includes("{z}") || !customUrl.includes("{x}")) {
      return {
        provider: "custom",
        configured: false,
        displayName: "Custom Imagery",
        tileUrls: [],
        tileSize: 256,
        minzoom: 0,
        maxzoom: 18,
        attribution: customAttr,
        licenseNote: "Custom raster XYZ service.",
        unavailableReason:
          "Missing valid NEXT_PUBLIC_SATELLITE_TILE_URL template containing {z}/{x}/{y}.",
      };
    }
    return {
      provider: "custom",
      configured: true,
      displayName: "Custom Satellite",
      tileUrls: [customUrl],
      tileSize: 256,
      minzoom: 0,
      maxzoom: 18,
      attribution: customAttr,
      licenseNote: "Authorized institutional/custom tile service.",
      unavailableReason: null,
    };
  }

  if (rawMode === "maptiler" || (rawMode === "auto" && maptilerKey.length > 0)) {
    if (!maptilerKey) {
      return {
        provider: "maptiler",
        configured: false,
        displayName: "MapTiler Satellite",
        tileUrls: [],
        tileSize: 256,
        minzoom: 0,
        maxzoom: 18,
        attribution: MAPTILER_SATELLITE_ATTRIBUTION,
        licenseNote:
          "MapTiler Cloud requires NEXT_PUBLIC_MAPTILER_KEY (domain-restricted) and visible copyright + MapTiler attribution.",
        unavailableReason:
          "MapTiler Satellite selected, but NEXT_PUBLIC_MAPTILER_KEY is missing in environment configuration.",
      };
    }
    const encodedKey = encodeURIComponent(maptilerKey);
    return {
      provider: "maptiler",
      configured: true,
      displayName: "MapTiler Satellite",
      tileUrls: [`https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${encodedKey}`],
      tileSize: 256,
      minzoom: 0,
      maxzoom: 18,
      attribution: MAPTILER_SATELLITE_ATTRIBUTION,
      licenseNote:
        "MapTiler Cloud satellite-v2 raster tiles with HTTP-origin restricted browser key. Do not bulk-cache or redistribute.",
      unavailableReason: null,
    };
  }

  // Esri World Imagery (permitted non-commercial / OSM-aligned / developer tier when properly attributed)
  const esriBase =
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
  const esriUrl = arcgisKey ? `${esriBase}?token=${encodeURIComponent(arcgisKey)}` : esriBase;

  return {
    provider: "esri",
    configured: true,
    displayName: "Esri World Imagery",
    tileUrls: [esriUrl],
    tileSize: 256,
    minzoom: 0,
    maxzoom: 18,
    attribution: ESRI_WORLD_IMAGERY_ATTRIBUTION,
    licenseNote:
      "Esri World Imagery reference layer for non-commercial campus visualization under ArcGIS MLA attribution rules; no tile scraping or offline redistribution.",
    unavailableReason: null,
  };
}

export function buildCombinedBasemapAttribution(params: {
  mode: BasemapMode;
  provider: SatelliteProviderConfig;
  osmVisible?: boolean;
}): string[] {
  const parts: string[] = ["MANIT GeoJSON"];
  if (params.osmVisible !== false) {
    parts.push(OSM_VECTOR_ATTRIBUTION);
  }
  if (params.mode !== "standard" && params.provider.configured && params.provider.attribution) {
    parts.push(params.provider.attribution);
  }
  return parts;
}
