"use client";

import { useState, useEffect, useCallback } from "react";
import { localList, create as dbCreate, update as dbUpdate, remove as dbRemove } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";

import {
  weekKey, weekLabel, normalizeGoal, momentum, momentumLabel,
  isAchieved, achieveGoal, reopenGoal, weeksMovedTotal,
  GOAL_TYPES, GOAL_TYPE_LABELS,
  type Goal, type GoalPlain, type GoalType, type GoalStatus,
} from "@/lib/goals";
import { useSaveFlash } from "@/lib/useSaveFlash";

const STATUS_COLOR: Record<GoalStatus, string> = {
  on_track: "#34c759",
  at_risk: "#ff9500",
  behind: "#ff3b30",
};

function daysLeftLabel(deadline: string): string {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const d = new Date(deadline); d.setHours(0, 0, 0, 0);
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  if (Number.isNaN(diff)) return "";
  if (diff === 0) return "Due today";
  if (diff > 0) return `${diff} day${diff === 1 ? "" : "s"} left`;
  return `${-diff} day${diff === -1 ? "" : "s"} overdue`;
}

/** Strip the row id back off, leaving the stored payload. */
function plainOfGoal(g: Goal): GoalPlain {
  return {
    title: g.title, type: g.type, progress: g.progress, status: g.status,
    deadline: g.deadline, weekly: g.weekly, weeklyHistory: g.weeklyHistory,
    achievedAt: g.achievedAt,
  };
}

