"use client";

import { useState, useEffect, useCallback } from "react";
import { localList, create as dbCreate, update as dbUpdate } from "@/lib/data/repo";
import { parseRows, parsePlain } from "@/lib/data/rows";
import { ensurePulled } from "@/lib/data/sync";
import { getFxRates, toGhs } from "@/lib/fx";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import { buildWeeklyReview, isoDate, inWindow, type WeeklyReview, type ReviewInput, type CoachReview } from "@/lib/review";
import { weekLabel } from "@/lib/goals";
import { REVIEW_CADENCES, type ReviewCadence } from "@/lib/stewardship";
import type {
  TransactionRow, TransactionPlain, TaskRow, TaskPlain,
  JournalRow, JournalPlain, DebtRow, DebtPlain,
  InvestmentRow, InvestmentPlain,
} from "@/lib/types/finance";

const GHS = (n: number) => `₵${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

/** Signed delta with the right colour: for spending, less is better. */
function Delta({ value, invert, format }: { value: number | null; invert?: boolean; format?: (n: number) => string }) {
  if (value === null || value === 0) {
    return <span className="review-delta review-delta-flat">no change vs last week</span>;
  }
  const better = invert ? value < 0 : value > 0;
  const shown = format ? format(Math.abs(value)) : String(Math.abs(value));
  return (
    <span className={`review-delta ${better ? "review-delta-good" : "review-delta-bad"}`}>
      <i className={`fas fa-arrow-${value > 0 ? "up" : "down"}`} /> {shown} vs last week
    </span>
  );
}

export default function ReviewClient() {
  const [data, setData] = useState<WeeklyReview | null>(null);
  const [loading, setLoading] = useState(true);

  const [coach, setCoach] = useState<CoachReview | null>(null);
  const [coachAt, setCoachAt] = useState<string>("");
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachError, setCoachError] = useState("");

  const [cadence, setCadence] = useState<ReviewCadence>("weekly");
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [reflection, setReflection] = useState("");
  const [savingReflection, setSavingReflection] = useState(false);
  const [savedAt, setSavedAt] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    await Promise.all([
      ensurePulled("transactions"), ensurePulled("tasks"), ensurePulled("journal"),
      ensurePulled("account_balances"), ensurePulled("debts"),
      ensurePulled("investments"), ensurePulled("goals"),
    ]);

    const [txnRows, taskRows, journalRows, balRows, debtRows, invRows, goalRows] = await Promise.all([
      localList<TransactionRow>("transactions"),
      localList<TaskRow>("tasks"),
      localList<JournalRow>("journal"),
      localList<{ account: string; amount: number }>("account_balances"),
      localList<DebtRow>("debts"),
      localList<InvestmentRow>("investments"),
      localList<{ encrypted_data: string }>("goals"),
    ]);

    const balances: Record<string, number> = { momo: 0, bank: 0, cash: 0 };
    for (const b of balRows) balances[b.account] = Number(b.amount) || 0;

    let owed = 0, lent = 0;
    for (const { row, plain } of parseRows<DebtRow, DebtPlain>(debtRows)) {
      if (row.is_closed) continue;
      const remaining = (Number(plain.total_amount) || 0) - (Number(plain.paid_amount) || 0);
      if (plain.direction === "owe") owed += remaining; else lent += remaining;
    }

    const fx = await getFxRates();
    let portfolioValue = 0;
    for (const { plain } of parseRows<InvestmentRow, InvestmentPlain>(invRows)) {
      const native = (Number(plain.current_price) || 0) * (Number(plain.shares_held) || 0);
      portfolioValue += toGhs(native, plain.currency, fx);
    }

    // Met goals go in too — buildWeeklyReview splits them off as evidence rather
    // than listing them as open commitments.
    const goals: ReviewInput["goals"] = [];
    for (const { plain } of parseRows<{ encrypted_data: string }, {
      title?: string; deadline?: string; progress?: number; achievedAt?: string;
    }>(goalRows)) {
      if (!plain?.title) continue;
      goals.push({
        title: plain.title,
        deadline: plain.deadline,
        selfReportedProgressPct: Number(plain.progress) || 0,
        achievedAt: plain.achievedAt,
      });
    }

    const review = buildWeeklyReview({
      transactions: parseRows<TransactionRow, TransactionPlain>(txnRows)
        .map(({ row, plain }) => ({ date: row.date, plain })),
      tasks: parseRows<TaskRow, TaskPlain>(taskRows)
        .map(({ row, plain }) => ({ date: row.date, plain })),
      journal: parseRows<JournalRow, JournalPlain>(journalRows)
        .map(({ row, plain }) => ({ date: row.date, plain })),
      balances,
      portfolioValue,
      debts: { owed, lent },
      goals,
    });

    setData(review);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["transactions", "tasks", "journal", "account_balances", "debts", "investments", "goals"], load);

  async function generateReview() {
    if (!data) return;
    setCoachLoading(true);
    setCoachError("");
    try {
      const res = await fetch("/api/insights/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ review: data }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setCoachError(json.error || `Request failed (${res.status}).`); return; }

      setCoach(json.review as CoachReview);
      setCoachAt(json.generatedAt as string);
      // Seed the reflection with the coach's question so the loop actually closes.
      setReflection((r) => (r.trim() ? r : `${json.review.question}\n\n`));
    } catch (err) {
      setCoachError(err instanceof Error ? err.message : "Could not reach the coach.");
    } finally {
      setCoachLoading(false);
    }
  }

  /** Saved as a journal entry titled "Weekly Review" so next week's coach can
   *  check what you said you would do. */
  async function saveReflection() {
    if (!reflection.trim() || !data) return;
    setSavingReflection(true);
    try {
      const now = new Date();
      const date = isoDate(now);
      const spec = REVIEW_CADENCES.find((c) => c.id === cadence) ?? REVIEW_CADENCES[0];
      const checklistLines = spec.checklist
        .map((item, idx) => `- [${checked[`${cadence}:${idx}`] ? "x" : " "}] ${item}`)
        .join("\n");

      const quarter = Math.floor(now.getMonth() / 3) + 1;
      const title =
        cadence === "weekly"
          ? `Weekly Review — ${data.thisWeek.window.from} to ${data.thisWeek.window.to}`
          : cadence === "monthly"
            ? `Monthly Review — ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
            : cadence === "quarterly"
              ? `Quarterly Review — ${now.getFullYear()} Q${quarter}`
              : `Annual Review — ${now.getFullYear()}`;

      const parts = [reflection.trim(), `---\n${spec.label} checklist:\n${checklistLines}`];
      if (cadence === "weekly" && coach?.focus?.length) {
        parts.push(`Commitments for next week:\n${coach.focus.map((f) => `- [ ] ${f.commitment}`).join("\n")}`);
      }
      const body = parts.join("\n\n");

      const existing = await localList<JournalRow>("journal");
      const matching = cadence === "weekly"
        ? existing.find(
            (r) =>
              inWindow(r.date, data.thisWeek.window) &&
              /weekly review/i.test(parsePlain<JournalPlain>(r)?.title ?? "")
          )
        : existing.find((r) => parsePlain<JournalPlain>(r)?.title === title);

      const plain: JournalPlain = { title, body };
      if (matching) {
        await dbUpdate("journal", matching.id, { encrypted_data: JSON.stringify(plain) });
      } else {
        await dbCreate("journal", { date, encrypted_data: JSON.stringify(plain) });
      }

      setSavedAt(new Date().toLocaleTimeString());
      await load();
    } catch (err) {
      setCoachError(err instanceof Error ? err.message : "Could not save the reflection.");
    } finally {
      setSavingReflection(false);
    }
  }

  const week = data?.thisWeek;
  const activeCadence = REVIEW_CADENCES.find((c) => c.id === cadence) ?? REVIEW_CADENCES[0];
  const checkedCount = activeCadence.checklist.filter((_, idx) => checked[`${cadence}:${idx}`]).length;

  const thinWeek =
    !!week && week.transactionCount === 0 && week.tasksPlanned === 0 && week.journalEntries === 0;

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Stewardship reviews</h1>
        <p className="admin-page-sub">
          {cadence === "weekly" && week && data
            ? `${weekLabel(week.window.from)} · ${data.weekComplete ? "week closed" : `day ${data.daysElapsed} of 7`} · against the week before`
            : `${activeCadence.label} cadence (${activeCadence.duration}) · ${activeCadence.tagline}`}
        </p>
      </div>

      <div className="os-segment os-plan-tabs" role="tablist" style={{ marginBottom: "1.25rem" }}>
        {REVIEW_CADENCES.map((c) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={cadence === c.id}
            className={cadence === c.id ? "active" : ""}
            onClick={() => setCadence(c.id)}
          >
            {c.label} · {c.duration}
          </button>
        ))}
      </div>

      {/* Guided cadence checklist (Proverbs 27:23–24) */}
      <div className="glass-card os-plan-card" style={{ marginBottom: "1.5rem" }}>
        <div className="os-chart-head">
          <div>
            <h3 className="os-chart-title">
              {activeCadence.label} Review Checklist ({checkedCount}/{activeCadence.checklist.length})
            </h3>
            <p className="os-chart-sub">{activeCadence.tagline}</p>
          </div>
        </div>
        <div className="os-dec-checks">
          {activeCadence.checklist.map((item, idx) => {
            const key = `${cadence}:${idx}`;
            return (
              <label key={key} className="os-plan-check-inline">
                <input
                  type="checkbox"
                  checked={!!checked[key]}
                  onChange={(e) => setChecked((prev) => ({ ...prev, [key]: e.target.checked }))}
                />
                <span>{item}</span>
              </label>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="admin-stats-grid" style={{ marginBottom: "2rem" }}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="skeleton sk-card" style={{ minHeight: 92 }} />
          ))}
        </div>
      ) : week && data ? (
        <>
          {cadence !== "weekly" && (
            <div className="os-kpis" style={{ marginBottom: "1.5rem" }}>
              <div className="os-kpi">
                <span>Liquid cash + pots</span>
                <strong className="os-amount">{GHS(data.liquidTotal)}</strong>
              </div>
              <div className="os-kpi">
                <span>Investment portfolio</span>
                <strong className="os-amount" style={{ color: "var(--os-accent)" }}>{GHS(data.portfolioValue)}</strong>
              </div>
              <div className="os-kpi">
                <span>Active debts owed</span>
                <strong className="os-amount" style={{ color: data.debts.owed > 0 ? "var(--os-neg)" : "var(--os-pos)" }}>
                  {GHS(data.debts.owed)}
                </strong>
              </div>
              <div className="os-kpi">
                <span>Net worth</span>
                <strong className="os-amount" style={{ color: "var(--os-pos)" }}>
                  {GHS(data.liquidTotal + data.portfolioValue + data.debts.lent - data.debts.owed)}
                </strong>
              </div>
            </div>
          )}

          {cadence === "weekly" && !data.weekComplete && (
            <p className="review-partial">
              <i className="fas fa-hourglass-half" />
              This week still has {7 - data.daysElapsed} day{7 - data.daysElapsed === 1 ? "" : "s"} to
              run, so every comparison below is {data.daysElapsed} days against a full seven. Sunday is
              when it reads straight.
            </p>
          )}

          <div className="admin-stats-grid" style={{ marginBottom: "2rem" }}>
            <div className="admin-stat-card">
              <div className="stat-icon" style={{ background: "rgba(16,185,129,0.15)", color: "#10b981" }}>
                <i className="fas fa-check-double" />
              </div>
              <div>
                <div className="stat-label">Tasks Cleared</div>
                <div className="stat-value">
                  {week.tasksDone}
                  <span style={{ fontSize: "0.9rem", color: "var(--a-muted)" }}> / {week.tasksPlanned}</span>
                </div>
                <Delta value={data.deltas.tasksDonePct} format={(n) => `${n}%`} />
              </div>
            </div>

            <div className="admin-stat-card">
              <div className="stat-icon" style={{ background: "rgba(239,68,68,0.1)", color: "#ef4444" }}>
                <i className="fas fa-money-bill-wave" />
              </div>
              <div>
                <div className="stat-label">Money Spent</div>
                <div className="stat-value" style={{ color: "#ef4444" }}>{GHS(week.spent)}</div>
                <Delta value={data.deltas.spent} invert format={GHS} />
              </div>
            </div>

            <div className="admin-stat-card">
              <div className="stat-icon" style={{ background: "rgba(16,185,129,0.12)", color: "#10b981" }}>
                <i className="fas fa-arrow-down" />
              </div>
              <div>
                <div className="stat-label">Money In</div>
                <div className="stat-value" style={{ color: "#10b981" }}>{GHS(week.earned)}</div>
                <Delta value={data.deltas.earned} format={GHS} />
              </div>
            </div>

            <div className="admin-stat-card">
              <div className="stat-icon" style={{ background: "rgba(139,92,246,0.15)", color: "var(--secondary)" }}>
                <i className="fas fa-book" />
              </div>
              <div>
                <div className="stat-label">Journal Entries</div>
                <div className="stat-value">{week.journalEntries}</div>
                <Delta value={data.deltas.journalEntries} />
              </div>
            </div>
          </div>

          {/* Where the money went */}
          {week.topExpenses.length > 0 && (
            <div className="glass-card" style={{ padding: "1.5rem", marginBottom: "1.5rem" }}>
              <p className="card-section-label">Where it went this week</p>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem", marginTop: "0.75rem" }}>
                {week.topExpenses.map((e) => (
                  <div key={e.label} style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: "0.85rem", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {e.label}
                      </div>
                      <div className="review-bar">
                        <div
                          className="review-bar-fill"
                          style={{ width: `${week.spent > 0 ? Math.round((e.total / week.spent) * 100) : 0}%` }}
                        />
                      </div>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: "0.85rem", flexShrink: 0 }}>{GHS(e.total)}</div>
                  </div>
                ))}
              </div>
              <p style={{ fontSize: "0.78rem", color: "var(--a-muted)", margin: "0.9rem 0 0" }}>
                {week.transactionCount} transactions · net {week.net >= 0 ? "+" : "−"}{GHS(week.net)} ·
                {" "}{GHS(data.liquidTotal)} liquid
              </p>
            </div>
          )}

          {/* Coach */}
          <div className="glass-card" style={{ padding: "1.5rem", marginBottom: "1.5rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1rem" }}>
                  <i className="fas fa-brain" style={{ color: "var(--a-primary)", marginRight: "0.5rem" }} />
                  Coach&apos;s read
                </h3>
                <p style={{ margin: "0.3rem 0 0", fontSize: "0.78rem", color: "var(--a-muted)" }}>
                  {coachAt
                    ? `Generated ${new Date(coachAt).toLocaleString()}`
                    : data.previousReflection
                      ? "Reads this week against last week — and against what you said you'd do."
                      : "Reads this week against last week and your standing position."}
                </p>
              </div>
              <button
                className="btn btn-outline"
                style={{ fontSize: "0.82rem", padding: "0.4rem 1rem" }}
                onClick={generateReview}
                disabled={coachLoading}
              >
                {coachLoading
                  ? <><i className="fas fa-circle-notch fa-spin" style={{ marginRight: "0.4rem" }} />Reading…</>
                  : <><i className="fas fa-brain" style={{ marginRight: "0.4rem" }} />{coach ? "Regenerate" : "Review my week"}</>}
              </button>
            </div>

            {thinWeek && !coach && (
              <p style={{ fontSize: "0.85rem", color: "var(--a-muted)", margin: "1rem 0 0", lineHeight: 1.6 }}>
                Nothing was logged this week — no transactions, tasks, or journal entries. The coach will
                tell you that too, but it&apos;s worth knowing before you ask.
              </p>
            )}

            {coachError && (
              <p style={{ color: "#ef4444", fontSize: "0.85rem", margin: "1rem 0 0" }}>
                <i className="fas fa-exclamation-triangle" style={{ marginRight: "0.4rem" }} />{coachError}
              </p>
            )}

            {coach && (
              <div style={{ marginTop: "1.25rem" }}>
                <p style={{ fontSize: "0.95rem", fontWeight: 600, margin: "0 0 1rem", lineHeight: 1.5 }}>
                  {coach.headline}
                </p>

                {coach.wins?.length > 0 && (
                  <div className="review-group">
                    <p className="review-group-label" style={{ color: "#10b981" }}>What worked</p>
                    {coach.wins.map((w, i) => (
                      <div key={i} className="review-item">
                        <i className="fas fa-circle-check" style={{ color: "#10b981" }} />
                        <div>
                          <div className="review-item-title">{w.title}</div>
                          <div className="review-item-detail">{w.evidence}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {coach.drags?.length > 0 && (
                  <div className="review-group">
                    <p className="review-group-label" style={{ color: "#f59e0b" }}>What slipped</p>
                    {coach.drags.map((d, i) => (
                      <div key={i} className="review-item">
                        <i className="fas fa-triangle-exclamation" style={{ color: "#f59e0b" }} />
                        <div>
                          <div className="review-item-title">{d.title}</div>
                          <div className="review-item-detail">{d.evidence}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {coach.focus?.length > 0 && (
                  <div className="review-group">
                    <p className="review-group-label" style={{ color: "var(--a-primary)" }}>Next week</p>
                    {coach.focus.map((f, i) => (
                      <div key={i} className="review-item">
                        <i className="fas fa-flag" style={{ color: "var(--a-primary)" }} />
                        <div>
                          <div className="review-item-title">{f.commitment}</div>
                          <div className="review-item-detail">{f.why}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Last week's reflection, so the loop is visible */}
          {data.previousReflection && (
            <div className="glass-card" style={{ padding: "1.5rem", marginBottom: "1.5rem" }}>
              <p className="card-section-label">Last week you wrote</p>
              <p style={{ fontSize: "0.88rem", lineHeight: 1.65, whiteSpace: "pre-wrap", margin: "0.6rem 0 0", color: "var(--a-muted)" }}>
                {data.previousReflection.body}
              </p>
            </div>
          )}

          {/* Reflection */}
          <div className="glass-card" style={{ padding: "1.5rem" }}>
            <h3 style={{ marginBottom: "0.5rem", fontSize: "1rem" }}>Your {activeCadence.label.toLowerCase()} reflection</h3>
            <p style={{ color: "var(--a-muted)", marginBottom: "1rem", fontSize: "0.85rem", lineHeight: 1.6 }}>
              {cadence === "weekly" && coach?.question
                ? "The coach left you a question — answer it here."
                : `Capture your key findings and next actions. Saved to your journal with the ${activeCadence.label.toLowerCase()} checklist attached.`}
            </p>
            <textarea
              className="form-control"
              rows={6}
              placeholder={`Write your ${activeCadence.label.toLowerCase()} review notes here…`}
              style={{ width: "100%", marginBottom: "1rem", resize: "vertical", lineHeight: 1.6 }}
              value={reflection}
              onChange={(e) => setReflection(e.target.value)}
            />
            <div style={{ display: "flex", alignItems: "center", gap: "0.85rem", flexWrap: "wrap" }}>
              <button
                className="btn btn-primary"
                onClick={saveReflection}
                disabled={savingReflection || !reflection.trim()}
              >
                {savingReflection ? <i className="fas fa-circle-notch fa-spin" /> : `Save ${activeCadence.label} Review`}
              </button>
              {coach && coach.focus?.length > 0 && (
                <span style={{ fontSize: "0.78rem", color: "var(--a-muted)" }}>
                  Saves with next week&apos;s {coach.focus.length} commitments attached.
                </span>
              )}
              {savedAt && (
                <span style={{ fontSize: "0.8rem", color: "#10b981" }}>
                  <i className="fas fa-check" style={{ marginRight: "0.35rem" }} />Saved at {savedAt}
                </span>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
