"use client";

import { useState, useEffect, useCallback } from "react";
import { localList, create as dbCreate, update as dbUpdate, remove as dbRemove } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import { parseRows } from "@/lib/data/rows";
import {
  budgetStatuses, budgetMessage, categoryOf, isBudgetCapRecord,
  TOTAL_BUDGET, PERIOD_LABELS,
  type Budget, type BudgetPlain, type BudgetStatus, type BudgetPeriod,
} from "@/lib/budgets";
import { CATEGORIES, CATEGORY_BY_ID, categoryBucket } from "@/lib/categories";
import { useSaveFlash } from "@/lib/useSaveFlash";
import { kindOf } from "@/lib/money";
import type { TransactionRow, TransactionPlain } from "@/lib/types/finance";

const STATE_COLOR: Record<BudgetStatus["state"], string> = {
  ok:    "#10b981",
  tight: "#f59e0b",
  pace:  "#f97316",
  over:  "#ef4444",
};

const GHS = (n: number) => `₵${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

export default function Budgets() {
  const [statuses, setStatuses] = useState<BudgetStatus[]>([]);
  const [suggestions, setSuggestions] = useState<{ id: string; label: string; average: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [categoryId, setCategoryId] = useState("");
  const [limit, setLimit] = useState("");
  const [period, setPeriod] = useState<BudgetPeriod>("monthly");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const budgetFlash = useSaveFlash();

  const load = useCallback(async () => {
    await Promise.all([ensurePulled("budgets"), ensurePulled("transactions")]);
    const [budgetRows, txnRows] = await Promise.all([
      localList<{ id: string; encrypted_data: string }>("budgets"),
      localList<TransactionRow>("transactions"),
    ]);

    const budgets: Budget[] = parseRows<{ id: string; encrypted_data: string }, BudgetPlain>(budgetRows)
      .filter(({ plain }) => isBudgetCapRecord(plain))
      .map(({ row, plain }) => ({ ...plain, id: row.id }));

    const txns = parseRows<TransactionRow, TransactionPlain>(txnRows)
      .map(({ row, plain }) => ({ date: row.date, plain }));

    setStatuses(budgetStatuses(budgets, txns));

    // Suggest from what they actually spend, per category, so a cap is one tap.
    const covered = new Set(budgets.map((b) => b.category));
    const totals: Record<string, { total: number; months: Set<string> }> = {};
    for (const { date, plain } of txns) {
      if (plain.transfer || kindOf(plain) !== "expense") continue;
      const key = categoryOf(plain);
      if (covered.has(key)) continue;
      const bucket = totals[key] ?? { total: 0, months: new Set<string>() };
      bucket.total += Number(plain.amount) || 0;
      bucket.months.add(date.slice(0, 7));
      totals[key] = bucket;
    }
    setSuggestions(
      Object.entries(totals)
        .filter(([, t]) => t.months.size >= 2)
        .sort((a, b) => b[1].total / b[1].months.size - a[1].total / a[1].months.size)
        .slice(0, 4)
        .map(([id, t]) => ({
          id,
          label: CATEGORY_BY_ID[id]?.label ?? id,
          average: Math.round(t.total / t.months.size),
        }))
    );

    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["budgets", "transactions"], load);

  async function addBudget(id: string, limitValue: number, p: BudgetPeriod = "monthly") {
    const isTotal = id === TOTAL_BUDGET;
    const category = isTotal ? null : CATEGORY_BY_ID[id];
    if ((!isTotal && !category) || !(limitValue > 0)) return;

    setSaving(true);
    try {
      const plain: BudgetPlain = {
        category: isTotal ? TOTAL_BUDGET : category!.id,
        label: isTotal ? "All spending" : category!.label,
        limit: limitValue,
        period: p,
      };
      await dbCreate("budgets", { encrypted_data: JSON.stringify(plain) });
      setCategoryId("");
      setLimit("");
      setPeriod("monthly");
      budgetFlash.flash();
      setShowAdd(false);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function updateLimit(b: BudgetStatus, next: number) {
    if (!(next > 0)) return;
    const plain: BudgetPlain = {
      category: b.category, label: b.label, limit: next, period: b.period,
    };
    await dbUpdate("budgets", b.id, { encrypted_data: JSON.stringify(plain) });
    setEditingId(null);
    await load();
  }

  async function removeBudget(id: string) {
    setStatuses((prev) => prev.filter((b) => b.id !== id));
    await dbRemove("budgets", id);
  }

  if (loading) return null;

  return (
    <div className="glass-card budgets-card">
      <div className="budgets-head">
        <div>
          <h3><i className="fas fa-gauge" /> Budgets</h3>
          <p>Daily, weekly, and monthly caps. Only consumption counts — savings and debt repayments never eat into these.</p>
        </div>
        <button className="btn btn-outline" onClick={() => setShowAdd((v) => !v)}>
          <i className={showAdd ? "fas fa-xmark" : "fas fa-plus"} />
          {showAdd ? " Cancel" : " Add"}
        </button>
      </div>

      {showAdd && (
        <form
          className="budgets-form"
          onSubmit={(e) => { e.preventDefault(); addBudget(categoryId, Number(limit), period); }}
        >
          <select
            className="form-control"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            required
          >
            <option value="">Choose a category…</option>
            <option value={TOTAL_BUDGET}>All spending (total cap)</option>
            {CATEGORIES.filter(
              (c) => !statuses.some((b) => b.category === c.id && b.period === period)
            ).map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} ({c.bucket === "fixed" ? "Fixed" : c.bucket === "giving" ? "Giving" : "Flexible"})
              </option>
            ))}
          </select>
          <select
            className="form-control"
            value={period}
            onChange={(e) => setPeriod(e.target.value as BudgetPeriod)}
          >
            <option value="daily">Per day</option>
            <option value="weekly">Per week</option>
            <option value="monthly">Per month</option>
          </select>
          <input
            className="form-control"
            type="number"
            min="1"
            step="0.01"
            placeholder={`Cap ${PERIOD_LABELS[period]} (₵)`}
            value={limit}
            onChange={(e) => setLimit(e.target.value)}
            required
          />
          <button type="submit" className="btn btn-primary" disabled={saving || !categoryId}>
            {saving
              ? <i className="fas fa-circle-notch fa-spin" />
              : budgetFlash.saved ? <><i className="fas fa-check" style={{ marginRight: "0.35rem" }} />Saved</>
              : "Set"}
          </button>
        </form>
      )}

      {showAdd && suggestions.length > 0 && (
        <div className="budgets-suggest">
          <span>From what you actually spend:</span>
          {suggestions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setCategoryId(s.id);
                const scale = period === "daily" ? 1 / 30.44 : period === "weekly" ? 7 / 30.44 : 1;
                setLimit(String(Math.max(Math.round(s.average * scale), 1)));
              }}
            >
              {s.label} · {GHS(s.average)}/mo
            </button>
          ))}
        </div>
      )}

      {statuses.length === 0 ? (
        <p className="budgets-empty">
          No caps set yet. A budget is what turns &quot;you spent more on food&quot; into
          &quot;you&apos;re ₵200 over with 9 days left&quot;.
        </p>
      ) : (
        <div className="budgets-list">
          {statuses.map((b) => {
            const color = STATE_COLOR[b.state];
            const barPct = Math.min(b.usedPct, 100);
            const pacePct = b.limit > 0 ? Math.min((b.projected / b.limit) * 100, 100) : 0;
            const bucket = b.isTotal ? null : categoryBucket(b.category);
            return (
              <div key={b.id} className="budget-row">
                <div className="budget-row-top">
                  <span className="budget-label">
                    <i
                      className={b.isTotal
                        ? "fas fa-wallet"
                        : CATEGORY_BY_ID[b.category]?.icon ?? "fas fa-tag"}
                      style={{
                        color: b.isTotal ? "var(--a-primary)" : CATEGORY_BY_ID[b.category]?.color,
                        marginRight: "0.45rem",
                      }}
                    />
                    {b.label}
                    <span className="budget-period">
                      {PERIOD_LABELS[b.period]}
                      {bucket ? ` · ${bucket}` : ""}
                    </span>
                  </span>
                  <span className="budget-figures">
                    <strong style={{ color }}>{GHS(b.spent)}</strong>
                    <span> / {GHS(b.limit)}</span>
                  </span>
                </div>

                <div className="budget-bar">
                  <div className="budget-bar-fill" style={{ width: `${barPct}%`, background: color }} />
                  {b.state === "pace" && (
                    <div
                      className="budget-bar-pace"
                      style={{ left: `${pacePct}%` }}
                      title={`Projected ${GHS(b.projected)}`}
                    />
                  )}
                </div>

                {editingId === b.id ? (
                  <form
                    className="budget-inline-edit"
                    onSubmit={(e) => { e.preventDefault(); updateLimit(b, Number(editValue)); }}
                  >
                    <input
                      type="number"
                      className="form-control"
                      min="1"
                      step="0.01"
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      autoFocus
                      required
                    />
                    <button type="submit" className="btn btn-primary" style={{ padding: "0.3rem 0.7rem", fontSize: "0.78rem" }}>Save</button>
                    <button type="button" className="btn btn-outline" style={{ padding: "0.3rem 0.7rem", fontSize: "0.78rem" }} onClick={() => setEditingId(null)}>Cancel</button>
                  </form>
                ) : (
                  <div className="budget-row-bottom">
                    <span style={{ color: b.state === "ok" ? undefined : color }}>{budgetMessage(b)}</span>
                    <span className="budget-actions">
                      <button
                        onClick={() => { setEditingId(b.id); setEditValue(String(b.limit)); }}
                        aria-label={`Edit ${b.label} budget`}
                      >
                        <i className="fas fa-pen" />
                      </button>
                      <button onClick={() => removeBudget(b.id)} aria-label={`Remove ${b.label} budget`}>
                        <i className="fas fa-trash-can" />
                      </button>
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
