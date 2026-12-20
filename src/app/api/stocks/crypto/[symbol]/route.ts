import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Map common ticker symbols → CoinGecko IDs
const COINGECKO_IDS: Record<string, string> = {
  btc: "bitcoin",
  eth: "ethereum",
  sol: "solana",
  bnb: "binancecoin",
  xrp: "ripple",
  ada: "cardano",
  doge: "dogecoin",
  dot: "polkadot",
  avax: "avalanche-2",
  matic: "matic-network",
  pol: "matic-network",
  link: "chainlink",
  uni: "uniswap",
  atom: "cosmos",
  ltc: "litecoin",
  near: "near",
  apt: "aptos",
  arb: "arbitrum",
  op: "optimism",
  sui: "sui",
  pepe: "pepe",
  shib: "shiba-inu",
  ton: "the-open-network",
  trx: "tron",
  xlm: "stellar",
};

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ symbol: string }> }
) {
  const { symbol } = await params;
  const sym = symbol.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!sym) return NextResponse.json({ error: "invalid symbol" }, { status: 400 });

  // Resolve CoinGecko ID — try alias first, then use raw symbol as ID
  const cgId = COINGECKO_IDS[sym] ?? sym;

  try {
    const res = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${cgId}&vs_currencies=usd`,
      {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      }
    );

    if (!res.ok) {
      return NextResponse.json({ error: `coingecko ${res.status}` }, { status: 502 });
    }

    const json = await res.json();
    const price = json[cgId]?.usd;

    if (price == null) {
      return NextResponse.json({ error: "price not found" }, { status: 404 });
    }

    return NextResponse.json({ symbol: symbol.toUpperCase(), price, currency: "USD" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "fetch failed";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
