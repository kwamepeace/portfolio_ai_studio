import type { TransactionPlain, TaskPlain, JournalPlain } from "@/lib/types/finance";
import { isEarnedIncome, kindOf } from "@/lib/money";
import { weekKey } from "@/lib/goals";

export interface WeekWindow {
  from: string;   // ISO date, inclusive
  to: string;     // ISO date, inclusive
}

export interface WeekStats {
  window: WeekWindow;
  /** Consumption only — money saved or invested is counted separately. */
  spent: number;
  setAside: number;
  earned: number;
  net: number;
  transactionCount: number;
  topExpenses: { label: string; total: number }[];
  tasksPlanned: number;
  tasksDone: number;
  daysPlanned: number;
  journalEntries: number;
  moods: string[];
}

export interface WeeklyReview {
  thisWeek: WeekStats;
  lastWeek: WeekStats;
  /** Days of the Monday→Sunday week that have actually happened, 1–7. */
  daysElapsed: number;
  /** False before Sunday is out — thisWeek is then a partial week against a full one. */
  weekComplete: boolean;
  deltas: {
    spent: number;
    earned: number;
    tasksDonePct: number | null;
    journalEntries: number;
  };
  balances: Record<string, number>;
  liquidTotal: number;
  portfolioValue: number;
  debts: { owed: number; lent: number };
  /** Still open. Goals met before this week are not the coach's business. */
  goals: { title: string; deadline?: string; daysLeft?: number; selfReportedProgressPct: number }[];
  /** Titles of goals marked met inside this week — earned evidence, not a claim. */
  goalsMet: string[];
  previousReflection?: { date: string; body: string };
}

export interface ReviewInput {
  transactions: { date: string; plain: TransactionPlain }[];
  tasks: { date: string; plain: TaskPlain }[];
  journal: { date: string; plain: JournalPlain }[];
  balances: Record<string, number>;
  portfolioValue: number;
  debts: { owed: number; lent: number };
  goals: { title: string; deadline?: string; selfReportedProgressPct: number; achievedAt?: string }[];
}

const round = (n: number) => Math.round(n * 100) / 100;

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * The Monday→Sunday week containing `end`, and the one before it.
 *
 * These are the same week boundaries `weekKey()` gives the Goals and Planner pages,
 * so "this week" means one thing across the app. It also makes a review addressable:
 * a week has exactly one review, and last week's is found by its week rather than by
 * hoping it landed inside a rolling date range.
 */
export function weekWindows(end = new Date()): { current: WeekWindow; previous: WeekWindow } {
  const from = new Date(weekKey(end));
  const to = new Date(from);
  to.setDate(to.getDate() + 6);

  const prevFrom = new Date(from);
  prevFrom.setDate(prevFrom.getDate() - 7);
  const prevTo = new Date(from);
  prevTo.setDate(prevTo.getDate() - 1);

  return {
    current: { from: isoDate(from), to: isoDate(to) },
    previous: { from: isoDate(prevFrom), to: isoDate(prevTo) },
  };
}

/** Days of `window` that have happened as of `end`, clamped to 1–7. */
export function daysElapsedIn(window: WeekWindow, end = new Date()): number {
  const diff = Math.round(
    (new Date(isoDate(end)).getTime() - new Date(window.from).getTime()) / 86400000
  );
  return Math.min(7, Math.max(1, diff + 1));
}

export const inWindow = (date: string, w: WeekWindow) => !!date && date >= w.from && date <= w.to;

function statsFor(input: ReviewInput, window: WeekWindow): WeekStats {
  let spent = 0;
  let setAside = 0;
  let earned = 0;
  let transactionCount = 0;
  const bySource: Record<string, number> = {};

  for (const { date, plain } of input.transactions) {
    if (!inWindow(date, window)) continue;
    if (plain.transfer) continue;          // internal move, not spending
    const amount = Number(plain.amount) || 0;
    if (amount <= 0) continue;

    transactionCount++;
    if (plain.type === "in") {
      if (!isEarnedIncome(plain)) continue;
      earned += amount;
    } else {
      const kind = kindOf(plain);
      if (kind === "saving" || kind === "investment") {
        setAside += amount;             // still yours, just not liquid
      } else if (kind === "expense") {
        spent += amount;
        const label = (plain.source || "Unlabelled").trim();
        bySource[label] = (bySource[label] ?? 0) + amount;
      }
    }
  }

  let tasksPlanned = 0;
  let tasksDone = 0;
  let daysPlanned = 0;
  for (const { date, plain } of input.tasks) {
    if (!inWindow(date, window)) continue;
    const list = plain?.tasks ?? [];
    if (list.length === 0) continue;
    daysPlanned++;
    tasksPlanned += list.length;
    tasksDone += list.filter((t) => t.done).length;
  }

  const entries = input.journal.filter((j) => inWindow(j.date, window));

  return {
    window,
    spent: round(spent),
    setAside: round(setAside),
    earned: round(earned),
    net: round(earned - spent),
    transactionCount,
    topExpenses: Object.entries(bySource)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([label, total]) => ({ label, total: round(total) })),
    tasksPlanned,
    tasksDone,
    daysPlanned,
    journalEntries: entries.length,
    moods: entries.map((e) => e.plain.mood).filter((m): m is NonNullable<typeof m> => !!m),
  };
}

const donePct = (s: WeekStats) => (s.tasksPlanned > 0 ? (s.tasksDone / s.tasksPlanned) * 100 : null);

/** Roll a week of real activity into the shape the coach prompt reads. */
export function buildWeeklyReview(input: ReviewInput, end = new Date()): WeeklyReview {
  const { current, previous } = weekWindows(end);
  const thisWeek = statsFor(input, current);
  const lastWeek = statsFor(input, previous);

  const thisPct = donePct(thisWeek);
  const lastPct = donePct(lastWeek);

  const liquidTotal = Object.values(input.balances).reduce((s, v) => s + (Number(v) || 0), 0);
  const daysElapsed = daysElapsedIn(current, end);

  const now = end.getTime();
  const goals = input.goals
    .filter((g) => !g.achievedAt)
    .map(({ achievedAt: _met, ...g }) => ({
      ...g,
      daysLeft: g.deadline
        ? Math.round((new Date(g.deadline).getTime() - now) / 86400000)
        : undefined,
    }));

  const goalsMet = input.goals
    .filter((g) => g.achievedAt && inWindow(g.achievedAt, current))
    .map((g) => g.title);

  // Last week's saved reflection, so the coach can check what you said you'd do.
  // Now an exact week lookup: a review always belongs to the week it reviewed.
  const previousReflection = input.journal
    .filter((j) => inWindow(j.date, previous) && /weekly review/i.test(j.plain.title ?? ""))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((j) => ({ date: j.date, body: j.plain.body }))
    .pop();

  return {
    thisWeek,
    lastWeek,
    daysElapsed,
    weekComplete: daysElapsed >= 7,
    deltas: {
      spent: round(thisWeek.spent - lastWeek.spent),
      earned: round(thisWeek.earned - lastWeek.earned),
      tasksDonePct: thisPct !== null && lastPct !== null ? Math.round(thisPct - lastPct) : null,
      journalEntries: thisWeek.journalEntries - lastWeek.journalEntries,
    },
    balances: input.balances,
    liquidTotal: round(liquidTotal),
    portfolioValue: round(input.portfolioValue),
    debts: input.debts,
    goals,
    goalsMet,
    previousReflection,
  };
}

export interface CoachReview {
  headline: string;
  wins: { title: string; evidence: string }[];
  drags: { title: string; evidence: string }[];
  focus: { commitment: string; why: string }[];
  question: string;
}
