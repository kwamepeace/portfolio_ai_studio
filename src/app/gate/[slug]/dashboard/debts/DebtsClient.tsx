"use client";

import { useState, useEffect, useCallback } from "react";
import { localList, create as dbCreate, update as dbUpdate } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import type { DebtRow, DebtPlain, AccountKey } from "@/lib/types/finance";
import { exportCsv } from "@/lib/exportCsv";
import Sheet from "@/components/admin/Sheet";

interface DebtData { row: DebtRow; plain: DebtPlain; remaining: number }

const EMPTY_FORM: DebtPlain & { due_date_input: string } = {
  label: "",
  total_amount: 0,
  paid_amount: 0,
  counterparty: "",
  direction: "owe",
  account: "momo",
  due_date: "",
  notes: "",
  payments: [],
  due_date_input: "",
};

export default function DebtsClient() {
  const [data, setData] = useState<DebtData[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [partPayForm, setPartPayForm] = useState<Record<string, { amount: string; note: string; account: AccountKey }>>({});
  // "pay" reduces what is outstanding; "add" increases the debt itself.
  const [entryMode, setEntryMode] = useState<Record<string, "pay" | "add">>({});

  const load = useCallback(async () => {
    setLoading(true);
    await ensurePulled("debts");
    const all = await localList<DebtRow>("debts");
    const rows = [...all]
      .filter((r) => !r.is_closed)
      .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));

    const result: DebtData[] = [];
    for (const row of rows) {
      try {
        const raw = JSON.parse(row.encrypted_data) as DebtPlain;
        const plain: DebtPlain = {
          ...raw,
          total_amount: Number(raw.total_amount) || 0,
          paid_amount:  Number(raw.paid_amount)  || 0,
        };
        const remaining = plain.total_amount - plain.paid_amount;
        result.push({ row, plain, remaining });
      } catch { /* skip */ }
    }
    setData(result);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["debts"], load);

  // ── Helpers: linked finance transactions (local-first) ───────────────
  async function adjustBalance(account: string, delta: number) {
    const balances = await localList<{ id: string; account: string; amount: number }>("account_balances");
    const existing = balances.find((b) => b.account === account);
    if (existing) {
      await dbUpdate("account_balances", existing.id, {
        amount: (Number(existing.amount) || 0) + delta,
      });
    } else {
      await dbCreate("account_balances", { account, amount: Math.max(0, delta) });
    }
  }

  async function createLinkedTransaction(
    type: "in" | "out",
    amount: number,
    account: AccountKey,
    source: string,
    note: string,
    kind: import("@/lib/types/finance").TransactionKind,
  ) {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    await dbCreate("transactions", {
      date: todayIso,
      encrypted_data: JSON.stringify({ type, source, amount, account, kind, note }),
    });
    const delta = type === "in" ? amount : -amount;
    await adjustBalance(account, delta);
  }

  // ── Add a new debt ──────────────────────────────────────────────────
  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);

    const account = form.account || "momo";
    const plain: DebtPlain = {
      label: form.label,
      total_amount: Number(form.total_amount),
      paid_amount: Number(form.paid_amount),
      counterparty: form.counterparty,
      direction: form.direction,
      account,
      due_date: form.due_date_input || undefined,
      notes: form.notes,
      payments: [],
    };

    await dbCreate("debts", {
      encrypted_data: JSON.stringify(plain),
      due_date: form.due_date_input || null,
      is_closed: false,
    });

    // Auto-create linked finance transaction with explicit semantic kind
    // "I Owe" = borrowed cash entering account (loan_received, NOT earned income)
    // "I Lent" = money lent out (lending, NOT consumption expense)
    if (plain.direction === "owe" && plain.total_amount > 0) {
      await createLinkedTransaction("in", plain.total_amount, account,
        `Loan from ${plain.counterparty}`, `Debt: ${plain.label}`, "loan_received");
    } else if (plain.direction === "lent" && plain.total_amount > 0) {
      await createLinkedTransaction("out", plain.total_amount, account,
        `Lent to ${plain.counterparty}`, `Debt: ${plain.label}`, "lending");
    }

    setForm({ ...EMPTY_FORM });
    setSaving(false);
    setShowForm(false);
    await load();
  }

  /**
   * Borrow more from, or lend more to, the same person.
   *
   * Raises the debt rather than opening a second one, so "what do I owe MTN"
   * stays a single answer. The cash moves the same way the original did:
   * borrowing more arrives in an account, lending more leaves one.
   */
  async function handleTopUp(debtData: DebtData) {
    const pp = partPayForm[debtData.row.id];
    const amount = Number(pp?.amount);
    if (!amount || amount <= 0) return;
    const account = pp.account || "momo";
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

    const updatedPlain: DebtPlain = {
      ...debtData.plain,
      total_amount: debtData.plain.total_amount + amount,
      advances: [
        ...(debtData.plain.advances ?? []),
        { date, amount, note: pp.note, account },
      ],
    };

    await dbUpdate("debts", debtData.row.id, {
      encrypted_data: JSON.stringify(updatedPlain),
      // Adding to a settled debt reopens it — there is something owed again.
      is_closed: updatedPlain.paid_amount >= updatedPlain.total_amount,
    });

    if (debtData.plain.direction === "owe") {
      await createLinkedTransaction("in", amount, account,
        `Extra loan from ${debtData.plain.counterparty}`, `Added to debt: ${debtData.plain.label}`, "loan_received");
    } else {
      await createLinkedTransaction("out", amount, account,
        `Lent more to ${debtData.plain.counterparty}`, `Added to debt: ${debtData.plain.label}`, "lending");
    }

    setPartPayForm((prev) => { const n = { ...prev }; delete n[debtData.row.id]; return n; });
    await load();
  }

  async function handlePartPayment(debtData: DebtData) {
    const pp = partPayForm[debtData.row.id];
    if (!pp || !pp.amount) return;
    const paymentAmount = Number(pp.amount);
    const payAccount = pp.account || "momo";
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const updatedPlain: DebtPlain = {
      ...debtData.plain,
      paid_amount: debtData.plain.paid_amount + paymentAmount,
      payments: [
        ...debtData.plain.payments,
        { date: todayIso, amount: paymentAmount, note: pp.note, account: payAccount },
      ],
    };

    const isClosed = updatedPlain.paid_amount >= updatedPlain.total_amount;
    await dbUpdate("debts", debtData.row.id, {
      encrypted_data: JSON.stringify(updatedPlain),
      is_closed: isClosed,
    });

    // Auto-create linked finance transaction for the payment
    // "I Owe" + paying back = debt_payment (NOT consumption expense)
    // "I Lent" + receiving payback = debt_payback (NOT earned income)
    if (debtData.plain.direction === "owe") {
      await createLinkedTransaction("out", paymentAmount, payAccount,
        `Repayment to ${debtData.plain.counterparty}`, `Debt repayment: ${debtData.plain.label}`, "debt_payment");
    } else {
      await createLinkedTransaction("in", paymentAmount, payAccount,
        `Payback from ${debtData.plain.counterparty}`, `Debt payback: ${debtData.plain.label}`, "debt_payback");
    }

    setPartPayForm((prev) => { const n = { ...prev }; delete n[debtData.row.id]; return n; });
    await load();
  }

  async function handleClose(id: string) {
    await dbUpdate("debts", id, { is_closed: true });
    await load();
  }

  const totalOwed = data.filter((d) => d.plain.direction === "owe").reduce((s, d) => s + d.remaining, 0);
  const totalLent = data.filter((d) => d.plain.direction === "lent").reduce((s, d) => s + d.remaining, 0);

  const GHS = (n: number) =>
    "₵" + Math.abs(n).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const acctPillClass = (a?: string) =>
    `debt-account-pill debt-account-pill-${a || "momo"}`;

  const ACCT_ICON: Record<string, string> = {
    momo: "fa-mobile-screen",
    bank: "fa-building-columns",
    cash: "fa-wallet",
  };

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Debts</h1>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
          <p className="admin-page-sub" style={{ margin: 0 }}>Track money you owe and money you&apos;ve lent out</p>
          <button
            className="btn btn-outline"
            style={{ fontSize: "0.82rem", padding: "0.4rem 1rem" }}
            disabled={data.length === 0}
            onClick={() => exportCsv(
              `debts-${new Date().toISOString().split("T")[0]}`,
              ["Label", "Direction", "Counterparty", "Total", "Paid", "Remaining", "Due Date", "Notes"],
              data.map((d) => [
                d.plain.label,
                d.plain.direction,
                d.plain.counterparty,
                String(d.plain.total_amount),
                String(d.plain.paid_amount),
                String(d.remaining),
                d.row.due_date ?? "",
                d.plain.notes ?? "",
              ])
            )}
          >
            <i className="fas fa-download" style={{ marginRight: "0.4rem" }} />Export CSV
          </button>
        </div>
      </div>

      {/* ── Hero Banner ───────────────────────────────────────── */}
      <div className="debts-hero">
        <div style={{ position: "relative", zIndex: 1 }}>
          <div className="debts-hero-label">Net Debt Position</div>
          <div className="debts-hero-amount">
            {totalLent - totalOwed < 0 ? "−" : ""}{GHS(totalLent - totalOwed)}
          </div>
          <div className="debts-hero-sub">
            {data.length} active debt{data.length !== 1 ? "s" : ""}
          </div>
        </div>
        <div className="debts-hero-stats">
          <div className="debts-hero-stat">
            <div className="debts-hero-stat-value">{GHS(totalOwed)}</div>
            <div className="debts-hero-stat-label">I Owe</div>
          </div>
          <div className="debts-hero-stat" style={{ borderLeft: "1px solid rgba(255,255,255,0.2)", paddingLeft: "1.75rem" }}>
            <div className="debts-hero-stat-value">{GHS(totalLent)}</div>
            <div className="debts-hero-stat-label">Lent Out</div>
          </div>
        </div>
      </div>

      {/* ── Add Form (bottom-sheet) ───────────────────────────── */}
      <Sheet open={showForm} onClose={() => { setShowForm(false); setForm({ ...EMPTY_FORM }); }} title="Add Debt / Loan">
        <form onSubmit={handleAdd} className="debts-form-grid" style={{ gridTemplateColumns: "1fr" }}>
          <div className="debts-form-field">
            <label>Label</label>
            <input className="form-control" placeholder="e.g. MTN Loan" value={form.label} onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} required />
          </div>
          <div className="debts-form-field">
            <label>Direction</label>
            <select className="form-control" value={form.direction} onChange={(e) => setForm((f) => ({ ...f, direction: e.target.value as DebtPlain["direction"] }))}>
              <option value="owe">I Owe</option>
              <option value="lent">I Lent</option>
            </select>
          </div>
          <div className="debts-form-field">
            <label>Counterparty</label>
            <input className="form-control" placeholder="Who?" value={form.counterparty} onChange={(e) => setForm((f) => ({ ...f, counterparty: e.target.value }))} required />
          </div>
          <div className="debts-form-field">
            <label>Total Amount</label>
            <input type="number" className="form-control" placeholder="₵0.00" min="0" step="0.01" value={form.total_amount || ""} onChange={(e) => setForm((f) => ({ ...f, total_amount: Number(e.target.value) }))} required />
          </div>
          <div className="debts-form-field">
            <label>Account</label>
            <select className="form-control" value={form.account} onChange={(e) => setForm((f) => ({ ...f, account: e.target.value as DebtPlain["account"] }))}>
              <option value="momo">MoMo</option>
              <option value="bank">Bank</option>
              <option value="cash">Cash</option>
            </select>
          </div>
          <div className="debts-form-field">
            <label>Already Paid</label>
            <input type="number" className="form-control" placeholder="₵0.00" min="0" step="0.01" value={form.paid_amount || ""} onChange={(e) => setForm((f) => ({ ...f, paid_amount: Number(e.target.value) }))} />
          </div>
          <div className="debts-form-field">
            <label>Due Date</label>
            <input type="date" className="form-control" value={form.due_date_input} onChange={(e) => setForm((f) => ({ ...f, due_date_input: e.target.value }))} />
          </div>
          <div className="debts-form-field">
            <label>Notes</label>
            <input className="form-control" placeholder="Optional" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
          </div>
          <button type="submit" className="btn btn-primary" disabled={saving} style={{ marginTop: "0.25rem" }}>
            {saving ? <i className="fas fa-circle-notch fa-spin" /> : <><i className="fas fa-plus" style={{ marginRight: "0.4rem" }} />Add Debt</>}
          </button>
        </form>
      </Sheet>

      {/* ── Active Debts ──────────────────────────────────────── */}
      {loading ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="skeleton sk-card" style={{ minHeight: 120 }} />
          ))}
        </div>
      ) : data.length === 0 ? (
        <div className="debts-empty">
          <i className="fas fa-handshake" />
          <p>No active debts. You&apos;re all clear!</p>
        </div>
      ) : (
        <>
          <div className="debts-section-label">
            Active Debts <span className="debts-section-count">{data.length}</span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            {data.map((d) => {
              const pct = d.plain.total_amount > 0 ? Math.round((d.plain.paid_amount / d.plain.total_amount) * 100) : 0;
              const isExpanded = expandedId === d.row.id;
              const pp = partPayForm[d.row.id] || { amount: "", note: "", account: "momo" as const };
              const isOverdue = d.plain.due_date && new Date(d.plain.due_date) < new Date();
              const accentClass = d.plain.direction === "owe" ? "debt-card-accent-owe" : "debt-card-accent-lent";
              const barColor = d.plain.direction === "owe"
                ? "linear-gradient(90deg, #ef4444, #f97316)"
                : "linear-gradient(90deg, #10b981, #34d399)";

              return (
                <div key={d.row.id} className={`debt-card debt-card-accent ${accentClass}`}>
                  <div className="debt-card-body">
                    <div className="debt-card-header">
                      <div style={{ flex: 1 }}>
                        <div className="debt-card-title">
                          {d.plain.label}
                          <span className={d.plain.direction === "owe" ? "badge-out" : "badge-in"}>
                            {d.plain.direction === "owe" ? "I OWE" : "LENT"}
                          </span>
                          {d.plain.account && (
                            <span className={acctPillClass(d.plain.account)}>
                              <i className={`fas ${ACCT_ICON[d.plain.account] || "fa-wallet"}`} />
                              {d.plain.account}
                            </span>
                          )}
                          {isOverdue && (
                            <span className="debt-overdue-badge">
                              <i className="fas fa-exclamation-triangle" /> OVERDUE
                            </span>
                          )}
                        </div>
                        <div className="debt-card-meta">
                          <i className="fas fa-user" /> {d.plain.counterparty}
                          {d.plain.due_date && (
                            <>
                              <span style={{ opacity: 0.3 }}>·</span>
                              <i className="fas fa-calendar" /> Due {d.plain.due_date}
                            </>
                          )}
                        </div>
                      </div>
                      <div className="debt-card-actions">
                        <button
                          className="btn btn-outline"
                          style={{ padding: "0.4rem 0.75rem", fontSize: "0.82rem" }}
                          onClick={() => setExpandedId(isExpanded ? null : d.row.id)}
                          title={isExpanded ? "Collapse" : "Expand"}
                        >
                          <i className={`fas fa-chevron-${isExpanded ? "up" : "down"}`} />
                        </button>
                        <button
                          className="btn btn-outline"
                          style={{ padding: "0.4rem 0.75rem", fontSize: "0.82rem", borderColor: "#10b981", color: "#10b981" }}
                          onClick={() => handleClose(d.row.id)}
                          title="Mark as closed"
                        >
                          <i className="fas fa-check" style={{ marginRight: "0.3rem" }} />Close
                        </button>
                      </div>
                    </div>

                    {/* Progress */}
                    <div className="debt-progress-section">
                      <div className="debt-progress-header">
                        <span className="debt-progress-label">Progress</span>
                        <span className="debt-progress-value">{GHS(d.plain.paid_amount)} / {GHS(d.plain.total_amount)}</span>
                      </div>
                      <div className="debt-progress-bar">
                        <div
                          className="debt-progress-fill"
                          style={{ width: `${pct}%`, background: barColor }}
                        />
                      </div>
                      <div className="debt-progress-footer">
                        <span className="debt-remaining" style={{ color: d.plain.direction === "owe" ? "#ef4444" : "#f59e0b" }}>
                          {GHS(d.remaining)} remaining
                        </span>
                        <span className="debt-pct">{pct}%</span>
                      </div>
                    </div>
                  </div>

                  {/* Expanded: payment form + history */}
                  {isExpanded && (
                    <div className="debt-expanded">
                      <div className="debt-mode">
                        {(["pay", "add"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            className={(entryMode[d.row.id] ?? "pay") === m ? "active" : ""}
                            onClick={() => setEntryMode((prev) => ({ ...prev, [d.row.id]: m }))}
                          >
                            {m === "pay"
                              ? (d.plain.direction === "owe" ? "Record payment" : "Record payback")
                              : (d.plain.direction === "owe" ? "Borrow more" : "Lend more")}
                          </button>
                        ))}
                      </div>
                      <div className="debt-payment-form">
                        <input
                          type="number"
                          className="form-control"
                          placeholder="Amount (₵)"
                          style={{ maxWidth: 150 }}
                          value={pp.amount}
                          onChange={(e) => setPartPayForm((prev) => ({ ...prev, [d.row.id]: { ...pp, amount: e.target.value } }))}
                        />
                        <select
                          className="form-control"
                          style={{ width: "auto", minWidth: 100 }}
                          value={pp.account}
                          onChange={(e) => setPartPayForm((prev) => ({ ...prev, [d.row.id]: { ...pp, account: e.target.value as AccountKey } }))}
                        >
                          <option value="momo">MoMo</option>
                          <option value="bank">Bank</option>
                          <option value="cash">Cash</option>
                        </select>
                        <input
                          className="form-control"
                          placeholder="Note (optional)"
                          style={{ flex: 1, minWidth: 140 }}
                          value={pp.note}
                          onChange={(e) => setPartPayForm((prev) => ({ ...prev, [d.row.id]: { ...pp, note: e.target.value } }))}
                        />
                        <button
                          className="btn btn-primary"
                          style={{ padding: "0.5rem 1.25rem", whiteSpace: "nowrap" }}
                          onClick={() => (entryMode[d.row.id] ?? "pay") === "add"
                            ? handleTopUp(d)
                            : handlePartPayment(d)}
                        >
                          <i
                            className={(entryMode[d.row.id] ?? "pay") === "add"
                              ? "fas fa-plus" : "fas fa-paper-plane"}
                            style={{ marginRight: "0.35rem" }}
                          />
                          {(entryMode[d.row.id] ?? "pay") === "add" ? "Add to Debt" : "Log Payment"}
                        </button>
                      </div>

                      {/* Payment history */}
                      {d.plain.payments.length > 0 && (
                        <>
                          <div className="debt-payments-title">
                            Payment History ({d.plain.payments.length})
                          </div>
                          {d.plain.payments.map((p, i) => (
                            <div key={i} className="debt-payment-item">
                              <div
                                className="debt-payment-dot"
                                style={{ background: d.plain.direction === "owe" ? "#ef4444" : "#10b981" }}
                              />
                              <span className="debt-payment-date">{p.date}</span>
                              <span className="debt-payment-amount">{GHS(p.amount)}</span>
                              <span className="debt-payment-note">{p.note || "—"}</span>
                              {p.account && <span className="debt-payment-acct">{p.account}</span>}
                            </div>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      <button className="lg-fab" onClick={() => { setForm({ ...EMPTY_FORM }); setShowForm(true); }} aria-label="Add debt or loan">
        <i className="fas fa-plus" />
      </button>
    </div>
  );
}
