"use client";

import React from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default function AdminProtectedError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto flex min-h-[70vh] max-w-xl flex-col items-center justify-center p-6 text-center">
      <div className="rounded-2xl border border-rose-200 bg-white p-6 shadow-sm">
        <AlertTriangle className="mx-auto h-10 w-10 text-rose-600" />
        <h1 className="mt-3 text-lg font-bold text-slate-900">
          Supabase Database Connection or Schema Error
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          {error.message || "Unable to load campus admin data from Supabase."}
        </p>
        <p className="mt-2 text-[11px] text-slate-500">
          Verify <code className="font-mono">.env.local</code>, confirm migrations{" "}
          <code className="font-mono">001</code>–<code className="font-mono">004</code> and{" "}
          <code className="font-mono">seed.sql</code> were executed in Supabase SQL Editor, and check
          network access.
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
          <Link
            href="/"
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Public Campus Map
          </Link>
        </div>
      </div>
    </div>
  );
}
