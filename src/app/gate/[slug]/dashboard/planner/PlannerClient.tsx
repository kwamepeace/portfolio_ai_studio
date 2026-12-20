"use client";

import { useState, useEffect, useCallback, DragEvent } from "react";
import { localList, create as dbCreate, update as dbUpdate } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import type { TaskRow, TaskPlain } from "@/lib/types/finance";
import { weekKey, weekLabel, normalizeGoal, isAchieved, type Goal, type GoalPlain } from "@/lib/goals";
import { usePathname } from "next/navigation";

type TaskStatus = "todo" | "in_progress" | "done";
type Task = TaskPlain["tasks"][number];

const today = new Date().toISOString().split("T")[0];

export default function PlannerClient() {
  const [date, setDate] = useState(today);
  const [taskRow, setTaskRow] = useState<TaskRow | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [newTask, setNewTask] = useState("");
  const [saving, setSaving] = useState(false);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<TaskStatus | null>(null);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const pathname = usePathname();
  const gateBase = pathname?.split("/dashboard")[0] ?? "";

  const load = useCallback(async (d: string) => {
    setLoading(true);
    await ensurePulled("tasks");
    const rows = await localList<TaskRow>("tasks");
    const data = rows.find((r) => r.date === d) ?? null;
    if (!data) {
      setTaskRow(null);
      setTasks([]);
      setLoading(false);
      return;
    }
    try {
      const row = data as TaskRow;
      const plain = JSON.parse(row.encrypted_data) as TaskPlain;
      
      // Migrate old tasks to new status field
      const migratedTasks = plain.tasks.map(t => ({
        ...t,
        status: (t.status || (t.done ? "done" : "todo")) as TaskStatus
      }));
      
      setTaskRow(row);
      setTasks(migratedTasks);
    } catch {
      setTasks([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load(date);
  }, [load, date]);
  useSyncedRefresh(["tasks"], () => load(date));

  /** This week's goal moves, pinned above the day's tasks. */
  const loadGoals = useCallback(async () => {
    await ensurePulled("goals");
    const rows = await localList<{ id: string; encrypted_data: string }>("goals");
    const current = weekKey();
    const out: Goal[] = [];
    for (const row of rows) {
      try {
        const raw = JSON.parse(row.encrypted_data) as GoalPlain;
        if (isAchieved(raw)) continue;   // met goals are off the board
        const { goal } = normalizeGoal(raw, current);
        out.push({ ...goal, id: row.id });
      } catch { /* skip */ }
    }
    setGoals(out);
  }, []);

  useEffect(() => { loadGoals(); }, [loadGoals]);
  useSyncedRefresh(["goals"], loadGoals);

  /** Tick a goal's weekly move off from here — it writes back to the goal. */
  async function toggleGoalMove(goal: Goal) {
    if (!goal.weekly) return;
    const weekly = { ...goal.weekly, done: !goal.weekly.done };
    setGoals((prev) => prev.map((g) => (g.id === goal.id ? { ...g, weekly } : g)));
    await dbUpdate("goals", goal.id, {
      encrypted_data: JSON.stringify({
        title: goal.title, type: goal.type, progress: goal.progress, status: goal.status,
        deadline: goal.deadline, weekly, weeklyHistory: goal.weeklyHistory,
      } satisfies GoalPlain),
    });
  }

  async function saveTasks(updated: Task[]) {
    setSaving(true);
    const plain: TaskPlain = { tasks: updated };

    if (taskRow) {
      await dbUpdate("tasks", taskRow.id, { encrypted_data: JSON.stringify(plain) });
    } else {
      const created = await dbCreate("tasks", { date, encrypted_data: JSON.stringify(plain) });
      setTaskRow(created as unknown as TaskRow);
    }
    setSaving(false);
  }

  async function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!newTask.trim()) return;
    const updated: Task[] = [...tasks, { id: crypto.randomUUID(), text: newTask.trim(), done: false, status: "todo" }];
    setTasks(updated);
    setNewTask("");
    await saveTasks(updated);
  }

  async function deleteTask(id: string) {
    const updated = tasks.filter((t) => t.id !== id);
    setTasks(updated);
    await saveTasks(updated);
  }

  async function moveTask(id: string, newStatus: TaskStatus) {
    const updated = tasks.map(t => t.id === id ? { ...t, status: newStatus, done: newStatus === "done" } : t);
    setTasks(updated);
    await saveTasks(updated);
  }

  // --- Drag and Drop Handlers ---
  const handleDragStart = (e: DragEvent<HTMLDivElement>, id: string) => {
    setDraggedTaskId(id);
    e.dataTransfer.effectAllowed = "move";
    // Slightly delay hiding the dragged element so clone appears
    setTimeout(() => {
      const el = document.getElementById(`task-${id}`);
      if (el) el.style.opacity = "0.35";
    }, 0);
  };

  const handleDragEnd = (_e: DragEvent<HTMLDivElement>, id: string) => {
    setDraggedTaskId(null);
    const el = document.getElementById(`task-${id}`);
    if (el) el.style.opacity = "1";
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>, status: TaskStatus) => {
    e.preventDefault();
    setDragOverCol(status);
    e.dataTransfer.dropEffect = "move";
  };

  const handleDragLeave = () => {
    setDragOverCol(null);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>, status: TaskStatus) => {
    e.preventDefault();
    setDragOverCol(null);
    if (draggedTaskId) {
      moveTask(draggedTaskId, status);
    }
  };

  // Activity Ring calculations
  const doneCount = tasks.filter((t) => t.status === "done").length;
  const pct = tasks.length > 0 ? (doneCount / tasks.length) * 100 : 0;
  const radius = 18;
  const stroke = 3.5;
  const normalizedRadius = radius - stroke * 2;
  const circumference = normalizedRadius * 2 * Math.PI;
  const strokeDashoffset = circumference - (pct / 100) * circumference;

  // Calendar display calculations
  const parsedDate = new Date(date);
  const monthStr = parsedDate.toLocaleDateString("en-US", { month: "short" }).toUpperCase();
  const dayStr = parsedDate.toLocaleDateString("en-US", { day: "numeric" });
  const weekdayStr = parsedDate.toLocaleDateString("en-US", { weekday: "long" });

  const renderColumn = (status: TaskStatus, title: string, color: string, bg: string, icon: string) => {
    const colTasks = tasks.filter(t => t.status === status);
    const isDragOver = dragOverCol === status;
    
    return (
      <div 
        className="kanban-column glass-card"
        onDragOver={(e) => handleDragOver(e, status)}
        onDragLeave={handleDragLeave}
        onDrop={(e) => handleDrop(e, status)}
        style={{ 
          padding: "1.5rem", 
          minHeight: "440px", 
          display: "flex", 
          flexDirection: "column", 
          flex: 1, 
          minWidth: "min(280px, 100%)",
          border: isDragOver ? `1.5px solid ${color}` : "1px solid var(--a-border)",
          boxShadow: isDragOver ? `0 0 20px ${color}25` : "none",
          transition: "all 0.4s cubic-bezier(0.16, 1, 0.3, 1)",
          background: "rgba(255, 255, 255, 0.015)"
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" }}>
          <h3 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.6rem", color: "#fff", letterSpacing: "-0.01em" }}>
            <div style={{ width: "26px", height: "26px", borderRadius: "8px", display: "flex", alignItems: "center", justifyContent: "center", background: bg, color }}>
              <i className={icon} style={{ fontSize: "0.8rem" }} />
            </div>
            {title}
          </h3>
          <span style={{ fontSize: "0.75rem", fontWeight: 700, color: "var(--a-muted)", background: "rgba(255, 255, 255, 0.04)", border: "1px solid var(--a-border)", padding: "0.2rem 0.6rem", borderRadius: "10px" }}>
            {colTasks.length}
          </span>
        </div>

        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {colTasks.map(task => (
            <div
              key={task.id}
              id={`task-${task.id}`}
              draggable
              onDragStart={(e) => handleDragStart(e, task.id)}
              onDragEnd={(e) => handleDragEnd(e, task.id)}
              style={{
                background: "rgba(255, 255, 255, 0.025)",
                border: "1px solid var(--a-border)",
                padding: "1rem 1.1rem",
                borderRadius: "14px",
                cursor: "grab",
                boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
                display: "flex",
                flexDirection: "column",
                gap: "0.5rem",
                transition: "all 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
                position: "relative"
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = "translateY(-3px)";
                e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.15)";
                e.currentTarget.style.boxShadow = "0 8px 20px rgba(0,0,0,0.3)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = "translateY(0)";
                e.currentTarget.style.borderColor = "var(--a-border)";
                e.currentTarget.style.boxShadow = "0 4px 12px rgba(0,0,0,0.15)";
              }}
            >
              {/* Apple Notes active border highlight */}
              <div style={{ position: "absolute", left: 0, top: "25%", bottom: "25%", width: "3px", borderRadius: "0 3px 3px 0", background: color }} />

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flex: 1 }}>
                  {/* Circle Checkbox Trigger */}
                  <button 
                    onClick={() => moveTask(task.id, task.status === "done" ? "todo" : "done")} 
                    style={{ background: "none", border: "none", cursor: "pointer", color: task.status === "done" ? "#30d158" : "rgba(255,255,255,0.2)", display: "flex", alignItems: "center", padding: 0 }}
                  >
                    <i className={task.status === "done" ? "fas fa-check-circle" : "far fa-circle"} style={{ fontSize: "1rem" }} />
                  </button>
                  <span style={{ 
                    fontSize: "0.88rem", 
                    color: task.status === "done" ? "var(--a-muted)" : "var(--a-text)", 
                    textDecoration: task.status === "done" ? "line-through" : "none", 
                    lineHeight: 1.4,
                    fontWeight: 500
                  }}>
                    {task.text}
                  </span>
                </div>
                <button onClick={() => deleteTask(task.id)} style={{ color: "rgba(255, 255, 255, 0.15)", background: "none", border: "none", cursor: "pointer", padding: "0.25rem", transition: "color 0.2s" }} onMouseEnter={(e) => e.currentTarget.style.color = "var(--a-danger)"} onMouseLeave={(e) => e.currentTarget.style.color = "rgba(255,255,255,0.15)"}>
                  <i className="fas fa-trash-can" style={{ fontSize: "0.8rem" }} />
                </button>
              </div>
            </div>
          ))}
          {colTasks.length === 0 && (
            <div style={{ border: "1.5px dashed var(--a-border)", borderRadius: "14px", padding: "2.25rem 1.5rem", textAlign: "center", color: "var(--a-muted)", fontSize: "0.8rem", fontWeight: 500 }}>
              Drop tasks here
            </div>
          )}
        </div>
      </div>
    );
  };

  // Mobile: render all tasks in a single list with status pill buttons
  const PLANNER_STATUSES: { status: TaskStatus; label: string; color: string; icon: string }[] = [
    { status: "todo", label: "To Do", color: "#ff9f0a", icon: "fas fa-circle" },
    { status: "in_progress", label: "Doing", color: "#5e5ce6", icon: "fas fa-spinner" },
    { status: "done", label: "Done", color: "#30d158", icon: "fas fa-check" },
  ];

  const renderMobileTaskList = () => {
    return (
      <div className="planner-mobile-list">
        {PLANNER_STATUSES.map(({ status, label, color }) => {
          const colTasks = tasks.filter(t => t.status === status);
          return (
            <div key={status} className="planner-mobile-section">
              <div className="planner-mobile-section-head">
                <span className="planner-mobile-section-dot" style={{ background: color }} />
                <span className="planner-mobile-section-title">{label}</span>
                <span className="planner-mobile-section-count">{colTasks.length}</span>
              </div>
              <div className="planner-mobile-section-body">
                {colTasks.map(task => {
                  const isExpanded = expandedTaskId === task.id;
                  return (
                    <div key={task.id} className={`planner-mobile-task ${isExpanded ? "expanded" : ""}`}>
                      <div
                        className="planner-mobile-task-row"
                        onClick={() => setExpandedTaskId(isExpanded ? null : task.id)}
                      >
                        <button
                          onClick={(e) => { e.stopPropagation(); moveTask(task.id, task.status === "done" ? "todo" : "done"); }}
                          className="planner-mobile-check"
                          style={{ color: task.status === "done" ? "#30d158" : "rgba(255,255,255,0.2)" }}
                        >
                          <i className={task.status === "done" ? "fas fa-check-circle" : "far fa-circle"} />
                        </button>
                        <span className={`planner-mobile-task-text ${task.status === "done" ? "done" : ""}`}>
                          {task.text}
                        </span>
                        <button onClick={(e) => { e.stopPropagation(); deleteTask(task.id); }} className="planner-mobile-delete">
                          <i className="fas fa-trash-can" />
                        </button>
                      </div>
                      {isExpanded && (
                        <div className="planner-mobile-actions">
                          {PLANNER_STATUSES.map(s => (
                            <button
                              key={s.status}
                              className={`planner-mobile-status-btn ${task.status === s.status ? "active" : ""}`}
                              style={task.status === s.status ? { background: s.color, borderColor: s.color, color: "#fff" } : {}}
                              onClick={() => { moveTask(task.id, s.status); setExpandedTaskId(null); }}
                            >
                              <i className={s.icon} style={{ fontSize: "0.7rem" }} />
                              <span>{s.label}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {colTasks.length === 0 && (
                  <div className="planner-mobile-empty">No tasks</div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="admin-page">
      <div className="admin-page-header" style={{ marginBottom: "1.5rem" }}>
        <h1 className="lg-large-title">Planner</h1>
        <p className="admin-page-sub">Organize your priorities with macOS calendar integration</p>
      </div>

      {/* Goal moves for this week — what today is supposed to be in service of */}
      {goals.length > 0 && (
        <div className="glass-card planner-goals">
          <div className="planner-goals-head">
            <h3>
              <i className="fas fa-bolt" style={{ color: "var(--a-primary)", marginRight: "0.5rem" }} />
              Goal moves · {weekLabel(weekKey())}
            </h3>
            <a href={`${gateBase}/dashboard/goals`}>Manage goals →</a>
          </div>
          {(() => {
            const current = weekKey();
            const withMoves = goals.filter((g) => g.weekly?.week === current && g.weekly.text.trim());
            if (withMoves.length === 0) {
              return (
                <p className="planner-goal-empty">
                  No goal has a move set for this week. A goal that isn&apos;t visible in your week is
                  just a deadline — <a href={`${gateBase}/dashboard/goals`} style={{ color: "var(--a-primary)" }}>set one</a>.
                </p>
              );
            }
            return withMoves.map((g) => (
              <div key={g.id} className="planner-goal-row">
                <button
                  onClick={() => toggleGoalMove(g)}
                  aria-label={g.weekly?.done ? "Mark as not done" : "Mark as done"}
                >
                  <i className={g.weekly?.done ? "fas fa-check-circle" : "far fa-circle"} />
                </button>
                <div>
                  <div className={g.weekly?.done ? "planner-goal-move done" : "planner-goal-move"}>
                    {g.weekly?.text}
                  </div>
                  <div className="planner-goal-parent">{g.title}</div>
                </div>
              </div>
            ));
          })()}
        </div>
      )}

      <div style={{ display: "flex", gap: "1rem", alignItems: "center", marginBottom: "2rem", flexWrap: "wrap", justifyContent: "space-between" }}>
        
        {/* iOS Reminders Capsule task bar form */}
        <form onSubmit={addTask} style={{ display: "flex", gap: "0.5rem", flex: 1, minWidth: "min(300px, 100%)", maxWidth: "600px", background: "var(--lg-fill)", border: "1px solid var(--lg-hairline)", padding: "4px", borderRadius: "100px", boxShadow: "inset 0 1px 2px rgba(0,0,0,0.06)" }}>
          <input
            className="form-control"
            placeholder="Add a reminder..."
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            style={{
              background: "transparent",
              border: "none",
              boxShadow: "none",
              padding: "0.6rem 1.25rem",
              fontSize: "0.9rem",
              borderRadius: "100px"
            }}
          />
          <button type="submit" style={{ width: "36px", height: "36px", border: "none", borderRadius: "50%", background: "var(--a-primary)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0, transition: "transform 0.2s" }} onMouseEnter={(e) => e.currentTarget.style.transform = "scale(1.05)"} onMouseLeave={(e) => e.currentTarget.style.transform = "scale(1)"}>
            <i className="fas fa-plus" />
          </button>
        </form>

        <div style={{ display: "flex", alignItems: "center", gap: "1.25rem", flexWrap: "wrap" }}>
          <input type="date" className="form-control" style={{ width: "150px", borderRadius: "12px", padding: "0.5rem 0.8rem", fontSize: "0.85rem" }} value={date} onChange={(e) => setDate(e.target.value)} />
          
          {/* iOS Activity Ring stats widget */}
          {tasks.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", background: "rgba(255,255,255,0.03)", border: "1px solid var(--a-border)", padding: "0.4rem 0.9rem", borderRadius: "12px" }}>
              <svg height={radius * 2} width={radius * 2} style={{ transform: "rotate(-90deg)", flexShrink: 0 }}>
                <circle
                  stroke="rgba(255, 255, 255, 0.05)"
                  fill="transparent"
                  strokeWidth={stroke}
                  r={normalizedRadius}
                  cx={radius}
                  cy={radius}
                />
                <circle
                  stroke={pct === 100 ? "#30d158" : "var(--a-primary)"}
                  fill="transparent"
                  strokeWidth={stroke}
                  strokeDasharray={circumference + " " + circumference}
                  style={{ strokeDashoffset, transition: "stroke-dashoffset 0.6s cubic-bezier(0.16, 1, 0.3, 1)" }}
                  r={normalizedRadius}
                  cx={radius}
                  cy={radius}
                  strokeLinecap="round"
                />
              </svg>
              <span style={{ fontSize: "0.82rem", color: "var(--a-text)", fontWeight: 700 }}>
                {doneCount}/{tasks.length} Done
              </span>
            </div>
          )}
          {saving && <i className="fas fa-circle-notch fa-spin" style={{ color: "var(--a-primary)", fontSize: "1.1rem" }} />}
        </div>
      </div>

      {loading ? (
        <div style={{ display: "flex", gap: "1.25rem" }}>
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="skeleton glass-card" style={{ height: "440px", flex: 1, borderRadius: "24px" }} />
          ))}
        </div>
      ) : (
        <div style={{ display: "flex", gap: "1.5rem", alignItems: "flex-start", flexWrap: "wrap" }}>
          {/* macOS Calendar Widget Panel */}
          <div className="glass-card" style={{ flex: "1 1 300px", maxWidth: "350px", padding: "1.75rem", minHeight: "440px", display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", gap: "1rem", alignItems: "center", marginBottom: "1.75rem", borderBottom: "1px solid var(--a-border)", paddingBottom: "1rem" }}>
              {/* macOS Red/White Badge Icon */}
              <div style={{
                width: "52px",
                height: "52px",
                borderRadius: "12px",
                background: "#ffffff",
                border: "1px solid rgba(0,0,0,0.15)",
                boxShadow: "0 6px 14px rgba(0,0,0,0.3)",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0
              }}>
                <div style={{
                  width: "100%",
                  background: "#ff3b30",
                  color: "#ffffff",
                  fontSize: "0.6rem",
                  fontWeight: 900,
                  textAlign: "center",
                  padding: "1.5px 0",
                  letterSpacing: "0.5px"
                }}>{monthStr}</div>
                <div style={{
                  color: "#1c1c1e",
                  fontSize: "1.4rem",
                  fontWeight: 900,
                  fontFamily: "var(--font-display)",
                  lineHeight: 1.1,
                  paddingBottom: "1.5px"
                }}>{dayStr}</div>
              </div>

              <div>
                <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700, color: "#fff", letterSpacing: "-0.01em" }}>Schedule</h3>
                <span style={{ fontSize: "0.78rem", color: "var(--a-muted)", fontWeight: 600 }}>{weekdayStr}</span>
              </div>
            </div>
            
            <div style={{ display: "flex", flexDirection: "column", gap: "1rem", position: "relative", flex: 1 }}>
              {/* Timeline guide track */}
              <div style={{ position: "absolute", left: "44px", top: "10px", bottom: "10px", width: "2px", background: "var(--a-border)", zIndex: 0 }} />
              
              {[
                { time: "09:00", title: "Deep Work: Project Alpha", type: "Focus", color: "#bf5af2", bg: "rgba(191,90,242,0.1)" },
                { time: "11:30", title: "Team Sync (Google Meet)", type: "Meeting", color: "#0a84ff", bg: "rgba(10,132,255,0.1)" },
                { time: "13:00", title: "Lunch Break", type: "Break", color: "#ff9f0a", bg: "rgba(255,159,10,0.1)" },
                { time: "14:00", title: "Admin & Emails", type: "Task", color: "#30d158", bg: "rgba(48,209,88,0.1)" },
                { time: "16:30", title: "Review Pull Requests", type: "Focus", color: "#bf5af2", bg: "rgba(191,90,242,0.1)" },
              ].map((event, i) => (
                <div key={i} style={{ display: "flex", gap: "0.85rem", position: "relative", zIndex: 1 }}>
                  <div style={{ width: "35px", fontSize: "0.72rem", fontWeight: 700, color: "var(--a-muted)", paddingTop: "0.45rem", textAlign: "right" }}>
                    {event.time}
                  </div>
                  
                  {/* macOS Time-block Glass Pane */}
                  <div style={{ 
                    flex: 1, 
                    background: "rgba(255, 255, 255, 0.015)", 
                    border: "1px solid var(--a-border)", 
                    borderRadius: "10px", 
                    padding: "0.65rem 0.85rem", 
                    boxShadow: "var(--a-shadow-sm)",
                    position: "relative",
                    overflow: "hidden"
                  }}>
                    <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: "3px", background: event.color }} />
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.15rem" }}>
                      <span style={{ fontSize: "0.65rem", textTransform: "uppercase", fontWeight: 800, color: event.color }}>{event.type}</span>
                    </div>
                    <div style={{ fontSize: "0.85rem", color: "#f5f5f7", fontWeight: 600, letterSpacing: "-0.1px" }}>{event.title}</div>
                  </div>
                </div>
              ))}
            </div>
            
            <button className="btn btn-outline" style={{ width: "100%", marginTop: "1.75rem", fontSize: "0.82rem", padding: "0.6rem 1.2rem", borderRadius: "12px", border: "1px solid var(--a-border)" }}>
              <i className="fab fa-google" style={{ marginRight: "0.5rem" }} /> Connect Google Calendar
            </button>
          </div>

        {/* Kanban Columns — desktop only */}
          <div className="planner-desktop-columns" style={{ flex: "3 1 600px", display: "flex", gap: "1.25rem", overflowX: "auto", paddingBottom: "1rem" }}>
            {renderColumn("todo", "To Do", "#ff9f0a", "rgba(255,159,10,0.1)", "fas fa-circle")}
            {renderColumn("in_progress", "In Progress", "#5e5ce6", "rgba(94,92,230,0.1)", "fas fa-spinner")}
            {renderColumn("done", "Done", "#30d158", "rgba(48,209,88,0.1)", "fas fa-check")}
          </div>

          {/* Mobile task list with status pills */}
          <div className="planner-mobile-only">
            {renderMobileTaskList()}
          </div>
        </div>
      )}
    </div>
  );
}
