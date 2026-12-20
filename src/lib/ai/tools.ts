import { localList, create as dbCreate, update as dbUpdate } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { adjustAccountBalance } from "@/lib/supabase/utils";
import { weekKey } from "@/lib/goals";
import { getFxRates, toGhs, isUnconverted } from "@/lib/fx";
import { cashFlow, kindOf } from "@/lib/money";
import { CATEGORIES, categoryLabel, guessCategory } from "@/lib/categories";
import { performanceOf, realisedBetween, positionOf, type Trade } from "@/lib/trades";
import { loadPots, createPot, moveSavings as moveSavingsTransfer } from "@/lib/pots";
import { GOAL_TYPES, type GoalPlain } from "@/lib/goals";
import type {
  TransactionRow, TransactionPlain, AccountKey, CoreAccount,
  DebtRow, DebtPlain, InvestmentRow, InvestmentPlain,
} from "@/lib/types/finance";

/** JSON-Schema-ish shape Gemini accepts for function declarations. */
export interface ToolDeclaration {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

const ACCOUNTS: CoreAccount[] = ["momo", "bank", "cash"];

/** Spelled out for the model so it filters directly instead of guessing with text search. */
const categoryParam = {
  type: "string",
  enum: CATEGORIES.map((c) => c.id),
  description:
    "Spending category. " +
    CATEGORIES.map((c) => `${c.id} = ${c.label}`).join("; ") + ".",
};

const accountParam = {
  type: "string",
  enum: ACCOUNTS,
  description: "Which account: momo, bank, or cash.",
};

const dateParam = (what: string) => ({
  type: "string",
  description: `${what} as an ISO date (YYYY-MM-DD).`,
});

/** Tools that change data. These are never run without the user confirming. */
export const MUTATING_TOOLS = new Set([
  "add_transaction",
  "add_transfer",
  "set_account_balance",
  "record_debt_payment",
  "create_debt",
  "top_up_debt",
  "log_trade",
  "move_savings",
  "create_goal",
  "add_subscription",
]);

export const TOOL_DECLARATIONS: ToolDeclaration[] = [
  {
    name: "sum_transactions",
    description:
      "Total up transactions over a date range, optionally grouped. Answers 'how much did I spend " +
      "last week', 'what did I earn in July', 'where does my money go'. Every expense carries a " +
      "category, so filter by category rather than searching text — one call with the right category " +
      "beats several guesses. Pass `categories` to cover more than one in a single call. " +
      "Transfers between the user's own accounts are excluded unless type is 'transfer'.",
    parameters: {
      type: "object",
      properties: {
        from: dateParam("Start of the range, inclusive"),
        to: dateParam("End of the range, inclusive"),
        type: { type: "string", enum: ["in", "out", "transfer"], description: "Income, expense, or transfers." },
        account: accountParam,
        search: { type: "string", description: "Only count entries whose source or note contains this text." },
        kind: {
          type: "string",
          enum: ["expense", "saving", "investment", "debt_payment"],
          description:
            "Narrow outflows to one kind. Without it, type 'out' covers everything that left the " +
            "account, including money saved — which is not spending. Pass 'expense' for spending.",
        },
        group_by: {
          type: "string",
          enum: ["none", "source", "account", "month", "day"],
          description: "How to break the total down. Defaults to none.",
        },
      },
    },
  },
  {
    name: "list_transactions",
    description:
      "List individual transactions matching a filter, newest first. Use when the user wants to see " +
      "specific entries rather than a total.",
    parameters: {
      type: "object",
      properties: {
        from: dateParam("Start of the range, inclusive"),
        to: dateParam("End of the range, inclusive"),
        type: { type: "string", enum: ["in", "out", "transfer"] },
        account: accountParam,
        category: categoryParam,
        search: { type: "string", description: "Free-text match on source or note. Prefer category." },
        limit: { type: "number", description: "Maximum entries to return (default 25, max 100)." },
      },
    },
  },
  {
    name: "get_account_balances",
    description: "Current balance of every account (momo, bank, cash) plus the total.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "list_debts",
    description: "Debts the user owes and money they have lent out, with amounts paid and remaining.",
    parameters: {
      type: "object",
      properties: {
        direction: { type: "string", enum: ["owe", "lent", "all"], description: "Defaults to all." },
        include_closed: { type: "boolean", description: "Include settled debts. Defaults to false." },
      },
    },
  },
  {
    name: "list_investments",
    description: "Investment holdings with current price, units held, target, and current value.",
    parameters: {
      type: "object",
      properties: {
        asset_class: {
          type: "string",
          enum: ["local_stock", "foreign_stock", "crypto", "fund"],
          description: "Optional filter. Omit for the whole portfolio.",
        },
      },
    },
  },
  {
    name: "get_financial_position",
    description:
      "The authoritative picture of what the user is worth and what they can actually spend today: " +
      "balances, portfolio, debts, net worth, recent cash-flow rates, and a reconciliation check. " +
      "Call this FIRST for any question about affording, allocating, saving toward, or reaching a " +
      "target. It distinguishes money that exists now from income rates, which are not the same and " +
      "must never be added together.",
    parameters: {
      type: "object",
      properties: {
        months: { type: "number", description: "How many months of cash flow to average (default 3, max 12)." },
      },
    },
  },
  {
    name: "get_portfolio_performance",
    description:
      "How the investments have actually done: cost basis, market value, unrealised gain, and profit " +
      "banked from sales — per holding and in total. Pass a date range to ask what was made from " +
      "sales in that window, e.g. 'my stock profit from February to May'. Use this for any question " +
      "about profit, gains, returns, or how an investment is doing.",
    parameters: {
      type: "object",
      properties: {
        from: dateParam("Only count sales on or after this date"),
        to: dateParam("Only count sales on or before this date"),
        ticker: { type: "string", description: "Limit to one holding, e.g. MTNGH." },
      },
    },
  },
  {
    name: "list_goals",
    description:
      "The user's stated goals and deadlines. WARNING: the progress and status fields are " +
      "self-reported — a slider the user set by hand and may not have touched in months. They are " +
      "a claim, not evidence. Never compute an amount remaining from them, and never state progress " +
      "as fact. To judge a goal, read the actual money with get_financial_position and " +
      "sum_transactions instead.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "list_subscriptions",
    description: "Recurring subscriptions with amount, frequency, and next billing date.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "add_transaction",
    description:
      "Record a new income or expense. Use for requests like 'add an income of 200 cedis to momo from Dad' " +
      "or 'log 50 cedis spent on fuel'. Always set a category on an expense — an uncategorised " +
      "entry is invisible to budgets and to spending breakdowns. When one message describes several " +
      "purchases, record each as its own entry with its own category rather than combining them, " +
      "since a lumped entry cannot be attributed. The user confirms before it is saved.",
    parameters: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["in", "out"], description: "'in' for income, 'out' for an expense." },
        amount: { type: "number", description: "Amount in Ghana cedis. Must be greater than zero." },
        source: { type: "string", description: "Who or what it came from / went to, e.g. 'Dad', 'Fuel'." },
        account: accountParam,
        category: {
          ...categoryParam,
          description:
            "Which spending category this belongs to — set it on every expense so budgets and " +
            "'where did my money go' work. " + categoryParam.description,
        },
        kind: {
          type: "string",
          enum: ["expense", "saving", "investment", "debt_payment", "lending"],
          description:
            "What the outflow really is. Defaults to expense. Use 'saving' or 'investment' when " +
            "money is being set aside rather than spent — those must never count as spending.",
        },
        date: dateParam("Date of the transaction; defaults to today"),
        note: { type: "string", description: "Optional extra detail." },
      },
      required: ["type", "amount", "source", "account"],
    },
  },
  {
    name: "add_transfer",
    description:
      "Move money between the user's own accounts, e.g. 'move 300 from momo to bank'. Recorded as a " +
      "transfer, so it does not count as income or expense. The user confirms before it is saved.",
    parameters: {
      type: "object",
      properties: {
        from_account: { ...accountParam, description: "Account the money leaves." },
        to_account: { ...accountParam, description: "Account the money lands in." },
        amount: { type: "number", description: "Amount in Ghana cedis. Must be greater than zero." },
        date: dateParam("Date of the transfer; defaults to today"),
        note: { type: "string" },
      },
      required: ["from_account", "to_account", "amount"],
    },
  },
  {
    name: "set_account_balance",
    description:
      "Overwrite an account balance with a known figure, e.g. after checking the real bank app. " +
      "Prefer add_transaction when money actually moved. The user confirms before it is saved.",
    parameters: {
      type: "object",
      properties: {
        account: accountParam,
        amount: { type: "number", description: "The new balance in Ghana cedis." },
      },
      required: ["account", "amount"],
    },
  },
  {
    name: "record_debt_payment",
    description:
      "Log a payment against an existing debt, e.g. 'I paid Kofi 100 today'. Look the debt up with " +
      "list_debts first to get its id. The user confirms before it is saved.",
    parameters: {
      type: "object",
      properties: {
        debt_id: { type: "string", description: "id from list_debts." },
        amount: { type: "number", description: "Payment amount in Ghana cedis." },
        date: dateParam("Date of the payment; defaults to today"),
        account: { ...accountParam, description: "Account the payment came from, if known." },
        note: { type: "string" },
      },
      required: ["debt_id", "amount"],
    },
  },
  {
    name: "create_debt",
    description:
      "Record a NEW debt — money the user now owes, or money they have just lent out. Use for " +
      "'I borrowed 500 from Kwame', 'Ama owes me 200', 'lend 300 to Dad'. This also books the cash: " +
      "owing money means it came IN to an account, lending means it went OUT. To log a repayment on " +
      "an existing debt, use record_debt_payment instead. The user confirms before it is saved.",
    parameters: {
      type: "object",
      properties: {
        direction: {
          type: "string", enum: ["owe", "lent"],
          description: "'owe' = the user borrowed and now owes it. 'lent' = the user gave money to someone.",
        },
        counterparty: { type: "string", description: "The other person, e.g. 'Kwame', 'Dad'." },
        amount: { type: "number", description: "Amount in Ghana cedis. Must be greater than zero." },
        label: { type: "string", description: "Short name for the debt, e.g. 'Loan from Kwame'. Optional." },
        account: { ...accountParam, description: "Account the money landed in (owe) or left from (lent)." },
        due_date: dateParam("When it is due; optional"),
        note: { type: "string" },
      },
      required: ["direction", "counterparty", "amount"],
    },
  },
  {
    name: "top_up_debt",
    description:
      "Add to a debt that already exists — borrowing more from, or lending more to, the same " +
      "person. Use for 'I borrowed another 200 from MTN' or 'lent Kofi 50 more'. This raises the " +
      "existing debt rather than creating a second one, so what is owed to that person stays a " +
      "single figure, and it books the cash the same way the original did. Look the debt up with " +
      "list_debts first to get its id. For settling a debt use record_debt_payment; for a brand " +
      "new one use create_debt. The user confirms before it is saved.",
    parameters: {
      type: "object",
      properties: {
        debt_id: { type: "string", description: "id from list_debts." },
        amount: { type: "number", description: "How much to add, in Ghana cedis." },
        date: dateParam("Date of the extra amount; defaults to today"),
        account: { ...accountParam, description: "Account the money arrived in or left from." },
        note: { type: "string" },
      },
      required: ["debt_id", "amount"],
    },
  },
  {
    name: "log_trade",
    description:
      "Record buying or selling an investment. Use for 'I bought 100 MTN at 7 cedis', " +
      "'sold 50 KASA at 2.10'. Units held, average cost and profit are recomputed from the trade " +
      "log. For a GHS-priced holding it also books the cash movement (a buy is money out, a sell is " +
      "money in). Look the holding up with list_investments first if unsure of the ticker. The user " +
      "confirms before it is saved.",
    parameters: {
      type: "object",
      properties: {
        ticker: { type: "string", description: "The holding's ticker, e.g. MTNGH, CAL, KASA." },
        side: { type: "string", enum: ["buy", "sell"], description: "'buy' or 'sell'." },
        units: { type: "number", description: "Number of shares or units. Must be greater than zero." },
        price: { type: "number", description: "Price per unit, in the holding's own currency." },
        fee: { type: "number", description: "Commission or levy on the trade. Optional." },
        date: dateParam("Trade date; defaults to today"),
        account: { ...accountParam, description: "Account the cash moved through, for GHS holdings." },
      },
      required: ["ticker", "side", "units", "price"],
    },
  },
  {
    name: "move_savings",
    description:
      "Move money into or out of a savings pot, e.g. 'put 200 aside for emergencies', " +
      "'move 500 into my rent pot'. This is a transfer, not spending — the money stays yours. " +
      "If the named pot does not exist yet it is created. The user confirms before it is saved.",
    parameters: {
      type: "object",
      properties: {
        pot: { type: "string", description: "Name of the savings pot, e.g. 'Emergency fund', 'Rent'." },
        direction: {
          type: "string", enum: ["in", "out"],
          description: "'in' puts money into the pot from an account; 'out' takes it back.",
        },
        amount: { type: "number", description: "Amount in Ghana cedis. Must be greater than zero." },
        account: { ...accountParam, description: "The spending account the money comes from / goes to." },
        date: dateParam("Date of the move; defaults to today"),
      },
      required: ["pot", "direction", "amount", "account"],
    },
  },
  {
    name: "create_goal",
    description:
      "Add a new goal or OKR, e.g. 'set a goal to save 5000 by December'. The user confirms before " +
      "it is saved.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string", description: "What the goal is, e.g. 'Save ₵5,000 emergency fund'." },
        type: {
          type: "string", enum: ["weekly", "monthly", "quarterly", "yearly"],
          description: "How long the goal runs. Defaults to monthly.",
        },
        deadline: dateParam("Target date; optional"),
      },
      required: ["title"],
    },
  },
  {
    name: "add_subscription",
    description:
      "Record a recurring subscription, e.g. 'add my 50 cedi monthly Netflix'. The user confirms " +
      "before it is saved.",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "What it is, e.g. 'Netflix', 'MTN data bundle'." },
        amount: { type: "number", description: "Cost per billing period, in Ghana cedis." },
        frequency: { type: "string", enum: ["monthly", "yearly"], description: "Defaults to monthly." },
        next_billing_date: dateParam("When it next charges; optional"),
        category: {
          type: "string", enum: ["entertainment", "software", "utilities", "other"],
          description: "Defaults to other.",
        },
      },
      required: ["name", "amount"],
    },
  },
];

