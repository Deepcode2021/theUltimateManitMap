import type { ManagedMapLabel } from "@/lib/admin/types";

export interface LabelPlacementResult {
  placed: ManagedMapLabel[];
  hiddenByCollision: ManagedMapLabel[];
  hiddenByZoomOrToggle: ManagedMapLabel[];
}

export function formatMapLabelDisplayText(label: {
  label_text: string;
  label_code?: string | null;
  show_name: boolean;
  show_code: boolean;
}): string {
  const name = label.show_name ? label.label_text.trim() : "";
  const code = label.show_code ? (label.label_code ?? "").trim() : "";

  if (name && code && !name.toUpperCase().includes(code.toUpperCase())) {
    return `${code} · ${name}`;
  }
  if (name) return name;
  if (code) return code;
  return label.label_text.trim();
}

interface Box2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

function boxesOverlap(a: Box2D, b: Box2D, paddingPx = 4): boolean {
  return !(
    a.maxX + paddingPx < b.minX ||
    a.minX - paddingPx > b.maxX ||
    a.maxY + paddingPx < b.minY ||
    a.minY - paddingPx > b.maxY
  );
}

/**
 * Pure screen-space priority & zoom-aware label placement resolver.
 * Higher-priority labels reserve screen space first; overlapping lower-priority labels
 * yield cleanly so dense building clusters remain legible.
 */
export function resolveVisibleLabelsForViewport(params: {
  labels: ManagedMapLabel[];
  zoom: number;
  preventOverlap: boolean;
  projectLngLat: (lng: number, lat: number) => { x: number; y: number } | null;
}): LabelPlacementResult {
  const { labels, zoom, preventOverlap, projectLngLat } = params;

  const eligible: ManagedMapLabel[] = [];
  const hiddenByZoomOrToggle: ManagedMapLabel[] = [];

  for (const lbl of labels) {
    if (lbl.coordinate_space !== "geographic") continue;
    if (lbl.archived_at || !lbl.is_visible) {
      hiddenByZoomOrToggle.push(lbl);
      continue;
    }
    if (zoom < lbl.min_zoom || zoom > lbl.max_zoom) {
      hiddenByZoomOrToggle.push(lbl);
      continue;
    }
    if (typeof lbl.lng !== "number" || typeof lbl.lat !== "number") {
      hiddenByZoomOrToggle.push(lbl);
      continue;
    }
    eligible.push(lbl);
  }

  // Sort strictly by descending priority, then shorter label first for deterministic layout
  const sorted = [...eligible].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.label_text.length - b.label_text.length;
  });

  if (!preventOverlap) {
    return {
      placed: sorted,
      hiddenByCollision: [],
      hiddenByZoomOrToggle,
    };
  }

  const placed: ManagedMapLabel[] = [];
  const hiddenByCollision: ManagedMapLabel[] = [];
  const occupied: Box2D[] = [];

  for (const lbl of sorted) {
    const pt = projectLngLat(lbl.lng!, lbl.lat!);
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
      hiddenByZoomOrToggle.push(lbl);
      continue;
    }

    const display = formatMapLabelDisplayText(lbl);
    const estWidth = Math.min(260, Math.max(36, display.length * (lbl.font_size * 0.58) + 16));
    const estHeight = lbl.font_size + 10;

    const box: Box2D = {
      minX: pt.x - estWidth / 2,
      maxX: pt.x + estWidth / 2,
      minY: pt.y - estHeight / 2,
      maxY: pt.y + estHeight / 2,
    };

    if (occupied.some((other) => boxesOverlap(box, other))) {
      hiddenByCollision.push(lbl);
      continue;
    }

    occupied.push(box);
    placed.push(lbl);
  }

  return {
    placed,
    hiddenByCollision,
    hiddenByZoomOrToggle,
  };
}
