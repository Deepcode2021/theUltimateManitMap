import React from "react";

export type BadgeTone =
  | "verified"
  | "partial"
  | "unverified"
  | "review"
  | "unavailable"
  | "osm"
  | "historical"
  | "neutral";

const TONE_STYLES: Record<BadgeTone, string> = {
  verified: "bg-emerald-50 text-emerald-700 border-emerald-200",
  partial: "bg-amber-50 text-amber-800 border-amber-200",
  unverified: "bg-slate-100 text-slate-700 border-slate-200",
  review: "bg-orange-50 text-orange-800 border-orange-200",
  unavailable: "bg-rose-50 text-rose-700 border-rose-200",
  osm: "bg-blue-50 text-blue-700 border-blue-200",
  historical: "bg-purple-50 text-purple-700 border-purple-200",
  neutral: "bg-slate-50 text-slate-600 border-slate-200",
};

export function statusToTone(status: string | null | undefined): BadgeTone {
  const s = (status ?? "").toUpperCase();
  if (s === "VERIFIED") return "verified";
  if (s === "PARTIALLY_VERIFIED") return "partial";
  if (s === "REVIEW_NEEDED" || s === "CONFLICTING") return "review";
  if (s === "NOT_FOUND" || s === "UNAVAILABLE") return "unavailable";
  if (s === "MATCHED_OSM_CANDIDATE" || s === "OSM_CANDIDATE") return "osm";
  if (s.includes("HISTORICAL")) return "historical";
  return "unverified";
}

interface BadgeProps {
  children: React.ReactNode;
  tone?: BadgeTone;
  className?: string;
}

export function Badge({ children, tone = "neutral", className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-tight ${TONE_STYLES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
