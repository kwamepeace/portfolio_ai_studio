import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Metadata } from "next";
import GateLoginClient from "@/app/gate/[slug]/GateLoginClient";

/**
 * Installed-app launcher — the PWA's start_url.
 *
 * Launching the installed app opens this stable, slug-less route.
 * - Authenticated users are redirected server-side into the gated Life OS
 *   dashboard, so the secret GATE_SLUG is never exposed to an anonymous caller
 *   and never appears in the manifest (honors CLAUDE.md rule #1).
 * - Anonymous users get the standard login UI; on success the client reloads
 *   `/app`, which then redirects into the dashboard.
 *
 * Returns 404 when the gate isn't configured — same posture as every admin route.
 */
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { absolute: "Life OS" }, robots: { index: false, follow: false } };

export default async function AppLauncher({
  searchParams,
}: {
  searchParams: Promise<{ to?: string }>;
}) {
  const gateSlug = process.env.GATE_SLUG;
  if (!gateSlug) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    // Manifest shortcuts pass ?to=<page>. Only a known page name is honoured,
    // so the parameter can never be used to redirect somewhere unexpected.
    const { to } = await searchParams;
    const ALLOWED = new Set([
      "assistant", "finance", "investments", "debts", "goals",
      "planner", "journal", "review", "board", "vault", "faith",
    ]);
    const sub = to && ALLOWED.has(to) ? `/${to}` : "";
    redirect(`/gate/${gateSlug}/dashboard${sub}`);
  }

  return <GateLoginClient redirectTo="/app" />;
}
