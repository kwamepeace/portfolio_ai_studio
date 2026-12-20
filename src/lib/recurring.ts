import type { AccountKey, TransactionKind } from "@/lib/types/finance";

/**
 * Recurring transaction rules and the queue of what they owe you.
 *
 * A rule says what *should* happen on a schedule. It does not post money on its
 * own unless explicitly marked autoPost, because a cron that logs rent you
 * never paid — or a subscription you cancelled — corrupts every downstream
 * number while looking perfectly healthy. Missing data can be added later;
 * fabricated data has to be hunted down.
 *
 * So the default is a due queue: the occurrence appears, you confirm it (with
 * the amount editable, since bundles and utilities vary) or skip it. Either way
 * `lastHandled` advances, so nothing is asked twice.
 */

export type Cadence = "weekly" | "monthly" | "yearly";

export interface RecurringPlain {
  label: string;
  type: "in" | "out";
  amount: number;                 // the usual amount; editable on confirm
  kind?: TransactionKind;         // outflows only
  category?: string;              // category id from lib/categories
  account: AccountKey;
  cadence: Cadence;
  /** monthly: 1–31 (clamped to month length). */
  dayOfMonth?: number;
  /** weekly: 0 = Sunday. */
  weekday?: number;
  /** yearly: "MM-DD". */
  monthDay?: string;
  /** Post without asking. Only for money that genuinely moves by itself. */
  autoPost: boolean;
  active: boolean;
  /** ISO date of the latest occurrence already logged or skipped. */
  lastHandled?: string;
  /** Nothing before this date is ever due — stops a new rule backfilling. */
  startDate?: string;
  note?: string;
}

export interface RecurringRule extends RecurringPlain {
  id: string;
}

export interface DueItem {
  rule: RecurringRule;
  /** The occurrence date, which is what the transaction gets dated. */
  date: string;
  /** Days past due; 0 means today. */
  overdueDays: number;
}

const DAY = 86400000;
const iso = (d: Date) => {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().split("T")[0];
};

export const CADENCE_LABELS: Record<Cadence, string> = {
  weekly: "Weekly",
  monthly: "Monthly",
  yearly: "Yearly",
};

/** How far back a rule will look for occurrences it never handled. */
const MAX_BACKFILL_DAYS = 75;
const MAX_ITEMS_PER_RULE = 3;

/** Occurrence dates for a rule, oldest first, within the catch-up window. */
function occurrences(rule: RecurringPlain, today: Date): string[] {
  const earliest = new Date(today.getTime() - MAX_BACKFILL_DAYS * DAY);
  const floorDate = [rule.lastHandled, rule.startDate, iso(earliest)]
    .filter((d): d is string => !!d)
    .sort()
    .pop()!;

  const dates: string[] = [];

  if (rule.cadence === "weekly") {
    const weekday = rule.weekday ?? 1;
    const cursor = new Date(today);
    // Walk back from today to the most recent matching weekday, then collect.
    while (cursor.getDay() !== weekday) cursor.setDate(cursor.getDate() - 1);
    while (iso(cursor) > floorDate && dates.length < MAX_ITEMS_PER_RULE * 2) {
      dates.push(iso(cursor));
      cursor.setDate(cursor.getDate() - 7);
    }
  } else if (rule.cadence === "monthly") {
    const day = Math.min(Math.max(rule.dayOfMonth ?? 1, 1), 31);
    const cursor = new Date(today.getFullYear(), today.getMonth(), 1);
    for (let i = 0; i < 6; i++) {
      const year = cursor.getFullYear();
      const month = cursor.getMonth();
      // Clamp to the month: a rule for the 31st still fires in February.
      const lastDay = new Date(year, month + 1, 0).getDate();
      const occurrence = iso(new Date(year, month, Math.min(day, lastDay)));
      if (occurrence <= iso(today) && occurrence > floorDate) dates.push(occurrence);
      cursor.setMonth(cursor.getMonth() - 1);
    }
  } else {
    const [mm, dd] = (rule.monthDay ?? "01-01").split("-").map(Number);
    for (let i = 0; i < 2; i++) {
      const year = today.getFullYear() - i;
      const lastDay = new Date(year, (mm || 1), 0).getDate();
      const occurrence = iso(new Date(year, (mm || 1) - 1, Math.min(dd || 1, lastDay)));
      if (occurrence <= iso(today) && occurrence > floorDate) dates.push(occurrence);
    }
  }

  return dates.sort().slice(-MAX_ITEMS_PER_RULE);
}

/** Everything owed right now, oldest first — what the due strip renders. */
export function dueItems(rules: RecurringRule[], today = new Date()): DueItem[] {
  const todayIso = iso(today);
  const items: DueItem[] = [];

  for (const rule of rules) {
    if (!rule.active) continue;
    for (const date of occurrences(rule, today)) {
      items.push({
        rule,
        date,
        overdueDays: Math.round((new Date(todayIso).getTime() - new Date(date).getTime()) / DAY),
      });
    }
  }

  return items.sort((a, b) => a.date.localeCompare(b.date));
}

/** The next date a rule will come due, for display on the rules list. */
export function nextDue(rule: RecurringPlain, today = new Date()): string {
  const todayIso = iso(today);

  if (rule.cadence === "weekly") {
    const weekday = rule.weekday ?? 1;
    const cursor = new Date(today);
    do { cursor.setDate(cursor.getDate() + 1); } while (cursor.getDay() !== weekday);
    return iso(cursor);
  }

  if (rule.cadence === "monthly") {
    const day = Math.min(Math.max(rule.dayOfMonth ?? 1, 1), 31);
    for (let i = 0; i < 3; i++) {
      const base = new Date(today.getFullYear(), today.getMonth() + i, 1);
      const lastDay = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
      const candidate = iso(new Date(base.getFullYear(), base.getMonth(), Math.min(day, lastDay)));
      if (candidate > todayIso) return candidate;
    }
  }

  const [mm, dd] = (rule.monthDay ?? "01-01").split("-").map(Number);
  for (let i = 0; i <= 1; i++) {
    const year = today.getFullYear() + i;
    const candidate = iso(new Date(year, (mm || 1) - 1, dd || 1));
    if (candidate > todayIso) return candidate;
  }
  return todayIso;
}

/** Plain-English schedule, e.g. "Monthly on the 3rd". */
export function scheduleLabel(rule: RecurringPlain): string {
  if (rule.cadence === "weekly") {
    const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    return `Weekly on ${days[rule.weekday ?? 1]}`;
  }
  if (rule.cadence === "monthly") {
    const day = rule.dayOfMonth ?? 1;
    const suffix = day % 10 === 1 && day !== 11 ? "st"
      : day % 10 === 2 && day !== 12 ? "nd"
      : day % 10 === 3 && day !== 13 ? "rd" : "th";
    return `Monthly on the ${day}${suffix}`;
  }
  const [mm, dd] = (rule.monthDay ?? "01-01").split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `Yearly on ${dd} ${months[(mm || 1) - 1]}`;
}