export default function GoalsClient() {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState<GoalType>("monthly");
  const [newDeadline, setNewDeadline] = useState("");
  const [saving, setSaving] = useState(false);
  const goalFlash = useSaveFlash();
  const [moveDraft, setMoveDraft] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    await ensurePulled("goals");
    const rows = await localList<{ id: string; encrypted_data: string; created_at?: string }>("goals");
    const current = weekKey();
    const parsed: Goal[] = [];
    const toPersist: Goal[] = [];

    for (const row of [...rows].sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""))) {
      try {
        const raw = JSON.parse(row.encrypted_data) as GoalPlain;
        // Last week's move belongs in history now, not in `weekly`.
        const { goal: normalized, changed } = normalizeGoal(raw, current);
        const goal: Goal = { ...normalized, id: row.id };
        parsed.push(goal);
        if (changed) toPersist.push(goal);
      } catch {
        parsed.push({ id: row.id, title: "[corrupt]", type: "yearly", progress: 0, status: "behind" });
      }
    }

    setGoals(parsed);
    setLoading(false);

    // Write back any week rollovers so history survives the next reload.
    for (const g of toPersist) {
      await dbUpdate("goals", g.id, { encrypted_data: JSON.stringify(plainOfGoal(g)) });
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["goals"], load);

  const plainOf = plainOfGoal;

  async function handleAddGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setSaving(true);
    try {
      const plain: GoalPlain = { title: newTitle.trim(), type: newType, progress: 0, status: "on_track", deadline: newDeadline || undefined };
      const created = await dbCreate("goals", { encrypted_data: JSON.stringify(plain) });
      setGoals((prev) => [...prev, { id: created.id, ...plain }]);
      setNewTitle("");
      setNewDeadline("");
      goalFlash.flash();
    } catch (err) {
      alert(`Could not add goal: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  }

  async function persistGoal(goal: Goal) {
    await dbUpdate("goals", goal.id, { encrypted_data: JSON.stringify(plainOf(goal)) });
  }

  function updateLocal(id: string, partial: Partial<Goal>) {
    setGoals((prev) => prev.map((g) => (g.id === id ? { ...g, ...partial } : g)));
  }

  /** Set (or clear) the one thing that moves this goal this week. */
  async function setWeeklyMove(goal: Goal, text: string) {
    const current = weekKey();
    const weekly = text.trim()
      ? { week: current, text: text.trim(), done: goal.weekly?.week === current ? goal.weekly.done : false }
      : undefined;
    updateLocal(goal.id, { weekly });
    await persistGoal({ ...goal, weekly });
  }

  async function toggleWeeklyDone(goal: Goal) {
    if (!goal.weekly) return;
    const weekly = { ...goal.weekly, done: !goal.weekly.done };
    updateLocal(goal.id, { weekly });
    await persistGoal({ ...goal, weekly });
  }

  /** Met. Off the board, out of the nudges, history kept. */
  async function markMet(goal: Goal) {
    const next = achieveGoal(goal);
    updateLocal(goal.id, { weekly: next.weekly, weeklyHistory: next.weeklyHistory, achievedAt: next.achievedAt });
    await persistGoal(next);
  }

  async function reopen(goal: Goal) {
    const next = reopenGoal(goal);
    updateLocal(goal.id, { achievedAt: undefined });
    await persistGoal(next);
  }

  async function handleDelete(id: string) {
    setGoals((g) => g.filter((x) => x.id !== id)); // optimistic
    await dbRemove("goals", id);
  }

  // Met goals leave the board but keep their history; only deletion loses that.
  const active = goals.filter((g) => !isAchieved(g));
  const met = goals
    .filter(isAchieved)
    .sort((a, b) => (b.achievedAt ?? "").localeCompare(a.achievedAt ?? ""));

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Goals</h1>
        <p className="admin-page-sub">Track your long-term objectives and key results</p>
      </div>

      <div className="glass-card" style={{ padding: "2rem", marginBottom: "2rem" }}>
        <h3 style={{ marginBottom: "1.5rem" }}><i className="fas fa-plus" style={{ color: "var(--primary)", marginRight: "0.5rem" }} /> Add New Goal</h3>
        <form onSubmit={handleAddGoal} style={{ display: "flex", gap: "1rem", flexWrap: "wrap" }}>
          <input
            type="text"
            className="form-control"
            placeholder="e.g., Save ₵10k for emergency fund"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            style={{ flex: 1, minWidth: "min(250px, 100%)" }}
            required
          />
          <select className="form-control" style={{ width: "150px" }} value={newType} onChange={(e) => setNewType(e.target.value as GoalType)}>
            {GOAL_TYPES.map((t) => (
              <option key={t} value={t}>{GOAL_TYPE_LABELS[t]}</option>
            ))}
          </select>
          <input type="date" className="form-control" style={{ width: "170px" }} value={newDeadline} onChange={(e) => setNewDeadline(e.target.value)} title="Deadline (optional)" />
          <button type="submit" className="btn btn-primary" disabled={saving || goalFlash.saved}>
            {saving
              ? <i className="fas fa-circle-notch fa-spin" />
              : goalFlash.saved ? <><i className="fas fa-check" style={{ marginRight: "0.35rem" }} />Saved</>
              : "Add Goal"}
          </button>
        </form>
      </div>

      {loading ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(300px, 100%), 1fr))", gap: "1.5rem" }}>
          {Array.from({ length: 3 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 170, borderRadius: 22 }} />)}
        </div>
      ) : goals.length === 0 ? (
        <div className="glass-card" style={{ padding: "3rem", textAlign: "center", color: "var(--lg-muted)" }}>
          No goals yet. Add your first objective above.
        </div>
      ) : active.length === 0 ? (
        <div className="glass-card" style={{ padding: "3rem", textAlign: "center", color: "var(--lg-muted)" }}>
          Nothing live — every goal on the board has been met. Add the next one above.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(300px, 100%), 1fr))", gap: "1.5rem" }}>
          {active.map((goal) => (
            <div key={goal.id} className="glass-card" style={{ padding: "1.5rem", position: "relative" }}>
              <div style={{ position: "absolute", top: "1rem", right: "1rem", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <select
                  value={goal.status}
                  onChange={(e) => { const status = e.target.value as GoalStatus; updateLocal(goal.id, { status }); persistGoal({ ...goal, status }); }}
                  style={{ fontSize: "0.7rem", fontWeight: 700, textTransform: "uppercase", border: "none", background: `${STATUS_COLOR[goal.status]}20`, color: STATUS_COLOR[goal.status], borderRadius: "100px", padding: "0.25rem 0.6rem", cursor: "pointer", appearance: "none" }}
                >
                  <option value="on_track">On Track</option>
                  <option value="at_risk">At Risk</option>
                  <option value="behind">Behind</option>
                </select>
                <button onClick={() => markMet(goal)} aria-label="Mark goal as met" title="Mark as met" style={{ background: "none", border: "none", color: "#34c759", cursor: "pointer", padding: "0.25rem" }}>
                  <i className="fas fa-circle-check" />
                </button>
                <button onClick={() => handleDelete(goal.id)} aria-label="Delete goal" title="Delete goal" style={{ background: "none", border: "none", color: "var(--lg-muted)", cursor: "pointer", padding: "0.25rem" }}>
                  <i className="fas fa-trash-can" />
                </button>
              </div>

              <div style={{ fontSize: "0.75rem", color: "var(--a-muted)", textTransform: "uppercase", fontWeight: 700, marginBottom: "0.5rem" }}>{goal.type}</div>
              <h3 style={{ fontSize: "1.1rem", marginBottom: "0.75rem", paddingRight: "9rem" }}>{goal.title}</h3>

              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1.25rem", fontSize: "0.8rem", color: "var(--a-muted)", flexWrap: "wrap" }}>
                <i className="fas fa-flag-checkered" />
                <input
                  type="date"
                  className="form-control"
                  style={{ width: "auto", padding: "0.3rem 0.5rem", fontSize: "0.8rem" }}
                  value={goal.deadline ?? ""}
                  onChange={(e) => { const deadline = e.target.value || undefined; updateLocal(goal.id, { deadline }); persistGoal({ ...goal, deadline }); }}
                  aria-label="Goal deadline"
                />
                {goal.deadline && <span style={{ fontWeight: 600, color: daysLeftLabel(goal.deadline).includes("overdue") ? "#ff3b30" : "var(--a-text)" }}>{daysLeftLabel(goal.deadline)}</span>}
              </div>

              {/* This week's move — the bridge from goal to day */}
              {(() => {
                const m = momentum(goal);
                const label = momentumLabel(m);
                const current = weekKey();
                const draft = moveDraft[goal.id] ?? goal.weekly?.text ?? "";
                return (
                  <div className={`goal-week goal-week-${label.tone}`}>
                    <div className="goal-week-head">
                      <span className="goal-week-title">
                        <i className="fas fa-bolt" /> This week · {weekLabel(current)}
                      </span>
                      <span className="goal-week-momentum">{label.text}</span>
                    </div>

                    {m.hasMoveThisWeek ? (
                      <div className="goal-week-move">
                        <button
                          type="button"
                          className="goal-week-check"
                          onClick={() => toggleWeeklyDone(goal)}
                          aria-label={m.doneThisWeek ? "Mark as not done" : "Mark as done"}
                        >
                          <i className={m.doneThisWeek ? "fas fa-square-check" : "far fa-square"} />
                        </button>
                        <span className={m.doneThisWeek ? "goal-week-text goal-week-done" : "goal-week-text"}>
                          {goal.weekly?.text}
                        </span>
                        <button
                          type="button"
                          className="goal-week-clear"
                          onClick={() => { setMoveDraft((d) => ({ ...d, [goal.id]: "" })); setWeeklyMove(goal, ""); }}
                          aria-label="Clear this week's move"
                          title="Clear"
                        >
                          <i className="fas fa-xmark" />
                        </button>
                      </div>
                    ) : (
                      <form
                        className="goal-week-form"
                        onSubmit={(e) => { e.preventDefault(); setWeeklyMove(goal, draft); }}
                      >
                        <input
                          className="form-control"
                          placeholder="One thing that moves this, this week…"
                          value={draft}
                          onChange={(e) => setMoveDraft((d) => ({ ...d, [goal.id]: e.target.value }))}
                        />
                        <button type="submit" className="btn btn-primary" disabled={!draft.trim()}>Set</button>
                      </form>
                    )}
                  </div>
                );
              })()}

              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.5rem", fontSize: "0.85rem", color: "var(--a-muted)" }}>
                <span>Progress <span style={{ fontSize: "0.72rem", opacity: 0.75 }}>(self-reported)</span></span>
                <span style={{ fontWeight: 600, color: "var(--a-text)" }}>{goal.progress}%</span>
              </div>
              <div className="progress-bar-wrap" style={{ height: "8px", marginBottom: "0.75rem" }}>
                <div className="progress-bar-fill" style={{ width: `${goal.progress}%`, background: STATUS_COLOR[goal.status] }} />
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={goal.progress}
                onChange={(e) => updateLocal(goal.id, { progress: Number(e.target.value) })}
                onPointerUp={() => persistGoal(goals.find((g) => g.id === goal.id)!)}
                onBlur={() => persistGoal(goals.find((g) => g.id === goal.id)!)}
                style={{ width: "100%", accentColor: STATUS_COLOR[goal.status] }}
                aria-label="Goal progress"
              />
            </div>
          ))}
        </div>
      )}

      {met.length > 0 && (
        <div className="glass-card goals-met">
          <h3>
            <i className="fas fa-trophy" /> Met · {met.length}
          </h3>
          <p className="goals-met-sub">
            Off the board and out of the nudges. Their weekly history is kept — deleting is what loses it.
          </p>
          {met.map((goal) => {
            const weeks = weeksMovedTotal(goal);
            return (
              <div key={goal.id} className="goals-met-row">
                <i className="fas fa-circle-check" />
                <div className="goals-met-body">
                  <div className="goals-met-title">{goal.title}</div>
                  <div className="goals-met-detail">
                    {GOAL_TYPE_LABELS[goal.type]} · met {goal.achievedAt}
                    {weeks > 0 && ` · moved in ${weeks} week${weeks === 1 ? "" : "s"}`}
                  </div>
                </div>
                <button onClick={() => reopen(goal)} title="Put back on the board" aria-label="Reopen goal">
                  <i className="fas fa-rotate-left" />
                </button>
                <button onClick={() => handleDelete(goal.id)} title="Delete goal" aria-label="Delete goal">
                  <i className="fas fa-trash-can" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
