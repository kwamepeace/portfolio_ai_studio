"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { localList, create as dbCreate, update as dbUpdate } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import { parseRows } from "@/lib/data/rows";
import { adjustAccountBalance } from "@/lib/supabase/utils";
import { dueItems, type RecurringRule, type RecurringPlain, type DueItem } from "@/lib/recurring";
import { CATEGORY_BY_ID } from "@/lib/categories";
import type { TransactionPlain } from "@/lib/types/finance";

const GHS = (n: number) => `₵${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

/**
 * The due queue: what your recurring rules say should have happened, waiting
 * for you to confirm it did. Nothing is logged without a tap unless the rule
 * is explicitly auto-post, because a ledger full of transactions that never
 * happened is worse than one with gaps.
 */
export default function RecurringDue() {
  const [items, setItems] = useState<DueItem[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [autoLogged, setAutoLogged] = useState<string[]>([]);
  const autoRunRef = useRef(false);

  const load = useCallback(async () => {
    await ensurePulled("recurring");
    const rows = await localList<{ id: string; encrypted_data: string }>("recurring");
    const rules: RecurringRule[] = parseRows<{ id: string; encrypted_data: string }, RecurringPlain>(rows)
      .filter(({ plain }) => plain?.label)
      .map(({ row, plain }) => ({ ...plain, id: row.id }));
    setItems(dueItems(rules));
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["recurring"], load);

  /** Post one occurrence and advance the rule past it. */
  const post = useCallback(async (item: DueItem, amount: number) => {
    const { rule, date } = item;
    const plain: TransactionPlain = {
      type: rule.type,
      source: rule.label,
      amount,
      account: rule.account,
      ...(rule.type === "out" ? { kind: rule.kind ?? "expense", category: rule.category } : {}),
      note: rule.note || "",
    };

    await dbCreate("transactions", { date, encrypted_data: JSON.stringify(plain) });
    await adjustAccountBalance(rule.account, rule.type === "in" ? amount : -amount);
    await advance(rule, date);
  }, []);

  /** Move lastHandled forward so this occurrence is never offered again. */
  async function advance(rule: RecurringRule, date: string) {
    const next: RecurringPlain = { ...stripId(rule), lastHandled: date };
    await dbUpdate("recurring", rule.id, { encrypted_data: JSON.stringify(next) });
  }

  // Auto-post rules run on load rather than in the cron, so the write still
  // goes through the local-first repo and balances stay consistent.
  useEffect(() => {
    if (autoRunRef.current || items.length === 0) return;
    const auto = items.filter((i) => i.rule.autoPost);
    if (auto.length === 0) return;

    autoRunRef.current = true;
    (async () => {
      const logged: string[] = [];
      for (const item of auto) {
        await post(item, item.rule.amount);
        logged.push(`${item.rule.label} ${GHS(item.rule.amount)}`);
      }
      setAutoLogged(logged);
      await load();
    })();
  }, [items, post, load]);

  const pending = items.filter((i) => !i.rule.autoPost);

  async function confirm(item: DueItem) {
    const key = `${item.rule.id}:${item.date}`;
    const raw = amounts[key];
    const amount = raw !== undefined && raw !== "" ? Number(raw) : item.rule.amount;
    if (!(amount > 0)) return;

    setBusy(key);
    try {
      await post(item, amount);
      await load();
    } finally {
      setBusy(null);
    }
  }

  async function skip(item: DueItem) {
    const key = `${item.rule.id}:${item.date}`;
    setBusy(key);
    try {
      await advance(item.rule, item.date);
      await load();
    } finally {
      setBusy(null);
    }
  }

  if (pending.length === 0 && autoLogged.length === 0) return null;

  const total = pending.reduce((sum, i) => {
    const key = `${i.rule.id}:${i.date}`;
    const raw = amounts[key];
    return sum + (raw !== undefined && raw !== "" ? Number(raw) || 0 : i.rule.amount);
  }, 0);

  return (
    <div className="glass-card due-card">
      {autoLogged.length > 0 && (
        <p className="due-auto">
          <i className="fas fa-circle-check" /> Auto-logged: {autoLogged.join(", ")}
        </p>
      )}

      {pending.length > 0 && (
        <>
          <div className="due-head">
            <h3>
              <i className="fas fa-clock-rotate-left" />
              {pending.length} recurring {pending.length === 1 ? "item" : "items"} to log
            </h3>
            <span className="due-total">{GHS(total)}</span>
          </div>

          <div className="due-list">
            {pending.map((item) => {
              const key = `${item.rule.id}:${item.date}`;
              const category = CATEGORY_BY_ID[item.rule.category ?? ""];
              return (
                <div key={key} className="due-row">
                  <div className="due-row-main">
                    <span className="due-label">
                      {category && (
                        <i className={category.icon} style={{ color: category.color, marginRight: "0.45rem" }} />
                      )}
                      {item.rule.label}
                    </span>
                    <span className="due-when">
                      {item.date}
                      {item.overdueDays > 0 && ` · ${item.overdueDays}d late`}
                    </span>
                  </div>

                  <div className="due-row-actions">
                    <input
                      className="form-control due-amount"
                      type="number"
                      min="0"
                      step="0.01"
                      value={amounts[key] ?? String(item.rule.amount)}
                      onChange={(e) => setAmounts((a) => ({ ...a, [key]: e.target.value }))}
                      aria-label={`Amount for ${item.rule.label}`}
                    />
                    <button
                      className="btn btn-primary due-confirm"
                      onClick={() => confirm(item)}
                      disabled={busy === key}
                    >
                      {busy === key ? <i className="fas fa-circle-notch fa-spin" /> : <i className="fas fa-check" />}
                    </button>
                    <button
                      className="due-skip"
                      onClick={() => skip(item)}
                      disabled={busy === key}
                      title="Didn't happen this time"
                    >
                      Skip
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="due-note">
            Amounts are editable — bundles and bills vary. Skip anything that didn&apos;t actually happen.
          </p>
        </>
      )}
    </div>
  );
}

function stripId(rule: RecurringRule): RecurringPlain {
  const { id, ...plain } = rule;
  void id;
  return plain;
}
