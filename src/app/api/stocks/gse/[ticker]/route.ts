import { NextRequest, NextResponse } from "next/server";
import { resolveGseTicker } from "@/lib/markets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface GseQuote {
  name: string;
  price: number;
  change: number;
  volume: number;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await params;
  const raw = ticker.toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (!raw) return NextResponse.json({ error: "invalid ticker" }, { status: 400 });

  // Resolve alias → canonical name (uppercase)
  const sym = resolveGseTicker(raw);

  try {
    let res: Response | null = null;
    let lastErr = "";
    try {
      res = await fetch("https://dev.kwayisi.org/apis/gse/live", {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) lastErr = `upstream ${res.status}`;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : "fetch failed";
    }

    if (!res || !res.ok) {
      return NextResponse.json({ error: lastErr || "upstream error" }, { status: 502 });
    }

    const quotes: GseQuote[] = await res.json();
    const match = quotes.find((q) => q.name.toUpperCase() === sym);

    if (!match) {
      return NextResponse.json(
        { error: "ticker not found", sym, available: quotes.map((q) => q.name) },
        { status: 404 }
      );
    }

    return NextResponse.json({
      ticker: match.name,
      price: match.price,
      change: match.change,
      volume: match.volume,
      currency: "GHS",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "fetch failed";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
