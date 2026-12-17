#!/usr/bin/env node
/**
 * Secure Owner Bootstrap Script
 * Creates (or promotes) the initial OWNER account using SUPABASE_SERVICE_ROLE_KEY.
 * Usage:
 *   node scripts/bootstrap_owner.mjs --email owner@manit.ac.in --password "<STRONG_PASSWORD>" --name "Campus Map Owner"
 * Or set INITIAL_OWNER_EMAIL / INITIAL_OWNER_PASSWORD in environment variables.
 */

import { createClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}

function parseArgs(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--") && i + 1 < argv.length) {
      out[arg.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return out;
}

loadEnvLocal();
const args = parseArgs(process.argv);

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const email = args.email || process.env.INITIAL_OWNER_EMAIL;
const password = args.password || process.env.INITIAL_OWNER_PASSWORD;
const displayName = args.name || process.env.INITIAL_OWNER_NAME || "MANIT Map Owner";

if (!supabaseUrl || !serviceKey || supabaseUrl.includes("your-project-ref")) {
  console.error(
    "Error: Valid NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local or environment."
  );
  process.exit(1);
}

if (!email || !password || password.length < 12) {
  console.error(
    "Error: Provide --email and a strong --password (min 12 chars) via CLI args or env vars."
  );
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function run() {
  // Verify admin_profiles table exists before provisioning Auth user
  const { error: schemaErr } = await supabase
    .from("admin_profiles")
    .select("user_id")
    .limit(1);
  if (schemaErr) {
    throw new Error(
      `Schema check failed (${schemaErr.message}). Apply migrations 001-004 in Supabase SQL Editor before running bootstrap_owner.mjs.`
    );
  }

  const { data: listData, error: listErr } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (listErr) throw listErr;

  let user = listData.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());

  if (!user) {
    const { data: created, error: createErr } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: displayName },
    });
    if (createErr) throw createErr;
    user = created.user;
    console.log(`Created Auth user: ${user.id} (${email})`);
  } else {
    console.log(`Found existing Auth user: ${user.id} (${email})`);
  }

  const { error: profileErr } = await supabase.from("admin_profiles").upsert(
    {
      user_id: user.id,
      email,
      display_name: displayName,
      role: "OWNER",
      can_publish_directly: true,
      is_active: true,
    },
    { onConflict: "user_id" }
  );

  if (profileErr) throw profileErr;
  console.log(`Owner profile provisioned cleanly for ${email} (role=OWNER).`);
}

run().catch((err) => {
  console.error("Owner bootstrap failed:", err.message || err);
  process.exit(1);
});
