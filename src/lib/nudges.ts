/**
 * Proactive signal detection for the nudge cron.
 *
 * Every signal here is rule-based and threshold-driven. The model is only ever
 * asked to *phrase* a signal that these functions already found in the data —
 * it is never asked whether something is worth flagging. That split is
 * deliberate: a coach that invents alarms is worse than no coach.
 */

export type Severity = "info" | "watch" | "alert";

export interface Signal {
  key: string;        // dedupe suffix, unique per signal per period
  severity: Severity;
  title: string;      // fallback push title if no model is configured
  body: string;       // fallback push body
  fact: string;       // the evidence, handed to the model for phrasing
  url: string;        // where tapping the notification lands
  weight: number;     // higher wins when only one nudge may be sent
}

export interface NudgeTxn { date: string; type: "in" | "out"; amount: number; source: string; kind?: string; isTransfer: boolean }
export interface NudgeGoal { title: string; weeklyDoneWeeks: string[]; hasMoveThisWeek: boolean; deadline?: string }
export interface NudgeDebt { label: string; counterparty: string; remaining: number; dueDate?: string; direction: string }
export interface NudgeSub { name: string; amount: number; nextBillingDate: string }
export interface NudgeBudget { label: string; limit: number; spent: number; projected: number; daysLeft: number }

export interface NudgeInput {
  transactions: NudgeTxn[];
  journalDates: string[];
  reviewDates: string[];        // dates of saved Weekly Review reflections
  goals: NudgeGoal[];
  debts: NudgeDebt[];
  subscriptions: NudgeSub[];
  balances: Record<string, number>;
  budgets: NudgeBudget[];
}

const DAY = 86400000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
const ghs = (n: number) => `₵${Math.round(n).toLocaleString()}`;
const daysBetween = (a: string, b: string) =>
  Math.round((new Date(b).getTime() - new Date(a).getTime()) / DAY);

function windowSum(txns: NudgeTxn[], from: string, to: string): number {
  return txns
    .filter((t) =>
      !t.isTransfer && t.type === "out" &&
      (t.kind ?? "expense") === "expense" &&    // saving is not spending
      t.date >= from && t.date <= to)
    .reduce((s, t) => s + t.amount, 0);
}

function shift(date: Date, days: number): string {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return iso(d);
}

