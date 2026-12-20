/**
 * Goals, and the one thing each of them needs this week.
 *
 * A goal with no move named for the current week is a wish with a deadline. The
 * weekly move is the bridge: set on the Goals page, surfaced in the Planner,
 * ticked off there, and archived into `weeklyHistory` when the week rolls over.
 * Momentum is then *derived* from that history rather than typed into a slider.
 *
 * A goal ends one of two ways: it is met, which stamps `achievedAt` and moves it out
 * of the active board while keeping its history, or it is deleted, which loses that
 * history for good. Nothing else retires a goal — a passed deadline does not.
 */

/**
 * How long a goal runs. Weekly and monthly matter most in practice — a horizon
 * you can actually finish inside — but the longer ones stay for the things that
 * genuinely take a year.
 */
export type GoalType = "weekly" | "monthly" | "quarterly" | "yearly";

export const GOAL_TYPES: GoalType[] = ["weekly", "monthly", "quarterly", "yearly"];

export const GOAL_TYPE_LABELS: Record<GoalType, string> = {
  weekly: "This week",
  monthly: "This month",
  quarterly: "This quarter",
  yearly: "This year",
};

/** Roughly how many days the horizon covers, for pacing a goal against its deadline. */
export const GOAL_TYPE_DAYS: Record<GoalType, number> = {
  weekly: 7,
  monthly: 30,
  quarterly: 91,
  yearly: 365,
};
export type GoalStatus = "on_track" | "at_risk" | "behind";

export interface WeeklyMove {
  week: string;      // ISO date of that week's Monday
  text: string;
  done: boolean;
}

export interface GoalPlain {
  title: string;
  type: GoalType;
  progress: number;              // legacy self-reported slider
  status: GoalStatus;
  deadline?: string;
  weekly?: WeeklyMove;           // the current week's commitment
  weeklyHistory?: WeeklyMove[];  // completed weeks, newest last
  /** ISO date the goal was met. Its presence — not `progress` — is what retires a goal. */
  achievedAt?: string;
}

export interface Goal extends GoalPlain {
  id: string;
}

/** ISO date of the Monday that owns `d`. Weeks run Monday→Sunday. */
export function weekKey(d: Date = new Date()): string {
  const date = new Date(d);
  date.setHours(0, 0, 0, 0);
  const day = date.getDay();               // 0 = Sunday
  const offset = day === 0 ? -6 : 1 - day; // back up to Monday
  date.setDate(date.getDate() + offset);
  return date.toISOString().split("T")[0];
}

export function weekLabel(key: string): string {
  const monday = new Date(key);
  const sunday = new Date(monday);
  sunday.setDate(sunday.getDate() + 6);
  const fmt = (d: Date) => d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return `${fmt(monday)} – ${fmt(sunday)}`;
}

/**
 * Archive a stale weekly move so `weekly` only ever holds the current week.
 * Pure: returns the normalized goal and whether anything actually changed.
 */
export function normalizeGoal<T extends GoalPlain>(
  goal: T,
  current = weekKey()
): { goal: T; changed: boolean } {
  const weekly = goal.weekly;
  if (!weekly || weekly.week === current) return { goal, changed: false };

  const history = [...(goal.weeklyHistory ?? [])];
  if (!history.some((h) => h.week === weekly.week)) history.push(weekly);

  return {
    goal: { ...goal, weekly: undefined, weeklyHistory: history.slice(-26) },  // ~6 months
    changed: true,
  };
}

/** A met goal is done with: no weekly move, no nudges, no place on the active board. */
export function isAchieved(goal: Pick<GoalPlain, "achievedAt">): boolean {
  return !!goal.achievedAt;
}

/**
 * Mark a goal met. The week's move goes into history first, so a goal finished on
 * Thursday still gets credit for the move that finished it.
 */
export function achieveGoal<T extends GoalPlain>(goal: T, on = isoToday()): T {
  const history = [...(goal.weeklyHistory ?? [])];
  if (goal.weekly && !history.some((h) => h.week === goal.weekly!.week)) history.push(goal.weekly);
  return { ...goal, weekly: undefined, weeklyHistory: history.slice(-26), achievedAt: on };
}

/** Put a goal back on the board — for the ones marked met a little early. */
export function reopenGoal<T extends GoalPlain>(goal: T): T {
  return { ...goal, achievedAt: undefined };
}

/** Weeks this goal was actually moved, over its whole life. */
export function weeksMovedTotal(goal: GoalPlain): number {
  const all = [...(goal.weeklyHistory ?? []), ...(goal.weekly ? [goal.weekly] : [])];
  return new Set(all.filter((m) => m.done).map((m) => m.week)).size;
}

function isoToday(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString().split("T")[0];
}

export interface Momentum {
  /** Weeks a move was both set and finished, out of the last `window` weeks. */
  moved: number;
  window: number;
  /** Consecutive most-recent weeks finished. */
  streak: number;
  /** Weeks since a move was last finished; null if one never was. */
  weeksSinceMove: number | null;
  hasMoveThisWeek: boolean;
  doneThisWeek: boolean;
}

/** Evidence of movement, read from what was actually ticked off. */
export function momentum(goal: GoalPlain, current = weekKey(), window = 4): Momentum {
  const history = goal.weeklyHistory ?? [];
  const all = [...history, ...(goal.weekly ? [goal.weekly] : [])]
    .slice()
    .sort((a, b) => a.week.localeCompare(b.week));

  const recentKeys = lastWeekKeys(current, window);
  const moved = recentKeys.filter((k) => all.some((m) => m.week === k && m.done)).length;

  let streak = 0;
  for (const key of [...recentKeys].reverse()) {
    if (all.some((m) => m.week === key && m.done)) streak++;
    else break;
  }

  const lastDone = [...all].reverse().find((m) => m.done);
  const weeksSinceMove = lastDone ? weeksBetween(lastDone.week, current) : null;

  return {
    moved,
    window,
    streak,
    weeksSinceMove,
    hasMoveThisWeek: !!goal.weekly && goal.weekly.week === current && !!goal.weekly.text.trim(),
    doneThisWeek: !!goal.weekly && goal.weekly.week === current && goal.weekly.done,
  };
}

function lastWeekKeys(current: string, count: number): string[] {
  const keys: string[] = [];
  const d = new Date(current);
  for (let i = count - 1; i >= 0; i--) {
    const k = new Date(d);
    k.setDate(k.getDate() - i * 7);
    keys.push(k.toISOString().split("T")[0]);
  }
  return keys;
}

function weeksBetween(from: string, to: string): number {
  return Math.round((new Date(to).getTime() - new Date(from).getTime()) / (7 * 86400000));
}

/** Short human read on whether a goal is actually moving. */
export function momentumLabel(m: Momentum): { text: string; tone: "good" | "warn" | "bad" | "idle" } {
  if (m.doneThisWeek) return { text: `Moved this week · ${m.moved}/${m.window} recent weeks`, tone: "good" };
  if (m.hasMoveThisWeek) return { text: `Move set for this week · ${m.moved}/${m.window} recent weeks`, tone: "warn" };
  if (m.weeksSinceMove === null) return { text: "Never moved — no week has been finished yet", tone: "bad" };
  if (m.weeksSinceMove >= 3) return { text: `Stalled ${m.weeksSinceMove} weeks`, tone: "bad" };
  return { text: `No move set for this week · last moved ${m.weeksSinceMove}w ago`, tone: "idle" };
}
