import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sanitizeNextPath } from "@/lib/auth-errors";

/**
 * Handles Supabase Auth email confirmation & PKCE callback links.
 * Exchanges `?code=...` for a session cookie and redirects to a validated
 * in-app path (defaulting to `/app`, which routes into the dashboard without
 * leaking the secret GATE_SLUG).
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const safeNext = sanitizeNextPath(searchParams.get("next"), "/app");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(safeNext, request.url));
    }
  }

  const fallback = new URL("/app", request.url);
  fallback.searchParams.set("auth_error", "confirm_failed");
  return NextResponse.redirect(fallback);
}
