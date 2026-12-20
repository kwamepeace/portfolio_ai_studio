import type { BookInfo, Passage } from "./bible";

/**
 * Reading plans, generated from the book index rather than hand-typed tables:
 * a plan is a list of chapters, split evenly across its days. Evenly means by
 * chapter count — Psalm 117 and Psalm 119 weigh the same — which is the trade
 * every chapter-based plan makes, and it keeps "day 41" stable forever.
 */

export interface PlanDef {
  id: string;
  name: string;
  blurb: string;
  days: number;
  /** Book ids in reading order. */
  books: (all: BookInfo[]) => string[];
}

const ids = (all: BookInfo[], pred: (b: BookInfo) => boolean) => all.filter(pred).map((b) => b.id);

export const PLANS: PlanDef[] = [
  {
    id: "year",
    name: "Bible in a year",
    blurb: "Genesis to Revelation, about 3–4 chapters a day.",
    days: 365,
    books: (all) => all.map((b) => b.id),
  },
  {
    id: "nt90",
    name: "New Testament in 90 days",
    blurb: "Matthew to Revelation, about 3 chapters a day.",
    days: 90,
    books: (all) => ids(all, (b) => b.testament === "NT"),
  },
  {
    id: "gospels30",
    name: "The Gospels in 30 days",
    blurb: "Walk with Jesus through Matthew, Mark, Luke and John.",
    days: 30,
    books: () => ["mat", "mar", "luk", "joh"],
  },
  {
    id: "wisdom",
    name: "Proverbs & Psalms (60 days)",
    blurb: "Wisdom for decisions and words for prayer.",
    days: 60,
    books: () => ["pro", "psa"],
  },
  {
    id: "proverbs31",
    name: "Proverbs in a month",
    blurb: "One chapter a day — the date is the chapter.",
    days: 31,
    books: () => ["pro"],
  },
];

export const PLAN_BY_ID: Record<string, PlanDef> = Object.fromEntries(PLANS.map((p) => [p.id, p]));

/** Every chapter of the plan, in order. */
function chaptersOf(plan: PlanDef, all: BookInfo[]): Passage[] {
  const byId = new Map(all.map((b) => [b.id, b]));
  const out: Passage[] = [];
  for (const id of plan.books(all)) {
    const b = byId.get(id);
    if (!b) continue;
    for (let c = 1; c <= b.chapters; c++) out.push({ book: id, chapter: c });
  }
  return out;
}

/** The chapters for one day of a plan (1-based day). */
export function readingFor(plan: PlanDef, day: number, all: BookInfo[]): Passage[] {
  const chapters = chaptersOf(plan, all);
  const d = Math.min(Math.max(day, 1), plan.days);
  const start = Math.floor(((d - 1) * chapters.length) / plan.days);
  const end = Math.floor((d * chapters.length) / plan.days);
  return chapters.slice(start, Math.max(end, start + 1));
}

/** Which plan day a calendar date falls on, from the plan's start date. */
export function planDayOn(startIso: string, todayIso: string): number {
  const a = new Date(`${startIso}T00:00:00`).getTime();
  const b = new Date(`${todayIso}T00:00:00`).getTime();
  return Math.floor((b - a) / 86_400_000) + 1;
}
