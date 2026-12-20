import type { TransactionPlain } from "@/lib/types/finance";
import { isEarnedIncome, kindOf } from "@/lib/money";

export interface SpendingSummary {
  currency: string;
  windowMonths: number;
  totals: { income: number; expenses: number; setAside: number; net: number; transactionCount: number };
  monthly: { month: string; income: number; expenses: number }[];
  topExpenses: { label: string; total: number; count: number; sharePct: number }[];
  topIncome: { label: string; total: number }[];
  balances: { account: string; balance: number }[];
  recurring: { label: string; months: number; averagePerMonth: number }[];
  /** Derived from the numbers above — the basis for judging goals. */
  derived: {
    avgMonthlyIncome: number;
    avgMonthlyExpenses: number;
    avgMonthlyNet: number;
    savingsRatePct: number | null;
    liquidTotal: number;
    monthsOfRunway: number | null;
    netWorth: number;
  };
  debts?: { owed: number; lent: number };
  portfolio?: {
    total: number;
    byClass: { assetClass: string; value: number; holdings: number }[];
  };
  goals?: GoalSnapshot[];
}

/** A goal as the user typed it. `selfReported*` fields are the user's own claim
 *  about progress — unverified, and not to be trusted over the actual figures. */
export interface GoalSnapshot {
  title: string;
  type: string;              // weekly | monthly | quarterly | yearly
  selfReportedProgressPct: number;
  selfReportedStatus: string;
  deadline?: string;
  daysLeft?: number;
}

export interface SummaryInput {
  date: string;
  plain: TransactionPlain;
}

const round = (n: number) => Math.round(n * 100) / 100;

function monthKey(date: string): string {
  if (/^\d{4}-\d{2}/.test(date)) return date.slice(0, 7);
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return "unknown";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** Collapse near-duplicate source labels ("MTN Data", "mtn  data") into one key. */
function normalizeLabel(source: string): string {
  return source.trim().toLowerCase().replace(/\s+/g, " ") || "unlabelled";
}

function titleCase(label: string): string {
  return label.replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Build a compact, aggregate-only picture of spending for the insight model.
 *
 * Deliberately excludes per-transaction rows, free-text notes, dates, and every
 * other table (vault, journal, passwords). Only rolled-up totals leave the app.
 */
export function buildSpendingSummary(
  input: SummaryInput[],
  balances: Record<string, number>,
  options: {
    windowMonths?: number;
    debts?: { owed: number; lent: number };
    goals?: GoalSnapshot[];
    portfolio?: { total: number; byClass: { assetClass: string; value: number; holdings: number }[] };
  } = {}
): SpendingSummary {
  const windowMonths = options.windowMonths ?? 6;

  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - (windowMonths - 1));
  cutoff.setDate(1);
  const cutoffKey = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}`;

  const monthly: Record<string, { income: number; expenses: number }> = {};
  const expenseBySource: Record<string, { total: number; count: number; months: Set<string> }> = {};
  const incomeBySource: Record<string, number> = {};
  let income = 0;
  let expenses = 0;
  let setAside = 0;
  let transactionCount = 0;

  for (const { date, plain } of input) {
    // Transfers move money between the user's own accounts — not spending.
    if (plain.transfer) continue;

    const key = monthKey(date);
    if (key === "unknown" || key < cutoffKey) continue;

    const amount = Number(plain.amount) || 0;
    if (amount <= 0) continue;

    transactionCount++;
    if (!monthly[key]) monthly[key] = { income: 0, expenses: 0 };

    const label = normalizeLabel(plain.source ?? "");
    if (plain.type === "in") {
      if (!isEarnedIncome(plain)) continue;
      income += amount;
      monthly[key].income += amount;
      incomeBySource[label] = (incomeBySource[label] ?? 0) + amount;
    } else {
      const kind = kindOf(plain);
      if (kind === "saving" || kind === "investment") {
        // Left the account, but wasn't consumed — never an "expense".
        setAside += amount;
      } else if (kind === "expense") {
        expenses += amount;
        monthly[key].expenses += amount;
        const bucket = expenseBySource[label] ?? { total: 0, count: 0, months: new Set<string>() };
        bucket.total += amount;
        bucket.count += 1;
        bucket.months.add(key);
        expenseBySource[label] = bucket;
      }
    }
  }

  const topExpenses = Object.entries(expenseBySource)
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 10)
    .map(([label, v]) => ({
      label: titleCase(label),
      total: round(v.total),
      count: v.count,
      sharePct: expenses > 0 ? Math.round((v.total / expenses) * 100) : 0,
    }));

  const topIncome = Object.entries(incomeBySource)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([label, total]) => ({ label: titleCase(label), total: round(total) }));

  // Anything charged in 3+ distinct months reads as a commitment, not a one-off.
  const recurring = Object.entries(expenseBySource)
    .filter(([, v]) => v.months.size >= 3)
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 8)
    .map(([label, v]) => ({
      label: titleCase(label),
      months: v.months.size,
      averagePerMonth: round(v.total / v.months.size),
    }));

  // Derived position — what the goals actually get judged against.
  const activeMonths = Math.max(Object.keys(monthly).length, 1);
  const liquidTotal = Object.values(balances).reduce((s, v) => s + (Number(v) || 0), 0);
  const avgMonthlyIncome = income / activeMonths;
  const avgMonthlyExpenses = expenses / activeMonths;
  const portfolioTotal = options.portfolio?.total ?? 0;
  const netWorth =
    liquidTotal + portfolioTotal + (options.debts?.lent ?? 0) - (options.debts?.owed ?? 0);

  return {
    currency: "GHS",
    windowMonths,
    totals: {
      income: round(income),
      expenses: round(expenses),
      setAside: round(setAside),
      net: round(income - expenses),
      transactionCount,
    },
    monthly: Object.entries(monthly)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, v]) => ({ month, income: round(v.income), expenses: round(v.expenses) })),
    topExpenses,
    topIncome,
    balances: Object.entries(balances).map(([account, balance]) => ({
      account,
      balance: round(Number(balance) || 0),
    })),
    recurring,
    derived: {
      avgMonthlyIncome: round(avgMonthlyIncome),
      avgMonthlyExpenses: round(avgMonthlyExpenses),
      avgMonthlyNet: round(avgMonthlyIncome - avgMonthlyExpenses),
      savingsRatePct: income > 0 ? Math.round((setAside / income) * 100) : null,
      liquidTotal: round(liquidTotal),
      monthsOfRunway: avgMonthlyExpenses > 0 ? round(liquidTotal / avgMonthlyExpenses) : null,
      netWorth: round(netWorth),
    },
    debts: options.debts
      ? { owed: round(options.debts.owed), lent: round(options.debts.lent) }
      : undefined,
    portfolio: options.portfolio?.total ? options.portfolio : undefined,
    goals: options.goals?.length ? options.goals : undefined,
  };
}

export interface SpendingInsights {
  headline: string;
  insights: { title: string; detail: string; severity: "good" | "watch" | "alert" }[];
  goals: { goal: string; standing: "ahead" | "on_track" | "at_risk" | "behind"; advice: string }[];
  actions: string[];
}
