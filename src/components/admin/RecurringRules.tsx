"use client";

import { useState, useEffect, useCallback } from "react";
import { localList, create as dbCreate, update as dbUpdate, remove as dbRemove } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import { parseRows } from "@/lib/data/rows";
import {
  nextDue, scheduleLabel, CADENCE_LABELS,
  type RecurringRule, type RecurringPlain, type Cadence,
} from "@/lib/recurring";
import { CATEGORIES, CATEGORY_BY_ID, guessCategory, DEFAULT_CATEGORY } from "@/lib/categories";
import { KINDS, KIND_LABELS } from "@/lib/money";
import type { AccountKey, TransactionKind } from "@/lib/types/finance";

const GHS = (n: number) => `₵${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const BLANK = {
  label: "",
  type: "out" as "in" | "out",
  amount: "",
  kind: "expense" as TransactionKind,
  category: DEFAULT_CATEGORY,
  account: "momo" as AccountKey,
  cadence: "monthly" as Cadence,
  dayOfMonth: String(new Date().getDate()),
  weekday: "1",
  monthDay: "01-01",
  autoPost: false,
};

export default function RecurringRules() {
  const [rules, setRules] = useState<RecurringRule[]>([]);
  const [form, setForm] = useState({ ...BLANK });
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    await ensurePulled("recurring");
    const rows = await localList<{ id: string; encrypted_data: string }>("recurring");
    setRules(
      parseRows<{ id: string; encrypted_data: string }, RecurringPlain>(rows)
        .filter(({ plain }) => plain?.label)
        .map(({ row, plain }) => ({ ...plain, id: row.id }))
        .sort((a, b) => a.label.localeCompare(b.label))
    );
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["recurring"], load);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(form.amount);
    if (!form.label.trim() || !(amount > 0)) return;

    setSaving(true);
    try {
      const plain: RecurringPlain = {
        label: form.label.trim(),
        type: form.type,
        amount,
        account: form.account,
        cadence: form.cadence,
        autoPost: form.autoPost,
        active: true,
        // A new rule starts today, so it never backfills months of history.
        startDate: new Date().toISOString().split("T")[0],
        ...(form.type === "out" ? { kind: form.kind, category: form.category } : {}),
        ...(form.cadence === "monthly" ? { dayOfMonth: Number(form.dayOfMonth) || 1 } : {}),
        ...(form.cadence === "weekly" ? { weekday: Number(form.weekday) } : {}),
        ...(form.cadence === "yearly" ? { monthDay: form.monthDay } : {}),
      };
      await dbCreate("recurring", { encrypted_data: JSON.stringify(plain) });
      setForm({ ...BLANK });
      setShowForm(false);
      await load();
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(rule: RecurringRule) {
    const { id, ...plain } = rule;
    await dbUpdate("recurring", id, {
      encrypted_data: JSON.stringify({ ...plain, active: !rule.active }),
    });
    await load();
  }

  async function remove(id: string) {
    setRules((prev) => prev.filter((r) => r.id !== id));   // optimistic
    await dbRemove("recurring", id);
  }

  return (
    <div className="glass-card recurring-card">
      <div className="recurring-head">
        <div>
          <h3><i className="fas fa-repeat" /> Recurring</h3>
          <p>
            Rent, data, tithe, subscriptions. These queue up on Finance for you to confirm —
            nothing is logged behind your back unless you mark it auto.
          </p>
        </div>
        <button className="btn btn-outline" onClick={() => setShowForm((v) => !v)}>
          <i className={showForm ? "fas fa-xmark" : "fas fa-plus"} />
          {showForm ? " Cancel" : " Add"}
        </button>
      </div>

      {showForm && (
        <form className="recurring-form" onSubmit={save}>
          <input
            className="form-control"
            placeholder="What is it? e.g. Rent"
            value={form.label}
            onChange={(e) => {
              const label = e.target.value;
              setForm((f) => ({
                ...f,
                label,
                category: f.category === DEFAULT_CATEGORY ? (guessCategory(label) ?? DEFAULT_CATEGORY) : f.category,
              }));
            }}
            required
          />
          <input
            className="form-control"
            type="number" min="0" step="0.01"
            placeholder="Usual amount (₵)"
            value={form.amount}
            onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
            required
          />

          <select className="form-control" value={form.type}
            onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as "in" | "out" }))}>
            <option value="out">Money out</option>
            <option value="in">Money in</option>
          </select>

          {form.type === "out" && (
            <>
              <select className="form-control" value={form.kind}
                onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value as TransactionKind }))}>
                {KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
              </select>
              {form.kind === "expense" && (
                <select className="form-control" value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
                  {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              )}
            </>
          )}

          <select className="form-control" value={form.account}
            onChange={(e) => setForm((f) => ({ ...f, account: e.target.value as AccountKey }))}>
            <option value="momo">MoMo</option>
            <option value="bank">Bank</option>
            <option value="cash">Cash</option>
          </select>

          <select className="form-control" value={form.cadence}
            onChange={(e) => setForm((f) => ({ ...f, cadence: e.target.value as Cadence }))}>
            {(Object.keys(CADENCE_LABELS) as Cadence[]).map((c) => (
              <option key={c} value={c}>{CADENCE_LABELS[c]}</option>
            ))}
          </select>

          {form.cadence === "monthly" && (
            <input className="form-control" type="number" min="1" max="31"
              value={form.dayOfMonth}
              onChange={(e) => setForm((f) => ({ ...f, dayOfMonth: e.target.value }))}
              aria-label="Day of month" />
          )}
          {form.cadence === "weekly" && (
            <select className="form-control" value={form.weekday}
              onChange={(e) => setForm((f) => ({ ...f, weekday: e.target.value }))}>
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
          )}
          {form.cadence === "yearly" && (
            <input className="form-control" placeholder="MM-DD" value={form.monthDay}
              onChange={(e) => setForm((f) => ({ ...f, monthDay: e.target.value }))} />
          )}

          <label className="recurring-auto">
            <input type="checkbox" checked={form.autoPost}
              onChange={(e) => setForm((f) => ({ ...f, autoPost: e.target.checked }))} />
            <span>Log automatically — only for money that moves without you</span>
          </label>

          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <i className="fas fa-circle-notch fa-spin" /> : "Add rule"}
          </button>
        </form>
      )}

      {rules.length === 0 ? (
        <p className="recurring-empty">
          Nothing recurring yet. Adding your fixed costs means they stop being things you have to
          remember to log.
        </p>
      ) : (
        <div className="recurring-list">
          {rules.map((rule) => {
            const category = CATEGORY_BY_ID[rule.category ?? ""];
            return (
              <div key={rule.id} className={`recurring-row${rule.active ? "" : " inactive"}`}>
                <div className="recurring-row-main">
                  <span className="recurring-label">
                    {category && <i className={category.icon} style={{ color: category.color, marginRight: "0.45rem" }} />}
                    {rule.label}
                    {rule.autoPost && <span className="recurring-auto-tag">auto</span>}
                  </span>
                  <span className="recurring-meta">
                    {scheduleLabel(rule)} · {rule.account}
                    {rule.active && ` · next ${nextDue(rule)}`}
                  </span>
                </div>
                <div className="recurring-row-actions">
                  <span className="recurring-amount">
                    {rule.type === "in" ? "+" : "−"}{GHS(rule.amount)}
                  </span>
                  <button onClick={() => toggleActive(rule)} title={rule.active ? "Pause" : "Resume"}>
                    <i className={rule.active ? "fas fa-pause" : "fas fa-play"} />
                  </button>
                  <button onClick={() => remove(rule.id)} title="Delete">
                    <i className="fas fa-trash-can" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
