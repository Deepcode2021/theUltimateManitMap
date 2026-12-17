import type { GeoJsonGeometry } from "@/lib/admin/types";

export type EditorToolMode =
  | "render"
  | "select"
  | "polygon"
  | "rectangle"
  | "circle"
  | "linestring"
  | "point";

export type EditorWorkflowMode =
  | "draw"
  | "split"
  | "measure-distance"
  | "measure-area"
  | "pick-entrance";

export interface CanvasSketchItem {
  id: string;
  geometry: GeoJsonGeometry;
  mode: string;
}

export interface EditorHistorySnapshot {
  sketches: CanvasSketchItem[];
  activeId: string | null;
  selectedIds: string[];
  label: string;
}
