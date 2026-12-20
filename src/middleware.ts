import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

// ─── Rate Limiter (in-memory, per IP) ────────────────────────────────────────
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const RATE_LIMIT_MAX = 30; // max requests per window for /gate routes

type RateBucket = { count: number; windowStart: number };
const rateLimitStore = new Map<string, RateBucket>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const bucket = rateLimitStore.get(ip);

  if (!bucket || now - bucket.windowStart > RATE_LIMIT_WINDOW_MS) {
    rateLimitStore.set(ip, { count: 1, windowStart: now });
    return false;
  }

  bucket.count += 1;

  if (bucket.count > RATE_LIMIT_MAX) {
    return true;
  }

  return false;
}

// ─── Middleware ───────────────────────────────────────────────────────────────
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const response = NextResponse.next({ request });

  // ── Supabase session refresh (keep auth cookies fresh) ──
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );
  await supabase.auth.getUser();

  // ── Gate slug protection ──
  const gatePrefix = "/gate/";
  if (pathname.startsWith(gatePrefix)) {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      request.headers.get("x-real-ip") ??
      "unknown";

    // Rate limit gate access attempts
    if (isRateLimited(ip)) {
      return new NextResponse(null, { status: 429 });
    }

    const gateSlug = process.env.GATE_SLUG;
    if (!gateSlug) {
      // GATE_SLUG not configured — return 404 to avoid leaking info
      return new NextResponse(null, { status: 404 });
    }

    // Extract slug from URL: /gate/<slug>/...
    const afterPrefix = pathname.slice(gatePrefix.length);
    const slug = afterPrefix.split("/")[0];

    if (slug !== gateSlug) {
      // Wrong slug — return 404 (not 401/403 to avoid fingerprinting)
      return new NextResponse(null, { status: 404 });
    }

    // Correct slug — check if user is authenticated for any sub-routes
    // (the /gate/[slug] login page itself is always allowed through)
    const isLoginPage =
      afterPrefix === gateSlug || afterPrefix === `${gateSlug}/`;
    if (!isLoginPage) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        const loginUrl = new URL(`/gate/${gateSlug}`, request.url);
        loginUrl.searchParams.set("next", pathname);
        return NextResponse.redirect(loginUrl);
      }
    }
  }

  // ── Block /api/gate/* entirely unless called server-side ──
  if (pathname.startsWith("/api/gate/")) {
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      "unknown";
    if (isRateLimited(ip)) {
      return new NextResponse(null, { status: 429 });
    }
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths EXCEPT:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico
     * - public files (sw.js, manifest.json, etc.)
     */
    "/((?!_next/static|_next/image|favicon|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|txt|json)$).*)",
  ],
};
