import { executeTool } from "@/lib/ai/tools";
import { CATEGORIES } from "@/lib/categories";

/**
 * Answers the questions that don't need a model.
 *
 * Most of what gets asked here is a database query wearing a sentence: how much
 * on food last month, what are my balances, what do I owe. Sending those to an
 * API costs a round trip, burns a rate limit that is measured per minute, and
 * returns a number this app could have computed itself.
 *
 * So: match confidently or not at all. Anything ambiguous returns null and goes
 * to the model, which is what it is for. A wrong instant answer is far worse
 * than a slow correct one, so every pattern here demands a clear signal.
 */

export interface QuickAnswer {
  text: string;
  /** Shown as the tool chip, so it is obvious what was read. */
  toolLabel: string;
}

const GHS = (n: number) =>
  `₵${Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const iso = (d: Date) => d.toISOString().split("T")[0];

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return iso(d);
}

interface Range { from: string; to: string; label: string }

/** Relative dates people actually type. Undefined when nothing matches. */
function parseRange(q: string): Range | undefined {
  const today = iso(new Date());
  const now = new Date();

  const nDays = /\b(?:past|last|previous)\s+(\d{1,3})\s*days?\b/.exec(q);
  if (nDays) {
    const n = Number(nDays[1]);
    return { from: daysAgo(n - 1), to: today, label: `the last ${n} days` };
  }

  const nWeeks = /\b(?:past|last|previous)\s+(\d{1,2})\s*weeks?\b/.exec(q);
  if (nWeeks) {
    const n = Number(nWeeks[1]) * 7;
    return { from: daysAgo(n - 1), to: today, label: `the last ${n} days` };
  }

  const nMonths = /\b(?:past|last|previous)\s+(\d{1,2})\s*months?\b/.exec(q);
  if (nMonths) {
    const d = new Date(now);
    d.setMonth(d.getMonth() - Number(nMonths[1]));
    return { from: iso(d), to: today, label: `the last ${nMonths[1]} months` };
  }

  if (/\b(today)\b/.test(q)) return { from: today, to: today, label: "today" };
  if (/\byesterday\b/.test(q)) return { from: daysAgo(1), to: daysAgo(1), label: "yesterday" };

  if (/\b(this|current)\s+week\b/.test(q) || /\bthis week\b/.test(q)) {
    const d = new Date(now);
    const dow = d.getDay() === 0 ? 6 : d.getDay() - 1;   // weeks run Monday
    d.setDate(d.getDate() - dow);
    return { from: iso(d), to: today, label: "this week" };
  }
  if (/\b(last|past|previous)\s+week\b/.test(q)) {
    return { from: daysAgo(6), to: today, label: "the last 7 days" };
  }

  if (/\b(this|current)\s+month\b/.test(q)) {
    return { from: `${today.slice(0, 7)}-01`, to: today, label: "this month" };
  }
  if (/\b(last|previous)\s+month\b/.test(q)) {
    const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return { from: iso(d), to: iso(end), label: "last month" };
  }
  if (/\b(this|current)\s+year\b/.test(q)) {
    return { from: `${today.slice(0, 4)}-01-01`, to: today, label: "this year" };
  }

  return parseMonthRange(q);
}

/** Categories named in the question, matched on label words and id. */
function parseCategories(q: string): { ids: string[]; labels: string[] } {
  const ids: string[] = [];
  const labels: string[] = [];

  for (const c of CATEGORIES) {
    // Match the id, the full label, or any significant word from the label,
    // so "data", "airtime" and "Data & Airtime" all land on connectivity.
    const words = c.label.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2 && w !== "and");
    const needles = [c.id.toLowerCase(), c.label.toLowerCase(), ...words, ...c.hints];
    if (needles.some((n) => new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(q))) {
      ids.push(c.id);
      labels.push(c.label);
    }
  }
  return { ids, labels };
}


const MONTHS = ["january","february","march","april","may","june",
                "july","august","september","october","november","december"];

/** Month index from a full or three-letter name, or -1. */
function monthIndex(word: string): number {
  const w = word.toLowerCase();
  return MONTHS.findIndex((m) => m === w || m.slice(0, 3) === w.slice(0, 3));
}

const lastDay = (y: number, m: number) => iso(new Date(y, m + 1, 0));
const firstDay = (y: number, m: number) => iso(new Date(y, m, 1));

/**
 * Ranges written as month names. A month later than today is read as last
 * year's, since "from October to December" in March means the ones just gone.
 */
function parseMonthRange(q: string): Range | undefined {
  const now = new Date();
  const yearOf = (m: number) => (m > now.getMonth() ? now.getFullYear() - 1 : now.getFullYear());

  const span = /(?:from\s+)?([a-z]{3,9})\s+(?:to|until|through|till|-)\s+([a-z]{3,9})/.exec(q);
  if (span) {
    const a = monthIndex(span[1]), b = monthIndex(span[2]);
    if (a >= 0 && b >= 0) {
      const ya = yearOf(a);
      const yb = b < a ? ya + 1 : yearOf(b) < ya ? ya : yearOf(b);
      return {
        from: firstDay(ya, a),
        to: Math.min(new Date(yb, b, 1).getTime(), now.getTime()) === now.getTime() && yb === now.getFullYear() && b === now.getMonth()
          ? iso(now) : lastDay(yb, b),
        label: `${MONTHS[a]} to ${MONTHS[b]}`,
      };
    }
  }

  const since = /since\s+([a-z]{3,9})/.exec(q);
  if (since) {
    const m = monthIndex(since[1]);
    if (m >= 0) return { from: firstDay(yearOf(m), m), to: iso(now), label: `since ${MONTHS[m]}` };
  }

  const one = /(?:in|during|for)\s+([a-z]{3,9})/.exec(q);
  if (one) {
    const m = monthIndex(one[1]);
    if (m >= 0) {
      const y = yearOf(m);
      const isNow = y === now.getFullYear() && m === now.getMonth();
      return { from: firstDay(y, m), to: isNow ? iso(now) : lastDay(y, m), label: MONTHS[m] };
    }
  }
  return undefined;
}

/**
 * How many months a range actually covers.
 *
 * Counting calendar months *touched* overstates a rolling window: 24 April to
 * 24 August clips two partial months and would read as five, dropping the
 * average by a quarter. Elapsed days is the honest measure.
 */
function monthSpan(from: string, to: string): number {
  const days = (new Date(to).getTime() - new Date(from).getTime()) / 86400000 + 1;
  return Math.max(days / 30.4375, 0.25);
}

const isSpendQ  = (q: string) => /\b(spend|spent|spending|cost|paid|pay|expense|expenses)\b/.test(q);
const isEarnQ   = (q: string) => /\b(earn|earned|income|made|received|revenue)\b/.test(q);
const isHowMuch = (q: string) =>
  /(how much|how many|total|sum|what did i|what have i|average|avg|typical|per month|monthly|a month)/
    .test(q);

/**
 * Try to answer without the network. Returns null whenever anything is unclear,
 * which hands the question to the model untouched.
 */
export async function quickAnswer(question: string): Promise<QuickAnswer | null> {
  const q = question.toLowerCase().trim();
  if (q.length > 160) return null;                    // long asks are rarely simple
  if (/\b(should|why|advice|advise|recommend|think|plan|help me|explain|compare)\b/.test(q)) return null;
  if (/\b(add|record|log|save|delete|remove|set|update|transfer|move)\b/.test(q)) return null;  // writes

  // ── Balances ─────────────────────────────────────────────────────────────
  if (/\b(balance|balances|how much do i have|what do i have)\b/.test(q) && !isSpendQ(q)) {
    const r = await executeTool("get_account_balances", {});
    if (!r.ok) return null;
    const b = r.balances as Record<string, number>;
    return {
      toolLabel: "Reading account balances",
      text: `MoMo ${GHS(b.momo)}, Bank ${GHS(b.bank)}, Cash ${GHS(b.cash)} — ${GHS(Number(r.total))} in total.`,
    };
  }

  // ── Debts ────────────────────────────────────────────────────────────────
  if (/\b(owe|owed|debt|debts|who do i owe)\b/.test(q)) {
    const r = await executeTool("list_debts", {});
    if (!r.ok) return null;
    const owed = Number(r.total_owed) || 0;
    const lent = Number(r.total_lent) || 0;
    const debts = (r.debts ?? []) as { label: string; direction: string; remaining: number }[];
    const owing = debts.filter((d) => d.direction === "owe" && d.remaining > 0)
      .sort((a, b) => b.remaining - a.remaining).slice(0, 4)
      .map((d) => `${d.label} ${GHS(d.remaining)}`).join(", ");
    return {
      toolLabel: "Reading debts",
      text: owed === 0 && lent === 0
        ? "Nothing outstanding either way."
        : `You owe ${GHS(owed)}${owing ? ` — ${owing}` : ""}. Lent out: ${GHS(lent)}.`,
    };
  }


  // ── Portfolio: profit, gains, how the investments are doing ──────────────
  if (/(stock|stocks|share|shares|portfolio|invest|investment|investments|holding|holdings)/.test(q)
      || /(profit|gain|gains|return|returns|realised|realized)/.test(q)) {
    const range = parseRange(q);
    const r = await executeTool("get_portfolio_performance", {
      ...(range ? { from: range.from, to: range.to } : {}),
    });
    if (!r.ok) return null;
    const t = r.totals as Record<string, number | null>;
    const holdings = (r.holdings ?? []) as { ticker: string; unrealised: number; realised_in_range: number }[];

    const label = range ? ` in ${range.label}` : "";
    const realised = Number(t.realised_in_range) || 0;
    const unrealised = Number(t.unrealised) || 0;

    // A profit question is really about what was banked; a portfolio question
    // is about what it is worth. Answer whichever was actually asked.
    if (/(profit|gain|gains|realised|realized|made)/.test(q) && range) {
      const sellers = holdings.filter((h) => h.realised_in_range !== 0)
        .sort((a, b) => Math.abs(b.realised_in_range) - Math.abs(a.realised_in_range))
        .slice(0, 4)
        .map((h) => `${h.ticker} ${h.realised_in_range >= 0 ? "+" : "−"}${GHS(h.realised_in_range)}`)
        .join(", ");
      return {
        toolLabel: `Reading investments ${range.from} → ${range.to}`,
        text: realised === 0
          ? `You sold nothing${label}, so no profit was banked. Your holdings are ` +
            `${unrealised >= 0 ? "up" : "down"} ${GHS(unrealised)} on paper.`
          : `You banked ${realised >= 0 ? "" : "a loss of "}${GHS(realised)}${label} from sales` +
            `${sellers ? ` — ${sellers}` : ""}. Paper gain on what you still hold: ` +
            `${unrealised >= 0 ? "+" : "−"}${GHS(unrealised)}.`,
      };
    }

    return {
      toolLabel: "Reading investments",
      text: `Portfolio is worth ${GHS(Number(t.market_value))} against ${GHS(Number(t.cost_basis))} ` +
            `invested — ${unrealised >= 0 ? "up" : "down"} ${GHS(unrealised)} on paper` +
            `${realised !== 0 ? `, plus ${GHS(realised)} already banked` : ""}` +
            `${t.return_pct !== null ? ` (${t.return_pct}% total return)` : ""}.`,
    };
  }

  // ── Net worth / overall position ─────────────────────────────────────────
  if (/(net worth|networth|worth|position|how am i doing|overall)/.test(q)) {
    const r = await executeTool("get_financial_position", {});
    if (!r.ok) return null;
    const avail = r.available_now as Record<string, number>;
    const debts = r.debts as Record<string, number>;
    const pf = r.portfolio as Record<string, number>;
    return {
      toolLabel: "Reading your position",
      text: `Net worth ${GHS(Number(r.net_worth))}: ${GHS(avail.liquid_total)} liquid, ` +
            `${GHS(pf.value)} invested, ${GHS(debts.lent)} lent out, less ${GHS(debts.owed)} owed.`,
    };
  }

  // ── Subscriptions ────────────────────────────────────────────────────────
  if (/(subscription|subscriptions|recurring|renewals?)/.test(q)) {
    const r = await executeTool("list_subscriptions", {});
    if (!r.ok) return null;
    const subs = (r.subscriptions ?? []) as { name: string; amount: number }[];
    if (subs.length === 0) return { toolLabel: "Reading subscriptions", text: "No subscriptions logged." };
    return {
      toolLabel: "Reading subscriptions",
      text: `${subs.length} subscription${subs.length === 1 ? "" : "s"} costing ` +
            `${GHS(Number(r.monthly_equivalent))} a month: ` +
            subs.slice(0, 5).map((x) => `${x.name} ${GHS(x.amount)}`).join(", ") + ".",
    };
  }

  // ── Spending or income over a period ─────────────────────────────────────
  const spending = isSpendQ(q);
  const earning = isEarnQ(q);
  if ((spending || earning) && isHowMuch(q)) {
    const range = parseRange(q);
    if (!range) return null;                           // no clear period: let the model ask
    const { ids, labels } = parseCategories(q);

    // "Where does it go" style questions want the breakdown, not one number.
    const wantsBreakdown = /\b(on what|breakdown|categories|category|where|most|top)\b/.test(q);

    const args: Record<string, unknown> = {
      from: range.from, to: range.to, type: spending ? "out" : "in",
      ...(spending ? { kind: "expense" } : {}),
      ...(ids.length ? { categories: ids } : {}),
      ...(wantsBreakdown && !ids.length ? { group_by: "category" } : {}),
    };

    const r = await executeTool("sum_transactions", args);
    if (!r.ok) return null;

    const total = Number(r.total) || 0;
    const count = Number(r.count) || 0;
    const verb = spending ? "spent" : "earned";

    // "average income over the past 4 months" wants the rate, not the sum.
    if (/(average|avg|typical|per month|monthly|a month|each month)/.test(q)) {
      const months = monthSpan(range.from, range.to);
      const on2 = labels.length ? ` on ${labels.join(" and ")}` : "";
      return {
        toolLabel: `Reading ${spending ? "expenses" : "income"} ${range.from} → ${range.to}`,
        text: count === 0
          ? `Nothing logged${on2} in ${range.label}.`
          : `You ${verb} an average of ${GHS(total / months)} a month${on2} over ${range.label} ` +
            `— ${GHS(total)} across ${months} month${months === 1 ? "" : "s"}.`,
      };
    }
    const on = labels.length ? ` on ${labels.join(" and ")}` : "";

    if (count === 0) {
      return {
        toolLabel: `Reading ${spending ? "expenses" : "income"} ${range.from} → ${range.to}`,
        text: `Nothing logged${on} in ${range.label}.`,
      };
    }

    const groups = (r.groups ?? []) as { key: string; total: number }[];
    const breakdown = wantsBreakdown && groups.length
      ? " " + groups.slice(0, 4).map((g) => `${g.key} ${GHS(g.total)}`).join(", ") + "."
      : "";

    return {
      toolLabel: `Reading ${spending ? "expenses" : "income"} ${range.from} → ${range.to}`,
      text: `You ${verb} ${GHS(total)}${on} in ${range.label}, across ${count} ` +
            `entr${count === 1 ? "y" : "ies"}.${breakdown}`,
    };
  }

  return null;
}
