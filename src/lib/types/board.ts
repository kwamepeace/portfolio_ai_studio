// ─── Kanban / time-management board ──────────────────────────────────────────

export type BoardStatus = "backlog" | "todo" | "in_progress" | "done";
export type Priority = "low" | "medium" | "high" | "urgent";
export type Recurrence = "none" | "daily" | "weekdays" | "weekly" | "monthly";

export const BOARD_COLUMNS: { status: BoardStatus; title: string; color: string }[] = [
  { status: "backlog", title: "Backlog", color: "#8e8e93" },
  { status: "todo", title: "To Do", color: "#ff9500" },
  { status: "in_progress", title: "In Progress", color: "#0a84ff" },
  { status: "done", title: "Done", color: "#34c759" },
];

export const PRIORITY_META: Record<Priority, { label: string; color: string }> = {
  low: { label: "Low", color: "#8e8e93" },
  medium: { label: "Medium", color: "#0a84ff" },
  high: { label: "High", color: "#ff9500" },
  urgent: { label: "Urgent", color: "#ff3b30" },
};

// Payload stored (as JSON) in the board_cards.encrypted_data column.
export interface BoardCardPlain {
  title: string;
  notes?: string;
  priority: Priority;
  due_date?: string;        // ISO yyyy-mm-dd
  estimate_min?: number;    // estimated effort in minutes
  scheduled_date?: string;  // ISO yyyy-mm-dd (schedule / week view)
  scheduled_start?: string; // "HH:MM" (24h) for time-blocking
  remind_offset_min?: number; // minutes before scheduled_start to send the reminder (0 = at start)
  important?: boolean;      // Eisenhower axis
  urgent?: boolean;         // Eisenhower axis
  recurrence?: Recurrence;
  pomodoros?: number;       // completed focus sessions
  completed_at?: string | null;
}

// Hydrated card = DB columns + parsed payload.
export interface BoardCard {
  id: string;
  status: BoardStatus;
  position: number;
  created_at: string;
  updated_at?: string;
  plain: BoardCardPlain;
}

export function emptyCard(): BoardCardPlain {
  return { title: "", priority: "medium", recurrence: "none" };
}

// Eisenhower quadrant derived from the important/urgent flags.
export type Quadrant = "do" | "schedule" | "delegate" | "eliminate";
export function quadrantOf(p: BoardCardPlain): Quadrant {
  const imp = !!p.important, urg = !!p.urgent;
  if (imp && urg) return "do";
  if (imp && !urg) return "schedule";
  if (!imp && urg) return "delegate";
  return "eliminate";
}
export const QUADRANT_META: Record<Quadrant, { title: string; subtitle: string; color: string; important: boolean; urgent: boolean }> = {
  do:        { title: "Do First",  subtitle: "Urgent · Important",        color: "#ff3b30", important: true,  urgent: true },
  schedule:  { title: "Schedule",  subtitle: "Important · Not urgent",    color: "#0a84ff", important: true,  urgent: false },
  delegate:  { title: "Delegate",  subtitle: "Urgent · Not important",    color: "#ff9500", important: false, urgent: true },
  eliminate: { title: "Eliminate", subtitle: "Neither urgent nor important", color: "#8e8e93", important: false, urgent: false },
};