// ── Helpers ──────────────────────────────────────────────────────────────────

type Args = Record<string, unknown>;

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : undefined;
const num = (v: unknown): number | undefined => {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const round = (n: number) => Math.round(n * 100) / 100;
const today = () => new Date().toISOString().split("T")[0];

function asAccount(v: unknown): CoreAccount | undefined {
  const s = str(v)?.toLowerCase();
  return ACCOUNTS.includes(s as CoreAccount) ? (s as CoreAccount) : undefined;
}

interface LoadedTxn { id: string; date: string; plain: TransactionPlain }

async function loadTransactions(): Promise<LoadedTxn[]> {
  await ensurePulled("transactions");
  const rows = await localList<TransactionRow>("transactions");
  const out: LoadedTxn[] = [];
  for (const row of rows) {
    try {
      out.push({ id: row.id, date: row.date, plain: JSON.parse(row.encrypted_data) as TransactionPlain });
    } catch { /* skip unreadable row */ }
  }
  return out.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}

/** Shared filter for the two transaction tools. */
function filterTransactions(txns: LoadedTxn[], args: Args): LoadedTxn[] {
  const from = str(args.from);
  const to = str(args.to);
  const type = str(args.type);
  const kind = str(args.kind);
  const account = asAccount(args.account);
  const search = str(args.search)?.toLowerCase();
  const categories = Array.isArray(args.categories)
    ? args.categories.map((c) => String(c).toLowerCase())
    : str(args.category) ? [str(args.category)!.toLowerCase()] : null;

  return txns.filter(({ date, plain }) => {
    if (from && date < from) return false;
    if (to && date > to) return false;
    if (account && plain.account !== account) return false;

    if (type === "transfer") {
      if (!plain.transfer) return false;
    } else if (type === "in" || type === "out") {
      if (plain.transfer || plain.type !== type) return false;
    } else if (plain.transfer) {
      // No type given: leave internal moves out of general totals.
      return false;
    }

    if (kind && kindOf(plain) !== kind) return false;
    if (categories && !categories.includes(String(plain.category ?? "other").toLowerCase())) return false;

    if (search) {
      const hay = `${plain.source ?? ""} ${plain.note ?? ""}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

// ── Executors ────────────────────────────────────────────────────────────────

export interface ToolResult {
  ok: boolean;
  [key: string]: unknown;
}

async function sumTransactions(args: Args): Promise<ToolResult> {
  const matched = filterTransactions(await loadTransactions(), args);
  const groupBy = str(args.group_by) ?? "none";

  let total = 0;
  const groups: Record<string, { total: number; count: number }> = {};

  for (const { date, plain } of matched) {
    const amount = Number(plain.amount) || 0;
    total += amount;

    let key: string | null = null;
    if (groupBy === "source") key = plain.source || "Unlabelled";
    else if (groupBy === "account") key = plain.account;
    else if (groupBy === "category") key = categoryLabel(plain.category);
    else if (groupBy === "month") key = date?.slice(0, 7) ?? "unknown";
    else if (groupBy === "day") key = date ?? "unknown";

    if (key !== null) {
      const g = groups[key] ?? { total: 0, count: 0 };
      g.total += amount;
      g.count += 1;
      groups[key] = g;
    }
  }

  return {
    ok: true,
    currency: "GHS",
    total: round(total),
    count: matched.length,
    range: { from: str(args.from) ?? "all time", to: str(args.to) ?? today() },
    groups:
      groupBy === "none"
        ? undefined
        : Object.entries(groups)
            .sort((a, b) => b[1].total - a[1].total)
            .slice(0, 25)
            .map(([key, v]) => ({ key, total: round(v.total), count: v.count })),
  };
}

async function listTransactions(args: Args): Promise<ToolResult> {
  const matched = filterTransactions(await loadTransactions(), args);
  const limit = Math.min(Math.max(num(args.limit) ?? 25, 1), 100);

  return {
    ok: true,
    currency: "GHS",
    matched: matched.length,
    returned: Math.min(matched.length, limit),
    transactions: matched.slice(0, limit).map(({ id, date, plain }) => ({
      id,
      date,
      type: plain.transfer ? "transfer" : plain.type,
      source: plain.source,
      amount: round(Number(plain.amount) || 0),
      account: plain.account,
      note: plain.note || undefined,
    })),
  };
}

async function getAccountBalances(): Promise<ToolResult> {
  await ensurePulled("account_balances");
  const rows = await localList<{ account: string; amount: number }>("account_balances");
  const balances: Record<string, number> = { momo: 0, bank: 0, cash: 0 };
  for (const row of rows) balances[row.account] = round(Number(row.amount) || 0);

  return {
    ok: true,
    currency: "GHS",
    balances,
    total: round(Object.values(balances).reduce((s, v) => s + v, 0)),
  };
}

async function listDebts(args: Args): Promise<ToolResult> {
  await ensurePulled("debts");
  const rows = await localList<DebtRow>("debts");
  const direction = str(args.direction) ?? "all";
  const includeClosed = args.include_closed === true;

  const debts = [];
  for (const row of rows) {
    if (!includeClosed && row.is_closed) continue;
    try {
      const p = JSON.parse(row.encrypted_data) as DebtPlain;
      if (direction !== "all" && p.direction !== direction) continue;
      const total = Number(p.total_amount) || 0;
      const paid = Number(p.paid_amount) || 0;
      debts.push({
        id: row.id,
        label: p.label,
        direction: p.direction,
        counterparty: p.counterparty,
        total: round(total),
        paid: round(paid),
        remaining: round(total - paid),
        due_date: p.due_date ?? row.due_date ?? undefined,
        closed: !!row.is_closed,
      });
    } catch { /* skip */ }
  }

  return {
    ok: true,
    currency: "GHS",
    debts,
    total_owed: round(debts.filter((d) => d.direction === "owe").reduce((s, d) => s + d.remaining, 0)),
    total_lent: round(debts.filter((d) => d.direction === "lent").reduce((s, d) => s + d.remaining, 0)),
  };
}

async function listInvestments(args: Args): Promise<ToolResult> {
  await ensurePulled("investments");
  const rows = await localList<InvestmentRow>("investments");
  const assetClass = str(args.asset_class);
  const fx = await getFxRates();

  const holdings = [];
  let portfolioValue = 0;
  const unconverted: string[] = [];

  for (const row of rows) {
    if (assetClass && row.asset_class !== assetClass) continue;
    try {
      const p = JSON.parse(row.encrypted_data) as InvestmentPlain;
      const price = Number(p.current_price) || 0;
      const units = Number(p.shares_held) || 0;
      const nativeValue = price * units;
      // Holdings priced in USD/USDT must be converted; summing at face value
      // undervalues them by roughly the exchange rate.
      const ghsValue = toGhs(nativeValue, p.currency, fx);
      if (isUnconverted(p.currency, fx)) unconverted.push(row.ticker ?? p.name ?? "?");
      portfolioValue += ghsValue;

      holdings.push({
        ticker: row.ticker,
        name: p.name,
        asset_class: row.asset_class,
        price: round(price),
        units,
        target_units: Number(p.target_shares) || 0,
        currency: p.currency,
        value_native: round(nativeValue),
        value_ghs: round(ghsValue),
        ...(Number(p.avg_cost) > 0
          ? {
              avg_cost: Number(p.avg_cost),
              cost_basis: round(Number(p.avg_cost) * units),
              gain_loss: round(nativeValue - Number(p.avg_cost) * units),
              gain_loss_pct: Math.round(((price / Number(p.avg_cost)) - 1) * 100),
            }
          : {}),
      });
    } catch { /* skip */ }
  }

  return {
    ok: true,
    currency: "GHS",
    holdings,
    portfolio_value: round(portfolioValue),
    fx: {
      ghs_per_usd: fx.rates.USD ?? null,
      stale: fx.stale,
      ...(unconverted.length
        ? { warning: `No rate for ${unconverted.join(", ")} — counted at face value, so the total is understated.` }
        : {}),
    },
  };
}

async function getFinancialPosition(args: Args): Promise<ToolResult> {
  const months = Math.min(Math.max(num(args.months) ?? 3, 1), 12);
  const txns = await loadTransactions();

  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - months);
  const cutoffIso = cutoff.toISOString().split("T")[0];

  const seenMonths = new Set<string>();
  const recent = [];
  for (const t of txns) {
    if (!t.date || t.date < cutoffIso) continue;
    seenMonths.add(t.date.slice(0, 7));
    recent.push(t);
  }

  const flow = cashFlow(recent);
  const allTime = cashFlow(txns);
  const span = Math.max(seenMonths.size, 1);
  const balancesResult = await getAccountBalances();
  const balances = balancesResult.balances as Record<string, number>;
  const liquid = Number(balancesResult.total) || 0;

  const investments = await listInvestments({});
  const portfolioValue = Number(investments.portfolio_value) || 0;

  const debtsResult = await listDebts({});
  const owed = Number(debtsResult.total_owed) || 0;
  const lent = Number(debtsResult.total_lent) || 0;
  const debtList = (debtsResult.debts ?? []) as { label: string; remaining: number; due_date?: string; direction: string }[];

  const soon = debtList.filter((d) => {
    if (!d.due_date || d.direction !== "owe") return false;
    const days = (new Date(d.due_date).getTime() - Date.now()) / 86400000;
    return days >= -30 && days <= 30;
  });
  const dueSoonTotal = soon.reduce((sum, d) => sum + d.remaining, 0);

  const impliedLiquid = allTime.netLiquidChange;

  return {
    ok: true,
    currency: "GHS",

    available_now: {
      balances,
      liquid_total: round(liquid),
      committed_to_debts_due_within_30_days: round(dueSoonTotal),
      free_after_those_debts: round(liquid - dueSoonTotal),
    },

    portfolio: { value: round(portfolioValue) },
    debts: { owed: round(owed), lent: round(lent), due_within_30_days: soon },
    net_worth: round(liquid + portfolioValue + lent - owed),

    cash_flow: {
      months_covered: span,
      income: flow.income,
      spending: flow.spending,
      saved: flow.saved,
      invested: flow.invested,
      debt_repaid: flow.debtRepaid,
      /** income − spending: what was left over before it was allocated. */
      surplus: flow.surplus,
      /** What actually left the accounts; tracks the change in liquid balance. */
      net_liquid_change: flow.netLiquidChange,
      savings_rate_pct: flow.savingsRatePct,
      avg_monthly_surplus: round(flow.surplus / span),
    },

    reconciliation: {
      transactions_imply_liquid: round(impliedLiquid),
      stored_liquid_total: round(liquid),
      drift: round(impliedLiquid - liquid),
      note:
        "transactions_imply_liquid assumes a zero starting balance and that every movement was " +
        "logged. A large drift means one of those is untrue — flag it rather than trusting either " +
        "figure blindly.",
    },

    guidance:
      "available_now.liquid_total is the ONLY money that can be allocated today. cash_flow figures " +
      "are historical rates over a past period, not a pot of cash sitting somewhere — never tell the " +
      "user to allocate their 'surplus' as if it were available, and never add a flow to a balance. " +
      "cash_flow.saved and .invested already left the accounts, so telling them to save that money " +
      "again double-counts it — surplus is what remained AFTER spending but BEFORE saving. If " +
      "surplus is large but liquid_total is small, the difference has already been allocated: say " +
      "where it went instead of planning with it.",
  };
}

async function getPortfolioPerformance(args: Args): Promise<ToolResult> {
  await ensurePulled("investments");
  const rows = await localList<InvestmentRow>("investments");
  const fx = await getFxRates();
  const from = str(args.from);
  const to = str(args.to);
  const only = str(args.ticker)?.toUpperCase();

  const holdings = [];
  let basis = 0, value = 0, realised = 0;

  for (const row of rows) {
    if (only && (row.ticker ?? "").toUpperCase() !== only) continue;
    try {
      const plain = JSON.parse(row.encrypted_data) as InvestmentPlain;
      const perf = performanceOf(plain);
      const window = realisedBetween(plain, from, to);
      // Everything is reported in cedis, like every other total in the app.
      const toCedis = (n: number) => toGhs(n, plain.currency, fx);

      if (perf.units === 0 && window.sales === 0 && perf.realised === 0) continue;

      basis += toCedis(perf.costBasis);
      value += toCedis(perf.marketValue);
      realised += toCedis(window.realised);

      holdings.push({
        ticker: row.ticker,
        name: plain.name,
        units: perf.units,
        avg_cost: perf.avgCost,
        price: Number(plain.current_price) || 0,
        currency: plain.currency ?? "GHS",
        cost_basis: round(toCedis(perf.costBasis)),
        market_value: round(toCedis(perf.marketValue)),
        unrealised: round(toCedis(perf.unrealised)),
        realised_in_range: round(toCedis(window.realised)),
        sales_in_range: window.sales,
        return_pct: perf.returnPct,
        trades_logged: perf.tradeCount,
      });
    } catch { /* skip */ }
  }

  holdings.sort((a, b) => b.market_value - a.market_value);
  const unrealised = value - basis;

  return {
    ok: true,
    currency: "GHS",
    range: from || to ? { from: from ?? "the beginning", to: to ?? today() } : "all time",
    holdings,
    totals: {
      cost_basis: round(basis),
      market_value: round(value),
      unrealised: round(unrealised),
      realised_in_range: round(realised),
      total_return: round(unrealised + realised),
      return_pct: basis > 0 ? Math.round(((unrealised + realised) / basis) * 1000) / 10 : null,
    },
    note:
      "realised_in_range is profit already banked by selling within the range; unrealised is paper " +
      "gain on what is still held, which is measured today regardless of the range.",
  };
}

async function listGoals(): Promise<ToolResult> {
  await ensurePulled("goals");
  const rows = await localList<{ encrypted_data: string }>("goals");
  const current = weekKey();
  const goals = [];
  for (const row of rows) {
    try {
      const g = JSON.parse(row.encrypted_data);
      if (!g?.title) continue;
      // Weekly moves are evidence — they were ticked off, not typed into a slider.
      const history: { week: string; done: boolean }[] = [
        ...(g.weeklyHistory ?? []),
        ...(g.weekly ? [g.weekly] : []),
      ];
      goals.push({
        title: g.title,
        type: g.type ?? "monthly",
        deadline: g.deadline ?? undefined,
        self_reported_progress_pct: Number(g.progress) || 0,
        self_reported_status: g.status ?? "on_track",
        weeks_moved: history.filter((h) => h?.done).length,
        has_move_this_week: g.weekly?.week === current && !!String(g.weekly?.text ?? "").trim(),
        move_this_week: g.weekly?.week === current ? g.weekly?.text : undefined,
        achieved_on: g.achievedAt ?? undefined,
      });
    } catch { /* skip */ }
  }
  return {
    ok: true,
    goals,
    caveat:
      "self_reported_* are the user's own unverified entries. Do not derive amounts or state " +
      "progress from them. weeks_moved counts weekly commitments actually ticked off. A goal with " +
      "achieved_on set is finished — do not chase it or count it as stalled.",
  };
}

async function listSubscriptions(): Promise<ToolResult> {
  await ensurePulled("subscriptions");
  const rows = await localList<{ encrypted_data: string }>("subscriptions");
  const subscriptions = [];
  let monthlyEquivalent = 0;
  for (const row of rows) {
    try {
      const s = JSON.parse(row.encrypted_data);
      const amount = Number(s.amount) || 0;
      monthlyEquivalent += s.frequency === "yearly" ? amount / 12 : amount;
      subscriptions.push({
        name: s.name,
        amount: round(amount),
        frequency: s.frequency,
        next_billing_date: s.nextBillingDate,
        category: s.category,
      });
    } catch { /* skip */ }
  }
  return {
    ok: true,
    currency: "GHS",
    subscriptions,
    monthly_equivalent: round(monthlyEquivalent),
  };
}

async function addTransaction(args: Args): Promise<ToolResult> {
  const type = str(args.type);
  const amount = num(args.amount);
  const source = str(args.source);
  const account = asAccount(args.account);
  const date = str(args.date) ?? today();

  if (type !== "in" && type !== "out") return { ok: false, error: "type must be 'in' or 'out'." };
  if (!amount || amount <= 0) return { ok: false, error: "amount must be greater than zero." };
  if (!source) return { ok: false, error: "source is required." };
  if (!account) return { ok: false, error: "account must be momo, bank, or cash." };

  // Categorise even when the model omits it: an uncategorised expense is
  // invisible to budgets and to every spending breakdown.
  const category = type === "out"
    ? (str(args.category) ?? guessCategory(source, str(args.note)) ?? undefined)
    : undefined;
  const kind = type === "out" ? (str(args.kind) as TransactionPlain["kind"]) ?? "expense" : undefined;

  const plain: TransactionPlain = {
    type, source, amount, account,
    ...(category ? { category } : {}),
    ...(kind ? { kind } : {}),
    note: str(args.note) ?? "",
  };
  await dbCreate("transactions", { date, encrypted_data: JSON.stringify(plain) });
  const balance = await adjustAccountBalance(account, type === "in" ? amount : -amount);

  return {
    ok: true,
    saved: { date, type, source, amount: round(amount), account },
    new_balance: round(balance),
  };
}

async function addTransfer(args: Args): Promise<ToolResult> {
  const from = asAccount(args.from_account);
  const to = asAccount(args.to_account);
  const amount = num(args.amount);
  const date = str(args.date) ?? today();
  const note = str(args.note) ?? "";

  if (!from || !to) return { ok: false, error: "from_account and to_account must be momo, bank, or cash." };
  if (from === to) return { ok: false, error: "from_account and to_account must differ." };
  if (!amount || amount <= 0) return { ok: false, error: "amount must be greater than zero." };

  const id = globalThis.crypto?.randomUUID?.() ?? `tr-${Date.now().toString(36)}`;
  const labels: Record<AccountKey, string> = { momo: "MoMo", bank: "Bank", cash: "Cash" };
  const source = `${labels[from]} → ${labels[to]}`;

  await dbCreate("transactions", {
    date,
    encrypted_data: JSON.stringify({
      type: "out", source, amount, account: from, note,
      transfer: { id, role: "from", counter: to },
    } satisfies TransactionPlain),
  });
  await dbCreate("transactions", {
    date,
    encrypted_data: JSON.stringify({
      type: "in", source, amount, account: to, note,
      transfer: { id, role: "to", counter: from },
    } satisfies TransactionPlain),
  });

  const fromBalance = await adjustAccountBalance(from, -amount);
  const toBalance = await adjustAccountBalance(to, amount);

  return {
    ok: true,
    saved: { date, from, to, amount: round(amount) },
    new_balances: { [from]: round(fromBalance), [to]: round(toBalance) },
  };
}

async function setAccountBalance(args: Args): Promise<ToolResult> {
  const account = asAccount(args.account);
  const amount = num(args.amount);
  if (!account) return { ok: false, error: "account must be momo, bank, or cash." };
  if (amount === undefined) return { ok: false, error: "amount is required." };

  await ensurePulled("account_balances");
  const rows = await localList<{ id: string; account: string }>("account_balances");
  const existing = rows.find((r) => r.account === account);
  if (existing) await dbUpdate("account_balances", existing.id, { amount });
  else await dbCreate("account_balances", { account, amount });

  return { ok: true, account, balance: round(amount) };
}

async function topUpDebt(args: Args): Promise<ToolResult> {
  const debtId = str(args.debt_id);
  const amount = num(args.amount);
  const date = str(args.date) ?? today();
  const account = asAccount(args.account);

  if (!debtId) return { ok: false, error: "debt_id is required — look it up with list_debts." };
  if (!amount || amount <= 0) return { ok: false, error: "amount must be greater than zero." };

  await ensurePulled("debts");
  const rows = await localList<DebtRow>("debts");
  const row = rows.find((r) => r.id === debtId);
  if (!row) return { ok: false, error: `No debt found with id ${debtId}.` };

  let plain: DebtPlain;
  try {
    plain = JSON.parse(row.encrypted_data) as DebtPlain;
  } catch {
    return { ok: false, error: "That debt record could not be read." };
  }

  const total = round((Number(plain.total_amount) || 0) + amount);
  const paid = Number(plain.paid_amount) || 0;
  const next: DebtPlain = {
    ...plain,
    total_amount: total,
    advances: [...(plain.advances ?? []), { date, amount, note: str(args.note), account }],
  };

  await dbUpdate("debts", debtId, {
    encrypted_data: JSON.stringify(next),
    // Adding to a settled debt reopens it — something is owed again.
    is_closed: paid >= total,
  });

  // The cash moves the same direction the original debt did.
  let newBalance: number | undefined;
  if (account) {
    const inbound = plain.direction === "owe";
    await dbCreate("transactions", {
      date,
      encrypted_data: JSON.stringify({
        type: inbound ? "in" : "out",
        source: inbound
          ? `Extra loan from ${plain.counterparty}`
          : `Lent more to ${plain.counterparty}`,
        amount, account,
        ...(inbound ? {} : { kind: "lending" as const }),
        note: `Added to debt: ${plain.label}`,
      } satisfies TransactionPlain),
    });
    newBalance = await adjustAccountBalance(account, inbound ? amount : -amount);
  }

  return {
    ok: true,
    saved: { label: plain.label, counterparty: plain.counterparty, added: round(amount), date },
    new_total: total,
    remaining: round(total - paid),
    ...(newBalance !== undefined ? { new_balance: round(newBalance) } : {}),
  };
}

async function recordDebtPayment(args: Args): Promise<ToolResult> {
  const debtId = str(args.debt_id);
  const amount = num(args.amount);
  const date = str(args.date) ?? today();
  const account = asAccount(args.account);

  if (!debtId) return { ok: false, error: "debt_id is required — look it up with list_debts." };
  if (!amount || amount <= 0) return { ok: false, error: "amount must be greater than zero." };

  await ensurePulled("debts");
  const rows = await localList<DebtRow>("debts");
  const row = rows.find((r) => r.id === debtId);
  if (!row) return { ok: false, error: `No debt found with id ${debtId}.` };

  let plain: DebtPlain;
  try {
    plain = JSON.parse(row.encrypted_data) as DebtPlain;
  } catch {
    return { ok: false, error: "That debt record could not be read." };
  }

  const payments = [...(plain.payments ?? []), { date, amount, note: str(args.note), account }];
  const paid = round((Number(plain.paid_amount) || 0) + amount);
  const total = Number(plain.total_amount) || 0;
  const next: DebtPlain = { ...plain, paid_amount: paid, payments };

  await dbUpdate("debts", debtId, {
    encrypted_data: JSON.stringify(next),
    is_closed: paid >= total,
  });

  return {
    ok: true,
    saved: { label: plain.label, amount: round(amount), date },
    paid_total: paid,
    remaining: round(total - paid),
    settled: paid >= total,
  };
}

async function createDebt(args: Args): Promise<ToolResult> {
  const direction = str(args.direction);
  const counterparty = str(args.counterparty);
  const amount = num(args.amount);
  const account = asAccount(args.account);
  const date = str(args.date) ?? today();

  if (direction !== "owe" && direction !== "lent") return { ok: false, error: "direction must be 'owe' or 'lent'." };
  if (!counterparty) return { ok: false, error: "counterparty is required." };
  if (!amount || amount <= 0) return { ok: false, error: "amount must be greater than zero." };

  const label = str(args.label) ?? (direction === "owe" ? `Loan from ${counterparty}` : `Lent to ${counterparty}`);
  const plain: DebtPlain = {
    label, counterparty, direction,
    total_amount: amount, paid_amount: 0,
    account, due_date: str(args.due_date), notes: str(args.note) ?? "",
    payments: [],
  };

  await dbCreate("debts", {
    encrypted_data: JSON.stringify(plain),
    due_date: str(args.due_date) ?? null,
    is_closed: false,
  });

  // Booking the cash: owing money arrived in an account, lending left one.
  let newBalance: number | undefined;
  if (account) {
    await dbCreate("transactions", {
      date,
      encrypted_data: JSON.stringify({
        type: direction === "owe" ? "in" : "out",
        source: label, amount, account,
        ...(direction === "lent" ? { kind: "lending" as const } : {}),
        note: `Debt: ${label}`,
      } satisfies TransactionPlain),
    });
    newBalance = await adjustAccountBalance(account, direction === "owe" ? amount : -amount);
  }

  return {
    ok: true,
    saved: { direction, counterparty, amount: round(amount), label, date },
    ...(newBalance !== undefined ? { new_balance: round(newBalance) } : {}),
  };
}

async function logTrade(args: Args): Promise<ToolResult> {
  const ticker = str(args.ticker)?.toUpperCase();
  const side = str(args.side);
  const units = num(args.units);
  const price = num(args.price);
  const fee = num(args.fee) ?? 0;
  const date = str(args.date) ?? today();
  const account = asAccount(args.account);

  if (!ticker) return { ok: false, error: "ticker is required." };
  if (side !== "buy" && side !== "sell") return { ok: false, error: "side must be 'buy' or 'sell'." };
  if (!units || units <= 0) return { ok: false, error: "units must be greater than zero." };
  if (price === undefined || price < 0) return { ok: false, error: "price is required." };

  await ensurePulled("investments");
  const rows = await localList<InvestmentRow>("investments");
  const row = rows.find((r) => (r.ticker ?? "").toUpperCase() === ticker);
  if (!row) return { ok: false, error: `No holding found for ${ticker}. Add it on the Investments page first.` };

  let plain: InvestmentPlain;
  try { plain = JSON.parse(row.encrypted_data) as InvestmentPlain; }
  catch { return { ok: false, error: "That holding could not be read." }; }

  const before = positionOf(plain);
  if (side === "sell" && units > before.units + 1e-9) {
    return { ok: false, error: `You only hold ${before.units} units of ${ticker}.` };
  }

  const trade: Trade = {
    id: globalThis.crypto?.randomUUID?.() ?? `tr-${Date.now().toString(36)}`,
    date, side, units, price, ...(fee > 0 ? { fee } : {}),
  };

  // A trade is also a cash movement, for cedi-priced holdings.
  let newBalance: number | undefined;
  const cur = plain.currency ?? "GHS";
  if (account && cur === "GHS") {
    const cash = round(units * price + (side === "buy" ? fee : -fee));
    await dbCreate("transactions", {
      date,
      encrypted_data: JSON.stringify({
        type: side === "buy" ? "out" : "in",
        source: `${side === "buy" ? "Bought" : "Sold"} ${units} ${ticker}`,
        amount: cash, account,
        ...(side === "buy" ? { kind: "investment" as const } : {}),
        note: "",
      } satisfies TransactionPlain),
    });
    newBalance = await adjustAccountBalance(account, side === "buy" ? -cash : cash);
  }

  const next: InvestmentPlain = { ...plain, trades: [...(plain.trades ?? []), trade] };
  const after = positionOf(next);
  next.shares_held = after.units;
  next.avg_cost = after.avgCost;
  await dbUpdate("investments", row.id, { encrypted_data: JSON.stringify(next) });

  return {
    ok: true,
    saved: { ticker, side, units, price: round(price), date },
    units_held: after.units,
    avg_cost: round(after.avgCost),
    ...(newBalance !== undefined ? { new_balance: round(newBalance) } : {}),
  };
}

async function moveSavings(args: Args): Promise<ToolResult> {
  const potName = str(args.pot);
  const direction = str(args.direction);
  const amount = num(args.amount);
  const account = asAccount(args.account);
  const date = str(args.date) ?? today();

  if (!potName) return { ok: false, error: "pot name is required." };
  if (direction !== "in" && direction !== "out") return { ok: false, error: "direction must be 'in' or 'out'." };
  if (!amount || amount <= 0) return { ok: false, error: "amount must be greater than zero." };
  if (!account) return { ok: false, error: "account must be momo, bank, or cash." };

  const pots = await loadPots();
  let pot = pots.find((p) => p.label.toLowerCase() === potName.toLowerCase());
  let created = false;
  if (!pot) {
    const id = await createPot({ label: potName });
    pot = { id, label: potName, balance: 0 };
    created = true;
  }
  if (direction === "out" && amount > pot.balance + 1e-9) {
    return { ok: false, error: `Only ${round(pot.balance)} is in the ${pot.label} pot.` };
  }

  const potBalance = await moveSavingsTransfer({
    pot, direction, account, amount, date,
  });

  return {
    ok: true,
    saved: { pot: pot.label, direction, amount: round(amount), date, created_pot: created },
    pot_balance: round(potBalance),
  };
}

async function createGoal(args: Args): Promise<ToolResult> {
  const title = str(args.title);
  if (!title) return { ok: false, error: "title is required." };
  const requested = str(args.type);
  const type = (GOAL_TYPES as string[]).includes(requested ?? "")
    ? (requested as GoalPlain["type"])
    : "monthly";

  const plain: GoalPlain = {
    title, type, progress: 0, status: "on_track", deadline: str(args.deadline),
  };
  await dbCreate("goals", { encrypted_data: JSON.stringify(plain) });

  return { ok: true, saved: { title, type, deadline: str(args.deadline) } };
}

async function addSubscription(args: Args): Promise<ToolResult> {
  const name = str(args.name);
  const amount = num(args.amount);
  if (!name) return { ok: false, error: "name is required." };
  if (!amount || amount <= 0) return { ok: false, error: "amount must be greater than zero." };

  const frequency = str(args.frequency) === "yearly" ? "yearly" : "monthly";
  const category = str(args.category) ?? "other";
  const nextBillingDate = str(args.next_billing_date) ?? today();

  await dbCreate("subscriptions", {
    encrypted_data: JSON.stringify({ name, amount, frequency, category, nextBillingDate }),
  });

  return { ok: true, saved: { name, amount: round(amount), frequency, next_billing_date: nextBillingDate } };
}

const EXECUTORS: Record<string, (args: Args) => Promise<ToolResult>> = {
  sum_transactions: sumTransactions,
  list_transactions: listTransactions,
  get_account_balances: getAccountBalances,
  list_debts: listDebts,
  list_investments: listInvestments,
  get_financial_position: getFinancialPosition,
  get_portfolio_performance: getPortfolioPerformance,
  list_goals: listGoals,
  list_subscriptions: listSubscriptions,
  add_transaction: addTransaction,
  add_transfer: addTransfer,
  set_account_balance: setAccountBalance,
  record_debt_payment: recordDebtPayment,
  top_up_debt: topUpDebt,
  create_debt: createDebt,
  log_trade: logTrade,
  move_savings: moveSavings,
  create_goal: createGoal,
  add_subscription: addSubscription,
};

/** Run a tool the model asked for. Never throws — failures come back as data
 *  so the model can explain them rather than the chat dying. */
export async function executeTool(name: string, args: Args): Promise<ToolResult> {
  const fn = EXECUTORS[name];
  if (!fn) return { ok: false, error: `Unknown tool "${name}".` };
  try {
    return await fn(args ?? {});
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

const ACCOUNT_LABEL: Record<string, string> = { momo: "MoMo", bank: "Bank", cash: "Cash" };
const ghs = (v: unknown) => `₵${(Number(v) || 0).toLocaleString()}`;

/** Plain-English description of a pending write, shown on the confirm card. */
export function describeMutation(name: string, args: Args): string {
  const date = str(args.date) ?? today();
  switch (name) {
    case "add_transaction": {
      const verb = args.type === "in" ? "Income" : "Expense";
      const prep = args.type === "in" ? "from" : "for";
      return `${verb} of ${ghs(args.amount)} ${prep} "${str(args.source) ?? "—"}" ` +
        `${args.type === "in" ? "into" : "from"} ${ACCOUNT_LABEL[String(args.account)] ?? args.account} on ${date}`;
    }
    case "add_transfer":
      return `Move ${ghs(args.amount)} from ${ACCOUNT_LABEL[String(args.from_account)] ?? args.from_account} ` +
        `to ${ACCOUNT_LABEL[String(args.to_account)] ?? args.to_account} on ${date}`;
    case "set_account_balance":
      return `Set the ${ACCOUNT_LABEL[String(args.account)] ?? args.account} balance to ${ghs(args.amount)}`;
    case "record_debt_payment":
      return `Record a debt payment of ${ghs(args.amount)} on ${date}`;
    case "top_up_debt":
      return `Add ${ghs(args.amount)} to an existing debt on ${date}` +
        `${args.account ? `, via ${ACCOUNT_LABEL[String(args.account)] ?? args.account}` : ""}`;
    case "create_debt": {
      const dir = args.direction === "owe" ? "You borrow" : "You lend";
      const who = args.direction === "owe" ? "from" : "to";
      return `${dir} ${ghs(args.amount)} ${who} "${str(args.counterparty) ?? "—"}"` +
        `${args.account ? `, via ${ACCOUNT_LABEL[String(args.account)] ?? args.account}` : ""}`;
    }
    case "log_trade":
      return `${args.side === "sell" ? "Sell" : "Buy"} ${args.units} ${str(args.ticker) ?? ""} ` +
        `at ${ghs(args.price)} each${args.account ? `, cash via ${ACCOUNT_LABEL[String(args.account)] ?? args.account}` : ""}`;
    case "move_savings":
      return `${args.direction === "out" ? "Take" : "Put"} ${ghs(args.amount)} ` +
        `${args.direction === "out" ? "out of" : "into"} the "${str(args.pot) ?? "—"}" pot ` +
        `${args.direction === "out" ? "to" : "from"} ${ACCOUNT_LABEL[String(args.account)] ?? args.account}`;
    case "create_goal":
      return `Add a goal: "${str(args.title) ?? "—"}"${args.deadline ? ` by ${str(args.deadline)}` : ""}`;
    case "add_subscription":
      return `Add a ${str(args.frequency) ?? "monthly"} subscription: "${str(args.name) ?? "—"}" at ${ghs(args.amount)}`;
    default:
      return `${name}(${JSON.stringify(args)})`;
  }
}
