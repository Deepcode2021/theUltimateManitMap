"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Compass, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

interface AdminLoginFormProps {
  supabaseConfigured: boolean;
  reason?: string;
  nextPath?: string;
}

export function AdminLoginForm({
  supabaseConfigured,
  reason,
  nextPath = "/admin",
}: AdminLoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    reason === "not_authorized"
      ? "Your account does not have an active administrator role."
      : reason === "auth_required"
        ? "Please sign in with an authorized administrator account."
        : null
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabaseConfigured) return;

    setLoading(true);
    setErrorMsg(null);

    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setErrorMsg(error.message);
        setLoading(false);
        return;
      }

      const verifyRes = await fetch("/api/admin/overview", { method: "GET" });
      if (!verifyRes.ok) {
        const body = (await verifyRes.json().catch(() => ({}))) as { error?: string };
        await supabase.auth.signOut();
        setErrorMsg(
          body.error ??
            "Signed in, but this account lacks an active MANIT Admin Editor profile."
        );
        setLoading(false);
        return;
      }

      router.push(nextPath.startsWith("/admin") ? nextPath : "/admin");
      router.refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed.");
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="border-b border-slate-200 bg-slate-900 px-6 py-5 text-white">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600">
                <Compass className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-base font-bold">MANIT Digital Campus Admin</h1>
                <p className="text-xs text-slate-300">
                  Authorized GIS &amp; Directory Management
                </p>
              </div>
            </div>
            <Lock className="h-4 w-4 text-slate-400" />
          </div>
        </div>

        <div className="space-y-4 p-6">
          {!supabaseConfigured && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <div className="font-bold">Supabase Backend Not Configured</div>
                  <p className="mt-1 leading-relaxed">
                    Persistent database authentication and saving require{" "}
                    <code className="rounded bg-amber-100 px-1">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
                    <code className="rounded bg-amber-100 px-1">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>{" "}
                    in <code className="rounded bg-amber-100 px-1">.env.local</code>.
                  </p>
                  <p className="mt-1.5 text-[11px] text-amber-900">
                    Follow <code className="font-semibold">SUPABASE_SETUP.md</code> to run the
                    PostGIS migrations and provision the initial Owner via{" "}
                    <code className="font-mono">scripts/bootstrap_owner.mjs</code>.
                  </p>
                </div>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label
                htmlFor="admin-email"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Administrator Email
              </label>
              <input
                id="admin-email"
                type="email"
                required
                disabled={!supabaseConfigured || loading}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@manit.ac.in"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                Password
              </label>
              <input
                id="admin-password"
                type="password"
                required
                disabled={!supabaseConfigured || loading}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={!supabaseConfigured || loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              <KeyRound className="h-4 w-4" />
              {loading ? "Signing in..." : "Sign In to Admin Editor"}
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <ShieldCheck className="h-3.5 w-3.5 text-teal-600" />
              Role-Protected Access
            </div>
            <p className="mt-1">
              Public administrator registration is disabled. Accounts (<code className="font-mono">OWNER</code>,{" "}
              <code className="font-mono">ADMIN</code>, <code className="font-mono">EDITOR</code>,{" "}
              <code className="font-mono">REVIEWER</code>) are provisioned exclusively by the
              system Owner.
            </p>
          </div>

          <div className="pt-1 text-center">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Return to Public Campus Map
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
