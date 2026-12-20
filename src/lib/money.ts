import type { TransactionPlain, TransactionKind } from "@/lib/types/finance";

/**
 * The classification rules every total in the app must agree on.
 *
 * The identity that has to hold:
 *   change in total liquid cash (spendable + pots)
 *     = income + investmentReturns + loansReceived + debtPaybacks + adjustmentsIn
 *       − spending − saved − invested − debtRepaid − lentOut − adjustmentsOut
 *
 *   change in spendable cash (MoMo + Bank + Cash)
 *     = netLiquidChange − (potDeposits − potWithdrawals)
 *
 * Spending is consumption. Saving, investing, debt repayments, lending, loans
 * received, debt paybacks, investment returns, and balance adjustments are
 * never conflated with earned income or living expenses.
 */

export const KIND_LABELS: Record<TransactionKind, string> = {
  expense: "Expense",
  saving: "Saving",
  investment: "Investment",
  debt_payment: "Debt payment",
  lending: "Lent out",
  adjustment: "Adjustment",
  investment_return: "Investment return",
  loan_received: "Loan received",
  debt_payback: "Debt payback",
};

export const KIND_COLORS: Record<TransactionKind, string> = {
  expense: "#ef4444",
  saving: "#10b981",
  investment: "#8b5cf6",
  debt_payment: "#f59e0b",
  lending: "#06b6d4",
  adjustment: "#64748b",
  investment_return: "#14b8a6",
  loan_received: "#f97316",
  debt_payback: "#0ea5e9",
};

/** Every outflow kind, for filters and editing. */
export const ALL_KINDS: TransactionKind[] = [
  "expense", "saving", "investment", "debt_payment", "lending", "adjustment",
];

/** The everyday outflow kinds offered when logging. */
export const KINDS: TransactionKind[] = ["expense", "saving", "investment", "debt_payment", "adjustment"];

/** Inflow kinds that represent non-earned cash inflows. */
export const INFLOW_KINDS: TransactionKind[] = ["adjustment", "investment_return", "loan_received", "debt_payback"];

type KindInput = Pick<TransactionPlain, "type" | "kind"> & { source?: string };

/**
 * Infer kind for historical debt rows that were logged before `DebtsClient`
 * attached `kind`. Keeps existing Supabase history accurate without requiring
 * a manual data backfill.
 */
function inferLegacyDebtKind(type: "in" | "out", source?: string): TransactionKind | null {
  const s = (source ?? "").trim().toLowerCase();
  if (!s) return null;
  if (type === "in") {
    if (s.startsWith("loan from ") || s.startsWith("extra loan from ")) return "loan_received";
    if (s.startsWith("payback from ")) return "debt_payback";
    return null;
  }
  if (s.startsWith("repayment to ")) return "debt_payment";
  if (s.startsWith("lent to ") || s.startsWith("lent more to ")) return "lending";
  return null;
}

/** Semantic kind of a non-earned inflow, or null when it is true earned income. */
export function inflowKindOf(plain: KindInput): TransactionKind | null {
  if (plain.type !== "in") return null;
  if (
    plain.kind === "investment_return" ||
    plain.kind === "adjustment" ||
    plain.kind === "loan_received" ||
    plain.kind === "debt_payback"
  ) {
    return plain.kind;
  }
  return inferLegacyDebtKind("in", plain.source);
}

/** True when an inflow is earned income (not a transfer, loan, payback, return, or adjustment). */
export function isEarnedIncome(
  plain: Pick<TransactionPlain, "type" | "kind" | "transfer"> & { source?: string }
): boolean {
  if (plain.transfer || plain.type !== "in") return false;
  return inflowKindOf(plain) === null;
}

/** Outflow kind. Rows written before `kind` existed default to "expense" unless legacy debt text matches. */
export function kindOf(plain: KindInput): TransactionKind | null {
  if (plain.type !== "out") return null;
  if (plain.kind) return plain.kind;
  return inferLegacyDebtKind("out", plain.source) ?? "expense";
}

/** True when this outflow is consumption — the only thing that counts as spending. */
export function isSpending(
  plain: Pick<TransactionPlain, "type" | "kind" | "transfer"> & { source?: string }
): boolean {
  if (plain.transfer) return false;
  return kindOf(plain) === "expense";
}

/** Money set aside via direct saving/investment outflow: still yours, just no longer liquid. */
export function isSetAside(
  plain: Pick<TransactionPlain, "type" | "kind" | "transfer"> & { source?: string }
): boolean {
  if (plain.transfer) return false;
  const kind = kindOf(plain);
  return kind === "saving" || kind === "investment";
}

/** Human-readable badge label for any transaction row. */
export function transactionKindLabel(plain: TransactionPlain): string {
  if (plain.transfer) return "Transfer";
  if (plain.type === "in") {
    const k = inflowKindOf(plain);
    return k ? KIND_LABELS[k] : "Income";
  }
  return KIND_LABELS[kindOf(plain) ?? "expense"];
}

