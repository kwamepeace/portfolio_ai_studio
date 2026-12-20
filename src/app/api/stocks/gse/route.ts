import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";



/** GET /api/stocks/gse — returns all GSE live prices via the JSON API */
export async function GET() {
  try {
    let res: Response | null = null;
    let lastErr = "";
    try {
      res = await fetch("https://dev.kwayisi.org/apis/gse/live", {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(4000),
        next: { revalidate: 300 },
      });
      if (!res.ok) lastErr = `upstream ${res.status}`;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : "fetch failed";
    }

    if (!res || !res.ok) {
      return NextResponse.json({ error: lastErr || "upstream error" }, { status: 502 });
    }

    const quotes: { name: string; price: number; change: number; volume: number }[] = await res.json();

    const prices: Record<string, { price: number; change: number; volume: number }> = {};

    for (const q of quotes) {
      if (q.name && typeof q.name === "string") {
        prices[q.name.toUpperCase()] = {
          price: q.price ?? 0,
          change: q.change ?? 0,
          volume: q.volume ?? 0,
        };
      }
    }

    return NextResponse.json({ prices, currency: "GHS" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "fetch failed";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
