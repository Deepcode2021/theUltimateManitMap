"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  CheckSquare,
  Compass,
  DoorOpen,
  ExternalLink,
  FileSpreadsheet,
  GraduationCap,
  History,
  Home,
  Layers,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Radar,
  Settings,
  Tag,
  Wrench,
  X,
} from "lucide-react";
import type { AdminProfile } from "@/lib/admin/types";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { Badge } from "@/components/ui/Badge";

interface AdminShellProps {
  profile: AdminProfile;
  children: React.ReactNode;
}

const NAV_ITEMS = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/map", label: "Map Editor", icon: MapIcon },
  { href: "/admin/buildings", label: "Buildings", icon: Building2 },
  { href: "/admin/labels", label: "Labels & Annotations", icon: Tag },
  { href: "/admin/departments", label: "Departments", icon: GraduationCap },
  { href: "/admin/hostels", label: "Hostels", icon: Home },
  { href: "/admin/floors", label: "Floors & Plans", icon: Layers },
  { href: "/admin/rooms", label: "Rooms & Spaces", icon: DoorOpen },
  { href: "/admin/facilities", label: "Facilities & POIs", icon: Wrench },
  { href: "/admin/data-import", label: "Import / Export", icon: FileSpreadsheet },
  { href: "/admin/discovery", label: "Data Discovery", icon: Radar },
  { href: "/admin/review", label: "Review & Publish", icon: CheckSquare },
  { href: "/admin/history", label: "Audit & History", icon: History },
  { href: "/admin/settings", label: "Settings & Roles", icon: Settings },
] as const;

export function AdminShell({ profile, children }: AdminShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSignOut = async () => {
    try {
      const sb = createSupabaseBrowserClient();
      await sb.auth.signOut();
      await fetch("/api/admin/logout", { method: "POST" }).catch(() => undefined);
    } finally {
      router.push("/admin/login");
      router.refresh();
    }
  };

  const navContent = (
    <div className="flex h-full flex-col bg-slate-900 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
            <Compass className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold leading-tight">MANIT Admin</div>
            <div className="text-[11px] text-slate-400">Campus GIS CMS</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 md:hidden"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3 custom-scrollbar">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/admin"
              ? pathname === "/admin"
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                active
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-300 hover:bg-slate-800 hover:text-white"
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-slate-800 p-3 space-y-2.5">
        <div className="rounded-xl bg-slate-800/80 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold text-white">
              {profile.display_name}
            </span>
            <Badge tone="osm">{profile.role}</Badge>
          </div>
          <div className="mt-0.5 truncate text-[11px] text-slate-400">{profile.email}</div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <ExternalLink className="h-3 w-3" />
            Public Map
          </Link>
          <button
            type="button"
            onClick={handleSignOut}
            className="flex items-center justify-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-rose-300 hover:bg-rose-950/50"
          >
            <LogOut className="h-3 w-3" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-slate-100">
      <div className="hidden h-full w-60 shrink-0 md:block">{navContent}</div>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 h-full w-64">{navContent}</div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5 md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-800"
          >
            <Menu className="h-4 w-4" />
            Admin Menu
          </button>
          <Badge tone="osm">{profile.role}</Badge>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
          {children}
        </main>
      </div>
    </div>
  );
}
