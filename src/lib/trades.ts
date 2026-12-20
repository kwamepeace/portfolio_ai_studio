import type { InvestmentPlain } from "@/lib/types/finance";

/**
 * The trade log, and the position derived from it.
 *
 * Units held and average cost used to be numbers you typed, which meant they
 * drifted the moment you forgot to update one after buying. Here they fall out
 * of what you actually recorded — the same reason goal progress is counted from
 * weekly moves rather than a slider.
 *
 * Cost basis is weighted average, not FIFO. For a portfolio this size the
 * difference is immaterial, and average cost is the figure a broker statement
 * shows you, so the numbers agree with what you can check.
 */

export type TradeSide = "buy" | "sell";

export interface Trade {
  id: string;
  date: string;             // ISO date
  side: TradeSide;
  units: number;
  price: number;            // per unit, in the holding's own currency
  fee?: number;             // commission or levy, same currency
  note?: string;
  /** Set when the matching cash movement was written to the ledger. */
  txnId?: string;
}

export interface Position {
  units: number;
  /** What the units still held cost, including the fees paid to get them. */
  costBasis: number;
  avgCost: number;
  /** Profit already banked by selling, net of fees. */
  realised: number;
  /** True when these figures came from the trade log rather than typed fields. */
  fromTrades: boolean;
  tradeCount: number;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
const money = (n: number) => Math.round(n * 100) / 100;

export function sortTrades(trades: Trade[]): Trade[] {
  return [...trades].sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
}

/**
 * Replay the log to get where a holding stands.
 *
 * Falls back to the typed shares_held/avg_cost when nothing has been logged,
 * so holdings recorded before the log existed keep working untouched.
 */
export function positionOf(plain: InvestmentPlain): Position {
  const trades = plain.trades ?? [];

  if (trades.length === 0) {
    const units = Number(plain.shares_held) || 0;
    const avgCost = Number(plain.avg_cost) || 0;
    return {
      units,
      costBasis: money(units * avgCost),
      avgCost,
      realised: 0,
      fromTrades: false,
      tradeCount: 0,
    };
  }

  let units = 0;
  let costBasis = 0;
  let realised = 0;

  for (const t of sortTrades(trades)) {
    const u = Number(t.units) || 0;
    const price = Number(t.price) || 0;
    const fee = Number(t.fee) || 0;
    if (u <= 0) continue;

    if (t.side === "buy") {
      units = round(units + u);
      costBasis += u * price + fee;      // fees are part of what it cost you
      continue;
    }

    // Selling more than is held would make the average meaningless, so cap it.
    const sold = Math.min(u, units);
    if (sold <= 0) continue;
    const avgAtSale = units > 0 ? costBasis / units : 0;

    realised += sold * price - fee - sold * avgAtSale;
    costBasis -= sold * avgAtSale;
    units = round(units - sold);
    if (units <= 0) { units = 0; costBasis = 0; }
  }

  return {
    units,
    costBasis: money(costBasis),
    avgCost: units > 0 ? money(costBasis / units) : 0,
    realised: money(realised),
    fromTrades: true,
    tradeCount: trades.length,
  };
}

export interface Performance extends Position {
  marketValue: number;
  unrealised: number;
  /** Realised plus unrealised — the whole story for this holding. */
  totalReturn: number;
  returnPct: number | null;
}

/** Position plus what it is worth now. All figures in the holding's currency. */
export function performanceOf(plain: InvestmentPlain): Performance {
  const position = positionOf(plain);
  const marketValue = money(position.units * (Number(plain.current_price) || 0));
  const unrealised = money(marketValue - position.costBasis);
  const totalReturn = money(position.realised + unrealised);

  // Percentage is against what was actually put in, so a holding sold at a
  // profit and rebought still reads sensibly.
  const invested = position.costBasis + Math.max(0, -position.realised);
  return {
    ...position,
    marketValue,
    unrealised,
    totalReturn,
    returnPct: invested > 0 ? Math.round((totalReturn / invested) * 1000) / 10 : null,
  };
}

/** Cash the trade moves: what you paid, or what you received. */
export function cashFlowOf(trade: Trade): number {
  const gross = (Number(trade.units) || 0) * (Number(trade.price) || 0);
  const fee = Number(trade.fee) || 0;
  return trade.side === "buy" ? money(gross + fee) : money(gross - fee);
}

/**
 * Profit banked from sales inside a window.
 *
 * The whole log must be replayed from the start regardless of the window: what
 * a sale earned depends on the average cost at that moment, which depends on
 * every buy before it. Only the attribution is filtered, never the replay.
 */
export function realisedBetween(
  plain: InvestmentPlain,
  from?: string,
  to?: string
): { realised: number; sales: number; unitsSold: number } {
  const trades = plain.trades ?? [];
  let units = 0;
  let costBasis = 0;
  let realised = 0;
  let sales = 0;
  let unitsSold = 0;

  for (const t of sortTrades(trades)) {
    const u = Number(t.units) || 0;
    const price = Number(t.price) || 0;
    const fee = Number(t.fee) || 0;
    if (u <= 0) continue;

    if (t.side === "buy") {
      units = round(units + u);
      costBasis += u * price + fee;
      continue;
    }

    const sold = Math.min(u, units);
    if (sold <= 0) continue;
    const avgAtSale = units > 0 ? costBasis / units : 0;
    const gain = sold * price - fee - sold * avgAtSale;

    costBasis -= sold * avgAtSale;
    units = round(units - sold);
    if (units <= 0) { units = 0; costBasis = 0; }

    const inWindow = (!from || t.date >= from) && (!to || t.date <= to);
    if (inWindow) { realised += gain; sales += 1; unitsSold += sold; }
  }

  return { realised: money(realised), sales, unitsSold };
}
