/**
 * Server-side rate lookup, shared by /api/fx and any Server Component that
 * needs to total a portfolio. Cached by Next's fetch cache, so repeated
 * renders cost one upstream call every six hours.
 */

export const FX_REVALIDATE = 21600;   // six hours

export interface ServerRates {
  rates: Record<string, number>;
  fetchedAt: string;
}

export async function fetchGhsRates(): Promise<ServerRates | null> {
  try {
    const res = await fetch("https://open.er-api.com/v6/latest/USD", {
      signal: AbortSignal.timeout(8000),
      next: { revalidate: FX_REVALIDATE },
    });
    if (!res.ok) throw new Error(`upstream ${res.status}`);

    const json: { result?: string; rates?: Record<string, number> } = await res.json();
    const ghsPerUsd = json?.rates?.GHS;
    if (json.result !== "success" || typeof ghsPerUsd !== "number" || ghsPerUsd <= 0) {
      throw new Error("no GHS rate in response");
    }

    // USDT/USDC are dollar stablecoins; treating them as USD is right to a cent.
    return {
      rates: { GHS: 1, USD: ghsPerUsd, USDT: ghsPerUsd, USDC: ghsPerUsd },
      fetchedAt: new Date().toISOString(),
    };
  } catch (err) {
    console.error("FX fetch failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Convert into cedis. Unknown currencies pass through rather than vanish. */
export function toGhsServer(amount: number, currency: string | undefined, rates: Record<string, number> | null): number {
  const code = (currency ?? "GHS").toUpperCase();
  if (code === "GHS" || !rates) return amount;
  const rate = rates[code];
  return typeof rate === "number" && rate > 0 ? amount * rate : amount;
}
