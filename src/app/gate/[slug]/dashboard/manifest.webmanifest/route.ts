import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Life OS PWA manifest, served from *inside* the gated dashboard so the
 * installed app opens straight to the dashboard (not the public site).
 * Returns 404 for a wrong/missing slug — same rule as every other admin route,
 * so the secret slug is never exposed to anyone who doesn't already have it.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  if (!process.env.GATE_SLUG || slug !== process.env.GATE_SLUG) {
    return new NextResponse("Not found", { status: 404 });
  }

  const manifest = {
    id: "/gate/dashboard",
    name: "Life OS",
    short_name: "Life OS",
    description: "Your personal Life OS — finance, board, planner, journal & more.",
    start_url: `/gate/${slug}/dashboard`,
    scope: `/gate/${slug}/`,
    display: "standalone",
    orientation: "portrait",
    background_color: "#0a0e19",
    theme_color: "#0a0e19",
    icons: [
      { src: "/lifeos/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/lifeos/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/lifeos/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };

  return NextResponse.json(manifest, {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "no-store",
    },
  });
}
