import type { TransactionPlain } from "@/lib/types/finance";
import { kindOf } from "@/lib/money";
import { guessCategory, DEFAULT_CATEGORY } from "@/lib/categories";

/**
 * Spending caps, per category or across everything, over a day, week or month.
 *
 * A cap turns "you spent more on food" into "you're ₵200 over with 9 days
 * left" — a fact you can act on. Budgets key on the fixed category taxonomy,
 * not free text, so "food", "food and stuff" and "food with babe" all land in
 * one bucket. Rows logged before categories existed fall back to a guess from
 * their text, so old data still counts.
 *
 * A budget with category TOTAL_BUDGET counts every expense rather than one
 * category — the "I want to hold today to ₵50" case, where what matters is the
 * whole day's spending and not which bucket it fell into.
 *
 * Only `kind: "expense"` counts. Money saved or invested is not spending and
 * must never eat into a budget.
 */

/** Sentinel category for a cap on all spending rather than one bucket. */
export const TOTAL_BUDGET = "__total__";

export type BudgetPeriod = "daily" | "weekly" | "monthly";

export const PERIOD_LABELS: Record<BudgetPeriod, string> = {
  daily: "a day",
  weekly: "a week",
  monthly: "a month",
};

export interface BudgetPlain {
  category: string;      // category id, or TOTAL_BUDGET for all spending
  label: string;         // display label, kept in sync with the taxonomy
  limit: number;         // cap in GHS for one period
  /** Defaults to monthly, which is what every budget was before periods. */
  period?: BudgetPeriod;
  /** Absent on normal cap rows; stewardship records stored in the budgets table set a recordType. */
  recordType?: string;
}

/** True only for actual spending cap rows (excludes stewardship plan/guardrail rows stored in budgets). */
export function isBudgetCapRecord(plain: Partial<BudgetPlain> | null | undefined): plain is BudgetPlain {
  return !!plain && !plain.recordType && typeof plain.category === "string" && plain.category.length > 0 && Number(plain.limit) > 0;
}

export interface Budget extends BudgetPlain {
  id: string;
}

export interface BudgetStatus extends Budget {
  period: BudgetPeriod;
  spent: number;
  remaining: number;
  usedPct: number;
  /** Where they'd end the period at the current rate. */
  projected: number;
  daysElapsed: number;
  /** Days in this budget's period — 1 for daily, 7 for weekly. */
  daysInPeriod: number;
  daysLeft: number;
  /** Spend allowed per remaining day to finish on budget; 0 once over. */
  dailyAllowance: number;
  /** True when the cap covers all spending rather than one category. */
  isTotal: boolean;
  state: "ok" | "tight" | "over" | "pace";
}

/** The category a transaction counts against, guessing for pre-taxonomy rows. */
export function categoryOf(plain: TransactionPlain): string {
  return plain.category ?? guessCategory(plain.source, plain.note) ?? DEFAULT_CATEGORY;
}

const round = (n: number) => Math.round(n * 100) / 100;
const pad2 = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/**
 * The window a budget is measured over, and how far through it we are.
 *
 * Weeks run Monday to Sunday, matching the weekly review and goal moves, so a
 * weekly budget and a weekly commitment always describe the same seven days.
 */
export function periodWindow(period: BudgetPeriod, today: Date) {
  if (period === "daily") {
    const day = iso(today);
    return { from: day, to: day, daysInPeriod: 1, daysElapsed: 1 };
  }

  if (period === "weekly") {
    const start = new Date(today);
    const dow = start.getDay() === 0 ? 6 : start.getDay() - 1;   // Monday-first
    start.setDate(start.getDate() - dow);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return { from: iso(start), to: iso(end), daysInPeriod: 7, daysElapsed: dow + 1 };
  }

  const year = today.getFullYear();
  const month = today.getMonth();
  const daysInPeriod = new Date(year, month + 1, 0).getDate();
  return {
    from: iso(new Date(year, month, 1)),
    to: iso(new Date(year, month, daysInPeriod)),
    daysInPeriod,
    daysElapsed: today.getDate(),
  };
}

/**
 * Measure each budget against the month containing `today`.
 *
 * "pace" is the state worth having: under the cap but spending fast enough to
 * blow it — the only warning that arrives early enough to act on.
 */
export function budgetStatuses(
  budgets: Budget[],
  txns: { date: string; plain: TransactionPlain }[],
  today = new Date()
): BudgetStatus[] {
  // Each period is measured over its own window, so a daily and a monthly cap
  // on the same category can sit side by side and both be right.
  return budgets.map((budget) => {
    const period: BudgetPeriod = budget.period ?? "monthly";
    const { from, to, daysInPeriod, daysElapsed } = periodWindow(period, today);
    const daysLeft = Math.max(daysInPeriod - daysElapsed, 0);
    const isTotal = budget.category === TOTAL_BUDGET;

    let spent = 0;
    for (const { date, plain } of txns) {
      if (!date || date < from || date > to) continue;
      if (plain.transfer) continue;
      if (kindOf(plain) !== "expense") continue;    // saving is not spending
      if (!isTotal && categoryOf(plain) !== budget.category) continue;
      const amount = Number(plain.amount) || 0;
      if (amount > 0) spent += amount;
    }
    spent = round(spent);

    const limit = Number(budget.limit) || 0;
    const remaining = round(limit - spent);
    const usedPct = limit > 0 ? Math.round((spent / limit) * 100) : 0;
    const projected = daysElapsed > 0 ? round((spent / daysElapsed) * daysInPeriod) : 0;

    let state: BudgetStatus["state"] = "ok";
    if (remaining < 0) state = "over";
    // A single-day budget has no pace to project — it is either over or not.
    else if (period !== "daily" && projected > limit) state = "pace";
    else if (usedPct >= 80) state = "tight";

    return {
      ...budget,
      period,
      isTotal,
      spent,
      remaining,
      usedPct,
      projected,
      daysElapsed,
      daysInPeriod,
      daysLeft,
      dailyAllowance: remaining > 0 && daysLeft > 0 ? round(remaining / daysLeft) : 0,
      state,
    };
  });
}

/** One line saying where a budget stands, in the terms that matter. */
export function budgetMessage(s: BudgetStatus): string {
  const ghs = (n: number) => `₵${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const left = `${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"} left`;

  // A daily cap is a single day: talk about the day, not days remaining.
  if (s.period === "daily") {
    if (s.state === "over") return `${ghs(s.remaining)} over today's ${ghs(s.limit)}`;
    if (s.usedPct >= 80) return `${ghs(s.remaining)} left of today's ${ghs(s.limit)}`;
    return `${ghs(s.remaining)} left today`;
  }

  switch (s.state) {
    case "over":
      return `${ghs(s.remaining)} over with ${left}`;
    case "pace":
      return `On pace for ${ghs(s.projected)} — ${ghs(s.projected - s.limit)} over. ` +
        `Keep to ${ghs(s.dailyAllowance)}/day to finish on budget.`;
    case "tight":
      return `${ghs(s.remaining)} left for ${left} (${ghs(s.dailyAllowance)}/day)`;
    default:
      return `${ghs(s.remaining)} left of ${ghs(s.limit)} ${PERIOD_LABELS[s.period]}`;
  }
}
