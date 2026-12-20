/**
 * Currency conversion for holdings priced outside cedis.
 *
 * Everything in this app reports in GHS. Holdings can be priced in USD or USDT,
 * and summing those at face value undervalues them by roughly the exchange
 * rate — so every portfolio total goes through here.
 *
 * A rate is cached in memory for the session and mirrored to localStorage, so a
 * failed fetch falls back to the last known rate rather than silently reverting
 * to 1:1. When nothing is known at all, `stale` is true and callers should say
 * the total is unconverted rather than presenting it as fact.
 */

export interface FxRates {
  /** Cedis per one unit of the currency. */
  rates: Record<string, number>;
  fetchedAt: string;
  stale: boolean;
}

const STORAGE_KEY = "lifeos:fx:v1";
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

const FALLBACK: FxRates = {
  rates: { GHS: 1 },
  fetchedAt: "",
  stale: true,
};

let memo: { value: FxRates; at: number } | null = null;
let inFlight: Promise<FxRates> | null = null;

function readStored(): FxRates | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FxRates;
    return parsed?.rates?.GHS ? parsed : null;
  } catch {
    return null;
  }
}

/** Current rates, from memory, then the network, then the last known set. */
export async function getFxRates(): Promise<FxRates> {
  if (memo && Date.now() - memo.at < MAX_AGE_MS) return memo.value;
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const res = await fetch("/api/fx");
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      if (!json?.rates?.GHS) throw new Error("malformed");

      const value: FxRates = { rates: json.rates, fetchedAt: json.fetchedAt, stale: false };
      memo = { value, at: Date.now() };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(value)); } catch { /* quota */ }
      return value;
    } catch {
      // Last known rate beats pretending a dollar is a cedi.
      const stored = readStored();
      const value = stored ? { ...stored, stale: true } : FALLBACK;
      memo = { value, at: Date.now() };
      return value;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

/** Convert an amount into cedis. Unknown currencies pass through unchanged. */
export function toGhs(amount: number, currency: string | undefined, fx: FxRates): number {
  const code = (currency ?? "GHS").toUpperCase();
  if (code === "GHS") return amount;
  const rate = fx.rates[code];
  return typeof rate === "number" && rate > 0 ? amount * rate : amount;
}

/** True when a currency would be summed at face value for want of a rate. */
export function isUnconverted(currency: string | undefined, fx: FxRates): boolean {
  const code = (currency ?? "GHS").toUpperCase();
  return code !== "GHS" && !(typeof fx.rates[code] === "number" && fx.rates[code] > 0);
}
