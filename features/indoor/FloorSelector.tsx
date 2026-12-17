"use client";

import React from "react";
import { Layers } from "lucide-react";

export interface FloorTabOption {
  id: string;
  label: string;
  count: number;
  hasPlan?: boolean;
  verificationStatus?: string;
}

interface FloorSelectorProps {
  floors: FloorTabOption[];
  selectedFloorId: string;
  onSelectFloor: (floorId: string) => void;
}

export function FloorSelector({
  floors,
  selectedFloorId,
  onSelectFloor,
}: FloorSelectorProps) {
  if (floors.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Floor selector">
      <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        <Layers className="h-3.5 w-3.5" />
        Floors:
      </span>
      {floors.map((floor) => {
        const active = floor.id === selectedFloorId;
        return (
          <button
            key={floor.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onSelectFloor(floor.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
              active
                ? "border-blue-600 bg-blue-600 text-white shadow-xs"
                : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50"
            }`}
          >
            <span>{floor.label}</span>
            {floor.hasPlan && (
              <span
                className={`rounded px-1 text-[10px] font-semibold ${
                  active ? "bg-emerald-500 text-white" : "bg-emerald-100 text-emerald-800"
                }`}
              >
                Map
              </span>
            )}
            <span
              className={`rounded px-1 text-[10px] ${
                active ? "bg-blue-500 text-white" : "bg-slate-100 text-slate-500"
              }`}
            >
              {floor.count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
