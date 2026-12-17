import { NextResponse } from "next/server";
import { requireAdminApiAuth } from "@/lib/admin/auth";
import { SupabaseCampusRepo } from "@/lib/admin/supabase-repo";
import fs from "node:fs";
import path from "node:path";
import type { DiscoveryCandidateRecord, DiscoverySourceRecord } from "@/lib/admin/types";

export async function GET() {
  const auth = await requireAdminApiAuth("view_discovery");
  if (!auth.ok) return auth.response;

  try {
    const repo = new SupabaseCampusRepo();
    const res = await repo.fetchDiscoveryData(auth.session.profile);
    return NextResponse.json({
      ok: true,
      migrationRequired: res.migrationRequired,
      notice: res.notice ?? null,
      sources: res.sources,
      candidates: res.candidates,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load discovery records." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requireAdminApiAuth("view_discovery");
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as {
      action:
        | "STAGE_BUNDLE"
        | "LOAD_PROCESSED_BUNDLE"
        | "STAGE_MANUAL_CANDIDATE"
        | "DECIDE";
      sources?: unknown[];
      candidates?: unknown[];
      source?: unknown;
      candidate?: unknown;
      decision?: unknown;
    };

    const repo = new SupabaseCampusRepo();

    if (body.action === "LOAD_PROCESSED_BUNDLE") {
      const bundlePath = path.join(
        process.cwd(),
        "data",
        "processed",
        "discovery_bundle.json"
      );
      if (!fs.existsSync(bundlePath)) {
        return NextResponse.json(
          {
            error:
              "data/processed/discovery_bundle.json not found. Run `python scripts/run_discovery_pipeline.py` first.",
          },
          { status: 400 }
        );
      }
      const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf-8")) as {
        sources?: DiscoverySourceRecord[];
        candidates?: DiscoveryCandidateRecord[];
      };
      const staged = await repo.stageDiscoveryBundle(
        auth.session.profile,
        bundle.sources ?? [],
        bundle.candidates ?? []
      );
      return NextResponse.json({ ok: true, ...staged });
    }

    if (body.action === "STAGE_BUNDLE") {
      const staged = await repo.stageDiscoveryBundle(
        auth.session.profile,
        body.sources ?? [],
        body.candidates ?? []
      );
      return NextResponse.json({ ok: true, ...staged });
    }

    if (body.action === "STAGE_MANUAL_CANDIDATE") {
      const sources = body.source ? [body.source] : [];
      const candidates = body.candidate ? [body.candidate] : [];
      if (candidates.length === 0) {
        return NextResponse.json({ error: "candidate payload is required." }, { status: 400 });
      }
      const staged = await repo.stageDiscoveryBundle(
        auth.session.profile,
        sources,
        candidates
      );
      return NextResponse.json({ ok: true, ...staged });
    }

    if (body.action === "DECIDE") {
      if (!body.decision) {
        return NextResponse.json({ error: "decision payload is required." }, { status: 400 });
      }
      const result = await repo.decideDiscoveryCandidate(
        auth.session.profile,
        body.decision
      );
      return NextResponse.json({ ok: true, ...result });
    }

    return NextResponse.json({ error: "Unsupported discovery action." }, { status: 400 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Discovery operation failed.";
    const status =
      msg.startsWith("Forbidden") ||
      msg.includes("not permitted") ||
      msg.includes("OWNER")
        ? 403
        : 400;
    return NextResponse.json({ error: msg }, { status });
  }
}