export interface CashFlow {
  /** Earned inflows only (excludes transfers, loans, debt paybacks, investment returns, adjustments). */
  income: number;
  /** Consumption outflows only. */
  spending: number;
  /** Direct non-transfer saving outflows. */
  saved: number;
  /** Direct investment outflows. */
  invested: number;
  /** Net deposits moved into savings pots via transfers (potDeposits − potWithdrawals). */
  potSaved: number;
  /** Gross transfers deposited into savings pots. */
  potDeposits: number;
  /** Gross transfers withdrawn from savings pots. */
  potWithdrawals: number;
  /** Total wealth set aside: direct saved + invested + net positive pot deposits. */
  totalSetAside: number;
  /** Principal/payments toward debts you owe. */
  debtRepaid: number;
  /** Money lent out to others. */
  lentOut: number;
  /** Borrowed cash received into an account (not income). */
  loansReceived: number;
  /** Repayments received from people who owed you (not income). */
  debtPaybacks: number;
  /** Reconciliation inflows (balance corrected up). */
  adjustmentsIn: number;
  /** Reconciliation outflows (balance corrected down). */
  adjustmentsOut: number;
  /** Signed net reconciliation: adjustmentsIn − adjustmentsOut. Reported transparently, never analysed. */
  adjustments: number;
  /** Cash returned from investments — real inflow, but not earnings. */
  investmentReturns: number;
  /** income − spending: operating surplus before savings, investing, or debt allocation. */
  surplus: number;
  /** Exact net change across total liquid cash (spendable accounts + savings pots). */
  netLiquidChange: number;
  /** Exact net change across spendable cash (MoMo + Bank + Cash) after pot transfers. */
  netSpendableChange: number;
  /** Percentage of earned income set aside (direct saving + investing + net pot deposits). */
  savingsRatePct: number | null;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** One place that turns transactions into the figures everything else quotes. */
export function cashFlow(
  txns: { plain: TransactionPlain }[]
): CashFlow {
  let income = 0, spending = 0, saved = 0, invested = 0, debtRepaid = 0;
  let lentOut = 0, loansReceived = 0, debtPaybacks = 0;
  let adjustmentsIn = 0, adjustmentsOut = 0, investmentReturns = 0;
  let potDeposits = 0, potWithdrawals = 0;

  for (const { plain } of txns) {
    const amount = Number(plain.amount) || 0;
    if (amount <= 0) continue;

    if (plain.transfer) {
      // Count pot-side leg once so saving into a pot shows up in savings rate
      // without double counting or altering total liquid cash.
      const account = String(plain.account ?? "");
      if (account.startsWith("pot:")) {
        if (plain.type === "in") potDeposits += amount;
        else potWithdrawals += amount;
      }
      continue;
    }

    if (plain.type === "in") {
      switch (inflowKindOf(plain)) {
        case "investment_return": investmentReturns += amount; break;
        case "loan_received":     loansReceived += amount; break;
        case "debt_payback":      debtPaybacks += amount; break;
        case "adjustment":        adjustmentsIn += amount; break;
        default:                  income += amount;
      }
      continue;
    }

    switch (kindOf(plain)) {
      case "saving":       saved += amount; break;
      case "investment":   invested += amount; break;
      case "debt_payment": debtRepaid += amount; break;
      case "lending":      lentOut += amount; break;
      case "adjustment":   adjustmentsOut += amount; break;
      default:             spending += amount;
    }
  }

  const potSaved = potDeposits - potWithdrawals;
  const totalSetAside = saved + invested + Math.max(0, potSaved);
  const netLiquidChange =
    income + investmentReturns + loansReceived + debtPaybacks + adjustmentsIn
    - spending - saved - invested - debtRepaid - lentOut - adjustmentsOut;

  return {
    income: round(income),
    spending: round(spending),
    saved: round(saved),
    invested: round(invested),
    potSaved: round(potSaved),
    potDeposits: round(potDeposits),
    potWithdrawals: round(potWithdrawals),
    totalSetAside: round(totalSetAside),
    debtRepaid: round(debtRepaid),
    lentOut: round(lentOut),
    loansReceived: round(loansReceived),
    debtPaybacks: round(debtPaybacks),
    adjustmentsIn: round(adjustmentsIn),
    adjustmentsOut: round(adjustmentsOut),
    adjustments: round(adjustmentsIn - adjustmentsOut),
    investmentReturns: round(investmentReturns),
    surplus: round(income - spending),
    netLiquidChange: round(netLiquidChange),
    netSpendableChange: round(netLiquidChange - potSaved),
    savingsRatePct: income > 0 ? Math.round((totalSetAside / income) * 100) : null,
  };
}

