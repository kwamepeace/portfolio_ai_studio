"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { PillBars, Segment } from "@/components/admin/charts";
import { localList } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import { parseRows } from "@/lib/data/rows";
import { categoryOf, isBudgetCapRecord, TOTAL_BUDGET, type BudgetPlain, type BudgetPeriod } from "@/lib/budgets";
import { CATEGORY_BY_ID } from "@/lib/categories";
import { isSpending } from "@/lib/money";
import type { TransactionRow, TransactionPlain } from "@/lib/types/finance";

/**
 * Day-by-day spending against the cap you set.
 *
 * The budget bars say where the current period stands; they cannot say whether
 * you are drifting. This does: every day in the window, including the days you
 * spent nothing — leaving those out would flatter the average and hide the
 * quiet stretches that pay for the loud ones.
 *
 * The cap line is whichever budget is selected, expressed per day. A monthly
 * cap divides by the average month rather than the current one, so the line
 * does not jump between February and March.
 */

const RANGES = [14, 30, 90] as const;
type Range = (typeof RANGES)[number];

const DAYS_IN_MONTH = 30.44;

/** A budget's cap expressed as one day's worth. */
function dailyCap(limit: number, period: BudgetPeriod): number {
  if (period === "weekly") return limit / 7;
  if (period === "monthly") return limit / DAYS_IN_MONTH;
  return limit;
}

const GHS = (n: number) =>
  `₵${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: n < 100 ? 2 : 0 })}`;

const iso = (d: Date) => d.toISOString().split("T")[0];

interface Day {
  date: string;
  label: string;
  spent: number;
  /** Trailing 7-day mean — the trend under the day-to-day noise. */
  average: number;
}

interface View {
  key: string;
  label: string;
  /** null when nothing caps this view — the trend still stands, the line doesn't. */
  perDay: number | null;
  /** null for the "all spending" view, a category id otherwise. */
  category: string | null;
  /** A hex tint for the active chip; null lets the default primary style stand. */
  color: string | null;
}