/** Everything worth telling the user about today, strongest first. */
export function detectSignals(input: NudgeInput, now = new Date()): Signal[] {
  const today = iso(now);
  const signals: Signal[] = [];
  const week = { from: shift(now, -6), to: today };

  // ── 1. Overall spending spike vs the trailing 4 weeks ──────────────────
  const thisWeekSpend = windowSum(input.transactions, week.from, week.to);
  const priorSpend = windowSum(input.transactions, shift(now, -34), shift(now, -7));
  const priorWeeklyAvg = priorSpend / 4;
  if (priorWeeklyAvg > 50 && thisWeekSpend > priorWeeklyAvg * 1.5) {
    const pct = Math.round(((thisWeekSpend - priorWeeklyAvg) / priorWeeklyAvg) * 100);
    signals.push({
      key: `spike:${week.to}`,
      severity: "watch",
      title: "Spending is up this week",
      body: `${ghs(thisWeekSpend)} so far — ${pct}% above your usual ${ghs(priorWeeklyAvg)}.`,
      fact: `This week's spending is ${ghs(thisWeekSpend)} against a 4-week average of ${ghs(priorWeeklyAvg)}, up ${pct}%.`,
      url: "/dashboard/finance",
      weight: 70,
    });
  }

  // ── 2. One category running hot ────────────────────────────────────────
  const bySourceThis: Record<string, number> = {};
  const bySourcePrior: Record<string, number> = {};
  for (const t of input.transactions) {
    if (t.isTransfer || t.type !== "out" || (t.kind ?? "expense") !== "expense") continue;
    const label = (t.source || "Unlabelled").trim();
    if (t.date >= week.from && t.date <= week.to) bySourceThis[label] = (bySourceThis[label] ?? 0) + t.amount;
    else if (t.date >= shift(now, -34) && t.date < week.from) bySourcePrior[label] = (bySourcePrior[label] ?? 0) + t.amount;
  }
  for (const [label, amount] of Object.entries(bySourceThis)) {
    const priorAvg = (bySourcePrior[label] ?? 0) / 4;
    if (amount >= 100 && priorAvg > 0 && amount > priorAvg * 2) {
      signals.push({
        key: `cat:${label}:${week.to}`,
        severity: "watch",
        title: `${label} doubled this week`,
        body: `${ghs(amount)} vs your usual ${ghs(priorAvg)}.`,
        fact: `Spending on "${label}" is ${ghs(amount)} this week against a weekly average of ${ghs(priorAvg)} — more than double.`,
        url: "/dashboard/finance",
        weight: 65,
      });
      break;   // one category is enough for a push
    }
  }

  // ── 3. A goal that has stopped moving ──────────────────────────────────
  for (const goal of input.goals) {
    const lastDone = [...goal.weeklyDoneWeeks].sort().pop();
    const weeksSince = lastDone ? Math.floor(daysBetween(lastDone, today) / 7) : null;
    if (weeksSince !== null && weeksSince >= 3) {
      signals.push({
        key: `goal:${goal.title}:${week.to}`,
        severity: "alert",
        title: "A goal has gone quiet",
        body: `"${goal.title}" hasn't moved in ${weeksSince} weeks.`,
        fact: `The goal "${goal.title}" has had no completed weekly move for ${weeksSince} weeks.`,
        url: "/dashboard/goals",
        weight: 85,
      });
      break;
    }
  }

  // ── 4. Monday with no goal moves set ───────────────────────────────────
  if (now.getDay() === 1 && input.goals.length > 0) {
    const unset = input.goals.filter((g) => !g.hasMoveThisWeek);
    if (unset.length === input.goals.length) {
      signals.push({
        key: `nomoves:${today}`,
        severity: "watch",
        title: "No goal moves set for this week",
        body: `${unset.length} goal${unset.length === 1 ? " has" : "s have"} nothing named for this week.`,
        fact: `It is Monday and none of the ${unset.length} active goals have a move set for this week.`,
        url: "/dashboard/goals",
        weight: 75,
      });
    }
  }

  // ── 5. Weekly review overdue ───────────────────────────────────────────
  if (now.getDay() === 0) {   // Sunday
    const lastReview = [...input.reviewDates].sort().pop();
    const daysSince = lastReview ? daysBetween(lastReview, today) : null;
    if (daysSince === null || daysSince >= 7) {
      signals.push({
        key: `review:${today}`,
        severity: "info",
        title: "Time for your weekly review",
        body: daysSince === null ? "Thirty minutes to close the loop." : `Last one was ${daysSince} days ago.`,
        fact: daysSince === null
          ? "No weekly review has ever been saved."
          : `The last weekly review was ${daysSince} days ago.`,
        url: "/dashboard/review",
        weight: 90,
      });
    }
  }

  // ── 6. The system has stopped being fed ────────────────────────────────
  const lastTxnDate = [...input.transactions.map((t) => t.date)].sort().pop();
  if (lastTxnDate && daysBetween(lastTxnDate, today) >= 5) {
    signals.push({
      key: `drought:${today}`,
      severity: "watch",
      title: "Nothing logged in a while",
      body: `Last transaction was ${daysBetween(lastTxnDate, today)} days ago.`,
      fact: `No transaction has been logged for ${daysBetween(lastTxnDate, today)} days, so the numbers are going stale.`,
      url: "/dashboard/finance",
      weight: 60,
    });
  }

  // ── 7. Journalling habit dropped ───────────────────────────────────────
  const recentJournal = input.journalDates.filter((d) => daysBetween(d, today) <= 30);
  const lastJournal = [...input.journalDates].sort().pop();
  if (recentJournal.length >= 3 && lastJournal && daysBetween(lastJournal, today) >= 7) {
    signals.push({
      key: `journal:${today}`,
      severity: "info",
      title: "You've stopped journalling",
      body: `${daysBetween(lastJournal, today)} days since your last entry.`,
      fact: `You journalled ${recentJournal.length} times in the last month but nothing for ${daysBetween(lastJournal, today)} days.`,
      url: "/dashboard/journal",
      weight: 55,
    });
  }

  // ── 8. A debt falls due soon ───────────────────────────────────────────
  for (const debt of input.debts) {
    if (!debt.dueDate || debt.remaining <= 0) continue;
    const daysLeft = daysBetween(today, debt.dueDate);
    if (daysLeft >= 0 && daysLeft <= 3) {
      signals.push({
        key: `debt:${debt.label}:${debt.dueDate}`,
        severity: "alert",
        title: daysLeft === 0 ? "A debt is due today" : `Debt due in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`,
        body: `${debt.label} — ${ghs(debt.remaining)} to ${debt.counterparty}.`,
        fact: `"${debt.label}" (${ghs(debt.remaining)} ${debt.direction === "owe" ? "owed to" : "lent to"} ${debt.counterparty}) is due in ${daysLeft} days.`,
        url: "/dashboard/debts",
        weight: 95,
      });
      break;
    }
  }

  // ── 9. Balance trouble ─────────────────────────────────────────────────
  const liquid = Object.values(input.balances).reduce((s, v) => s + (Number(v) || 0), 0);
  const negative = Object.entries(input.balances).filter(([, v]) => Number(v) < 0);
  if (negative.length > 0) {
    signals.push({
      key: `negative:${negative[0][0]}:${today}`,
      severity: "alert",
      title: "An account is negative",
      body: `${negative[0][0].toUpperCase()} is at ${ghs(negative[0][1])}.`,
      fact: `The ${negative[0][0]} balance is negative at ${ghs(negative[0][1])}.`,
      url: "/dashboard/finance",
      weight: 100,
    });
  } else if (priorWeeklyAvg > 0 && liquid > 0 && liquid < priorWeeklyAvg) {
    signals.push({
      key: `thin:${today}`,
      severity: "alert",
      title: "Less than a week of cash",
      body: `${ghs(liquid)} liquid against ${ghs(priorWeeklyAvg)} a week of spending.`,
      fact: `Liquid balance is ${ghs(liquid)}, below one week of typical spending (${ghs(priorWeeklyAvg)}).`,
      url: "/dashboard/finance",
      weight: 98,
    });
  }

  // ── 10. A budget blown, or on course to be ─────────────────────────────
  for (const b of input.budgets) {
    if (b.limit <= 0) continue;

    if (b.spent > b.limit) {
      signals.push({
        key: `budget-over:${b.label}:${today.slice(0, 7)}`,
        severity: "alert",
        title: `${b.label} is over budget`,
        body: `${ghs(b.spent - b.limit)} over, ${b.daysLeft} days left in the month.`,
        fact: `Spending on "${b.label}" is ${ghs(b.spent)} against a ${ghs(b.limit)} monthly cap — ` +
          `${ghs(b.spent - b.limit)} over with ${b.daysLeft} days of the month left.`,
        url: "/dashboard/finance",
        weight: 88,
      });
      break;
    }

    // Warn while it can still be acted on, not after the month is lost.
    if (b.projected > b.limit && b.daysLeft >= 3) {
      const perDay = (b.limit - b.spent) / Math.max(b.daysLeft, 1);
      signals.push({
        key: `budget-pace:${b.label}:${today.slice(0, 7)}`,
        severity: "watch",
        title: `${b.label} is running hot`,
        body: `On pace for ${ghs(b.projected)} against ${ghs(b.limit)}. ${ghs(perDay)}/day keeps it.`,
        fact: `At the current rate, "${b.label}" lands at ${ghs(b.projected)} this month against a ` +
          `${ghs(b.limit)} cap. Staying under means ${ghs(perDay)} a day for the remaining ${b.daysLeft} days.`,
        url: "/dashboard/finance",
        weight: 72,
      });
      break;
    }
  }

  // ── 11. Subscription about to bill ─────────────────────────────────────
  for (const sub of input.subscriptions) {
    if (!sub.nextBillingDate) continue;
    const daysLeft = daysBetween(today, sub.nextBillingDate);
    if (daysLeft >= 0 && daysLeft <= 2) {
      signals.push({
        key: `sub:${sub.name}:${sub.nextBillingDate}`,
        severity: "info",
        title: `${sub.name} renews ${daysLeft === 0 ? "today" : `in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`}`,
        body: `${ghs(sub.amount)} will be charged.`,
        fact: `The ${sub.name} subscription (${ghs(sub.amount)}) renews in ${daysLeft} days.`,
        url: "/dashboard/subscriptions",
        weight: 50,
      });
      break;
    }
  }

  return signals.sort((a, b) => b.weight - a.weight);
}
