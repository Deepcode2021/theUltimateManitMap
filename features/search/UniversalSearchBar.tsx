"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  Building2,
  DoorOpen,
  GraduationCap,
  Home,
  MapPin,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type { SearchResultItem } from "@/lib/types";
import { searchCampusItems } from "@/lib/search";
import { Badge } from "@/components/ui/Badge";

interface UniversalSearchBarProps {
  searchIndex: SearchResultItem[];
  onSelectResult: (item: SearchResultItem) => void;
}

const SUGGESTED_QUERIES = [
  "Learning Resource Centre",
  "Main Building",
  "New Teaching Block",
  "Hostel 7",
  "Mechanical",
  "TC-102",
  "SBI ATM",
];

function KindIcon({ kind }: { kind: SearchResultItem["kind"] }) {
  switch (kind) {
    case "building":
    case "osm_structure":
      return <Building2 className="h-4 w-4 text-blue-600" />;
    case "department":
      return <GraduationCap className="h-4 w-4 text-teal-600" />;
    case "hostel":
      return <Home className="h-4 w-4 text-indigo-600" />;
    case "room":
    case "library_space":
      return <DoorOpen className="h-4 w-4 text-amber-600" />;
    default:
      return <MapPin className="h-4 w-4 text-rose-600" />;
  }
}

export function UniversalSearchBar({
  searchIndex,
  onSelectResult,
}: UniversalSearchBarProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const results = useMemo(() => searchCampusItems(searchIndex, query, 14), [searchIndex, query]);

  const handleChoose = (item: SearchResultItem) => {
    onSelectResult(item);
    setQuery(item.title);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && e.key !== "Escape") setOpen(true);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((prev) => Math.min(prev + 1, Math.max(0, results.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((prev) => Math.max(prev - 1, 0));
    } else if (e.key === "Enter" && results[activeIdx]) {
      e.preventDefault();
      handleChoose(results[activeIdx]);
    } else if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
    }
  };

  return (
    <div className="relative">
      <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm transition focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-100">
        <Search className="h-4 w-4 shrink-0 text-slate-400" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIdx(0);
            setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search buildings, departments, hostels, rooms..."
          aria-label="Search MANIT campus"
          className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setActiveIdx(0);
              setOpen(true);
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {open && (
        <>
          <div
            className="fixed inset-0 z-30"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div className="absolute top-full right-0 left-0 z-40 mt-1.5 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl custom-scrollbar">
            {query.trim() === "" ? (
              <div className="p-3">
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <Sparkles className="h-3.5 w-3.5 text-blue-500" />
                  Quick Search Suggestions
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {SUGGESTED_QUERIES.map((sq) => (
                    <button
                      key={sq}
                      type="button"
                      onClick={() => {
                        setQuery(sq);
                        setActiveIdx(0);
                        inputRef.current?.focus();
                      }}
                      className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                    >
                      {sq}
                    </button>
                  ))}
                </div>
                <p className="mt-2.5 text-[11px] text-slate-500">
                  Searches 43 buildings, 24 departments/centres, 12 hostels, 15 rooms, 38 LRC
                  spaces, facilities, and OSM campus landmarks.
                </p>
              </div>
            ) : results.length === 0 ? (
              <div className="p-4 text-center">
                <p className="text-sm font-medium text-slate-700">
                  No verified or mapped matches for &ldquo;{query}&rdquo;
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Try searching by building ID (e.g. MANIT-B06), hostel number, room code (TC-102,
                  CH-201), or department.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 py-1" role="listbox">
                {results.map((item, idx) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleChoose(item)}
                      onMouseEnter={() => setActiveIdx(idx)}
                      className={`flex w-full items-start gap-2.5 px-3 py-2 text-left transition ${
                        idx === activeIdx ? "bg-blue-50/80" : "hover:bg-slate-50"
                      }`}
                    >
                      <span className="mt-0.5 shrink-0 rounded-lg bg-slate-100 p-1.5">
                        <KindIcon kind={item.kind} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-slate-900">
                            {item.title}
                          </span>
                          <Badge
                            tone={
                              item.badgeText === "OSM Footprint" || item.badgeText === "OSM Pin"
                                ? "osm"
                                : item.badgeText === "Match Review" ||
                                    item.badgeText === "Review Match"
                                  ? "review"
                                  : item.badgeText === "Unmapped" ||
                                      item.badgeText === "Building Unresolved"
                                    ? "unavailable"
                                    : "neutral"
                            }
                          >
                            {item.badgeText}
                          </Badge>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-500">{item.subtitle}</p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