export default function DailySpendTrend() {
  const [txns, setTxns] = useState<{ date: string; plain: TransactionPlain }[]>([]);
  const [views, setViews] = useState<View[]>([]);
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState<Range>(30);
  const [selected, setSelected] = useState<string>("all");

  const load = useCallback(async () => {
    await Promise.all([ensurePulled("transactions"), ensurePulled("budgets")]);
    const [txnRows, budgetRows] = await Promise.all([
      localList<TransactionRow>("transactions"),
      localList<{ id: string; encrypted_data: string }>("budgets"),
    ]);

    setTxns(
      parseRows<TransactionRow, TransactionPlain>(txnRows)
        .map(({ row, plain }) => ({ date: row.date, plain }))
    );

    const budgets = parseRows<{ id: string; encrypted_data: string }, BudgetPlain>(budgetRows)
      .map(({ plain }) => plain)
      .filter((b) => isBudgetCapRecord(b));

    // One entry per budget, so the chart can trend against any cap you have set.
    // Two periods on one category would draw the same spending twice, so the
    // shortest period wins — it is the tightest promise you made.
    const rank: Record<BudgetPeriod, number> = { daily: 0, weekly: 1, monthly: 2 };
    const byCategory = new Map<string, BudgetPlain>();
    for (const b of budgets) {
      const seen = byCategory.get(b.category);
      if (!seen || rank[b.period ?? "monthly"] < rank[seen.period ?? "monthly"]) {
        byCategory.set(b.category, b);
      }
    }

    // "All spending" is always offered, cap or no cap — total spending per day
    // is the headline whether or not a budget happens to sit behind it.
    const total = byCategory.get(TOTAL_BUDGET);
    setViews([
      {
        key: "all",
        label: "All spending",
        perDay: total ? dailyCap(Number(total.limit), total.period ?? "monthly") : null,
        category: null,
        color: null,
      },
      ...[...byCategory.values()]
        .filter((b) => b.category !== TOTAL_BUDGET)
        .map((b) => ({
          key: b.category,
          label: CATEGORY_BY_ID[b.category]?.label ?? b.label,
          perDay: dailyCap(Number(b.limit), b.period ?? "monthly"),
          category: b.category,
          color: CATEGORY_BY_ID[b.category]?.color ?? "#94a3b8",
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    ]);

    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["transactions", "budgets"], load);

  const view = views.find((v) => v.key === selected) ?? views[0] ?? null;
  const category = view?.category ?? null;
  const capPerDay = view?.perDay ?? null;

  const days = useMemo<Day[]>(() => {
    // A trailing average needs six days of run-up before the window starts, or
    // the first points average over less than a week and read artificially low.
    const LOOKBACK = 6;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (range - 1) - LOOKBACK);

    const from = iso(start);
    const totals: Record<string, number> = {};
    for (const { date, plain } of txns) {
      if (!date || date < from) continue;
      if (!isSpending(plain)) continue;
      if (category && categoryOf(plain) !== category) continue;
      totals[date] = (totals[date] ?? 0) + (Number(plain.amount) || 0);
    }

    const series: Day[] = [];
    const window: number[] = [];
    for (let i = 0; i < range + LOOKBACK; i++) {
      const d = new Date(start);
      d.setDate(d.getDate() + i);
      const key = iso(d);
      const spent = Math.round((totals[key] ?? 0) * 100) / 100;

      window.push(spent);
      if (window.length > 7) window.shift();
      const average = window.reduce((a, b) => a + b, 0) / window.length;

      series.push({
        date: key,
        label: d.toLocaleDateString("en-GH", { day: "numeric", month: "short" }),
        spent,
        average: Math.round(average * 100) / 100,
      });
    }

    return series.slice(LOOKBACK);
  }, [txns, range, category]);

  const stats = useMemo(() => {
    const total = days.reduce((sum, d) => sum + d.spent, 0);
    const perDay = days.length > 0 ? total / days.length : 0;
    const over = capPerDay != null ? days.filter((d) => d.spent > capPerDay).length : 0;
    const quiet = days.filter((d) => d.spent === 0).length;
    return { total, perDay, over, quiet };
  }, [days, capPerDay]);

  if (loading) return null;

  const hasSpending = stats.total > 0;
  return (
    <div className="glass-card daytrend-card">
      <div className="daytrend-head">
        <div>
          <h3><i className="fas fa-chart-column" /> Daily spending</h3>
          <p>
            {capPerDay != null && view
              ? `Each day against ${GHS(capPerDay)}/day — your ${view.label.toLowerCase()} cap, split per day.`
              : "Each day, with a 7-day average. Set a budget above to get the line you are aiming under."}
          </p>
        </div>
        <Segment options={RANGES} value={range} onChange={setRange} format={(r) => `${r}d`} />
      </div>

      {views.length > 1 && (
        <div className="daytrend-caps">
          {views.map((c) => (
            <button
              key={c.key}
              type="button"
              className={view?.key === c.key ? "active" : undefined}
              style={view?.key === c.key && c.color
                ? { borderColor: c.color, color: c.color, background: `${c.color}14` }
                : undefined}
              onClick={() => setSelected(c.key)}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}

      {!hasSpending ? (
        <p className="daytrend-empty">
          Nothing spent in the last {range} days on this view.
        </p>
      ) : (
        <>
          <div className="daytrend-stats">
            <div>
              <span>Average</span>
              <strong>{GHS(stats.perDay)}<small>/day</small></strong>
            </div>
            <div>
              <span>Spent</span>
              <strong>{GHS(stats.total)}</strong>
            </div>
            {capPerDay != null && (
              <div>
                <span>Days over</span>
                <strong style={{ color: stats.over > 0 ? "var(--os-neg)" : "var(--os-pos)" }}>
                  {stats.over}<small> of {days.length}</small>
                </strong>
              </div>
            )}
            <div>
              <span>No-spend days</span>
              <strong>{stats.quiet}</strong>
            </div>
          </div>

          <PillBars
            data={days}
            xKey="label"
            yKey="spent"
            name="Spent"
            height={240}
            cap={capPerDay}
            capLabel={capPerDay != null ? `cap ${GHS(capPerDay)}` : undefined}
            lineKey="average"
            lineName="7-day average"
            showYAxis
          />

          <div className="daytrend-key">
            <span><i className="daytrend-dot spent" /> Daily spend</span>
            <span><i className="daytrend-dot avg" /> 7-day average</span>
            {capPerDay != null && <span><i className="daytrend-dot cap" /> Daily cap</span>}
          </div>
        </>
      )}
    </div>
  );
}
