/**
 * Spiritual disciplines and life habits you can track. Each one is a yes/no
 * per day — the honest minimum. Counting minutes invites fudging and makes the
 * check-in a chore; "did I, or didn't I" takes two seconds and still shows the
 * pattern over weeks.
 */

export interface HabitDef {
  id: string;
  label: string;
  icon: string;
  color: string;
  group: "Spirit" | "Body" | "Mind";
  /** Why it matters, in one line, with a verse to stand on. */
  why: string;
}

export const HABITS: HabitDef[] = [
  { id: "prayer", label: "Prayer", icon: "fa-hands-praying", color: "#6383ff", group: "Spirit", why: "Pray without ceasing — 1 Thess 5:17" },
  { id: "scripture", label: "Scripture", icon: "fa-book-bible", color: "#8b5cf6", group: "Spirit", why: "Your word is a lamp to my feet — Ps 119:105" },
  { id: "worship", label: "Worship", icon: "fa-music", color: "#ec4899", group: "Spirit", why: "Sing to the Lord a new song — Ps 96:1" },
  { id: "fasting", label: "Fasting", icon: "fa-utensils", color: "#f59e0b", group: "Spirit", why: "When you fast… your Father will reward you — Matt 6:17–18" },
  { id: "purity", label: "Purity", icon: "fa-shield-heart", color: "#14b8a6", group: "Spirit", why: "Blessed are the pure in heart — Matt 5:8" },
  { id: "gratitude", label: "Gratitude", icon: "fa-heart", color: "#f43f5e", group: "Spirit", why: "In everything give thanks — 1 Thess 5:18" },
  { id: "exercise", label: "Exercise", icon: "fa-person-running", color: "#22c55e", group: "Body", why: "Your body is a temple of the Holy Spirit — 1 Cor 6:19" },
  { id: "sleep", label: "Slept 7h+", icon: "fa-moon", color: "#0ea5e9", group: "Body", why: "He gives to His beloved sleep — Ps 127:2" },
  { id: "water", label: "Water & food", icon: "fa-glass-water", color: "#06b6d4", group: "Body", why: "Whether you eat or drink, do all to the glory of God — 1 Cor 10:31" },
  { id: "study", label: "Deep study", icon: "fa-graduation-cap", color: "#a855f7", group: "Mind", why: "Study to show yourself approved — 2 Tim 2:15" },
  { id: "noscroll", label: "No doomscroll", icon: "fa-mobile-screen", color: "#64748b", group: "Mind", why: "Redeeming the time — Eph 5:16" },
  { id: "kindness", label: "Act of kindness", icon: "fa-hand-holding-heart", color: "#10b981", group: "Mind", why: "Be kind to one another — Eph 4:32" },
];

export const HABIT_BY_ID: Record<string, HabitDef> = Object.fromEntries(HABITS.map((h) => [h.id, h]));

export const DEFAULT_HABITS = ["prayer", "scripture", "worship", "purity", "exercise", "sleep"];
