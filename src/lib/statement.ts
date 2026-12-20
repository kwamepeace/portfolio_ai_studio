import type { Trade } from "@/lib/trades";
import type { InvestmentRow } from "@/lib/types/finance";

/**
 * Reads a broker statement into trades.
 *
 * Statements are the authoritative record of what you actually paid, so this
 * exists to stop trades being re-typed — and re-typed wrongly. Parsing is kept
 * separate from the PDF plumbing so each broker's line format can be tested
 * directly.
 *
 * Adding a broker is one entry in FORMATS: a name, a detector, and a line
 * parser. Everything downstream — dedup, the review screen, holding creation —
 * is broker-agnostic and works off the shared ParsedTrade shape. Lines a parser
 * does not recognise are reported, never dropped, so a format drift shows up as
 * "N lines not understood" rather than a silently half-imported statement.
 */

type AssetClass = InvestmentRow["asset_class"];

export interface ParsedTrade {
  date: string;               // ISO
  ticker: string;
  side: "buy" | "sell";
  units: number;
  price: number;
  fee: number;
  /** Best guess at where a newly-created holding belongs. */
  assetClass: AssetClass;
  /** Shares moved in without a purchase price — the cost must be supplied. */
  needsPrice?: boolean;
  raw: string;
}

export interface StatementParse {
  /** Which broker format matched, for the review screen. */
  broker: string;
  trades: ParsedTrade[];
  /** Lines that looked like activity but did not match any known shape. */
  unparsed: string[];
  from?: string;
  to?: string;
}

const num = (s: string) => Number(s.replace(/,/g, ""));

/** dd/mm/yyyy → ISO. */
function toIso(d: string): string {
  const [dd, mm, yyyy] = d.split("/");
  return `${yyyy}-${mm}-${dd}`;
}

interface BrokerFormat {
  name: string;
  /** True when this parser recognises the document. */
  detect: (text: string) => boolean;
  /** Parse one line into a trade, or null. Push unrecognised-but-activity lines. */
  parseLine: (line: string, push: (t: ParsedTrade) => void, report: (l: string) => void) => void;
}

// ── IC Securities ────────────────────────────────────────────────────────────
// "12/03/2025  Bought 50 CAL at .77 for a consideration of 38.50 and total charges of .96  0.00  -39.46"
const IC_LINE = /^(\d{2}\/\d{2}\/\d{4})\s+(.*?)\s+([\d,]+\.\d{2})\s+(-?[\d,]+\.\d{2})$/;
const IC_TRADE =
  /^(Bought|Sold)\s+([\d,]+(?:\.\d+)?)\s+([A-Z][A-Z0-9]*)\s+at\s+([\d,]*\.?\d+)\s+for a consideration of\s+([\d,]*\.?\d+)\s+and total charges of\s+([\d,]*\.?\d+)/i;
const IC_DEPOSIT = /^Deposit(?:ed)?\s+([\d,]+(?:\.\d+)?)\s+of\s+([A-Z][A-Z0-9]*)/i;
const IC_ACTIVITY = /^(Bought|Sold|Deposit)/i;

// ── Black Star Advisors (mutual funds) ───────────────────────────────────────
// "12/05/2026 12/05/2026 Purchase CIS/CCMF - - 1.3442 74.3936915 100.00 - 100.00 GHS"
const BS_TRADE =
  /^(\d{2}\/\d{2}\/\d{4})\s+\d{2}\/\d{2}\/\d{4}\s+(Purchase|Sell)\s+CIS\/([A-Z0-9-]+)\s+\S+\s+\S+\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+(-|[\d.]+)\s+([\d.]+)\s+GHS/i;
const BS_ACTIVITY = /\b(Purchase|Sell)\s+CIS\//i;

const FORMATS: BrokerFormat[] = [
  {
    name: "Black Star Advisors",
    detect: (t) => /black\s*star/i.test(t) || /CIS\/[A-Z]/.test(t),
    parseLine: (line, push, report) => {
      const m = BS_TRADE.exec(line);
      if (m) {
        const [, date, activity, ticker, price, qty, , fee] = m;
        push({
          date: toIso(date),
          ticker: ticker.toUpperCase(),
          side: /^purchase$/i.test(activity) ? "buy" : "sell",
          units: num(qty),
          price: num(price),
          fee: fee === "-" ? 0 : num(fee),
          assetClass: "fund",
          raw: line,
        });
        return;
      }
      if (BS_ACTIVITY.test(line)) report(line);
    },
  },
  {
    name: "IC Securities",
    detect: (t) => /consideration of/i.test(t),
    parseLine: (line, push, report) => {
      const m = IC_LINE.exec(line);
      if (!m) return;
      const desc = m[2].trim();

      const t = IC_TRADE.exec(desc);
      if (t) {
        const [, side, units, ticker, price, , fee] = t;
        push({
          date: toIso(m[1]),
          ticker: ticker.toUpperCase(),
          side: /^bought$/i.test(side) ? "buy" : "sell",
          units: num(units),
          price: num(price),
          fee: num(fee),
          assetClass: "local_stock",
          raw: desc,
        });
        return;
      }

      const d = IC_DEPOSIT.exec(desc);
      if (d) {
        push({
          date: toIso(m[1]),
          ticker: d[2].toUpperCase(),
          side: "buy",
          units: num(d[1]),
          price: 0,
          fee: 0,
          needsPrice: true,          // transferred in; no price on the statement
          assetClass: "local_stock",
          raw: desc,
        });
        return;
      }

      if (IC_ACTIVITY.test(desc)) report(desc);
    },
  },
];

export function parseStatement(text: string): StatementParse {
  const format = FORMATS.find((f) => f.detect(text)) ?? FORMATS[FORMATS.length - 1];

  const trades: ParsedTrade[] = [];
  const unparsed: string[] = [];
  const push = (t: ParsedTrade) => trades.push(t);
  const report = (l: string) => unparsed.push(l);

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line) format.parseLine(line, push, report);
  }

  const dates = trades.map((t) => t.date).sort();
  return {
    broker: format.name,
    trades,
    unparsed,
    from: dates[0],
    to: dates[dates.length - 1],
  };
}

/**
 * Identity of a trade, so re-importing the same statement adds nothing.
 *
 * Two genuinely identical fills on one day are indistinguishable on paper, so
 * they are counted rather than deduplicated away: three identical fills keep
 * three. Prices are compared with tolerance because parsers round differently.
 */
export function tradeKey(t: { date: string; side: string; units: number; price: number }): string {
  return `${t.date}|${t.side}|${round4(t.units)}|${round4(t.price)}`;
}

const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

/** Which parsed trades are not already in the log, honouring duplicate fills. */
export function newTrades(parsed: ParsedTrade[], existing: Trade[]): ParsedTrade[] {
  const have = new Map<string, number>();
  for (const t of existing) {
    const k = tradeKey(t);
    have.set(k, (have.get(k) ?? 0) + 1);
  }

  const fresh: ParsedTrade[] = [];
  for (const p of parsed) {
    const k = tradeKey(p);
    const remaining = have.get(k) ?? 0;
    if (remaining > 0) have.set(k, remaining - 1);
    else fresh.push(p);
  }
  return fresh;
}
