import { NextResponse } from "next/server";
import { fetchGhsRates } from "@/lib/fx.server";

export const runtime = "nodejs";
export const revalidate = 21600;   // six hours — must be a literal for Next

/**
 * GET /api/fx — how many cedis one unit of each supported currency is worth.
 *
 * Public rates, no key, and nothing about the user is sent, so this needs no
 * auth. Holdings are priced in USD, USDT, or GHS; without this every total
 * summed them at 1:1 and undervalued foreign holdings roughly tenfold.
 */
export async function GET() {
  const result = await fetchGhsRates();
  if (!result) {
    return NextResponse.json({ error: "Could not fetch exchange rates." }, { status: 502 });
  }
  return NextResponse.json({ base: "GHS", ...result, source: "open.er-api.com" });
}
