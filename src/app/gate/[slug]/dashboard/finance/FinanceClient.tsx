"use client";

import { useState, useEffect, useCallback } from "react";
import type { TransactionRow, TransactionPlain, AccountKey, TransactionKind } from "@/lib/types/finance";
import {
  cashFlow, KIND_LABELS, KIND_COLORS, KINDS, INFLOW_KINDS,
  isSpending, transactionKindLabel, type CashFlow,
} from "@/lib/money";
import { CATEGORIES, CATEGORY_BY_ID, guessCategory, DEFAULT_CATEGORY } from "@/lib/categories";
import { categoryOf } from "@/lib/budgets";
import { exportCsv } from "@/lib/exportCsv";
import { adjustAccountBalance } from "@/lib/supabase/utils";
import { localList, create as dbCreate, update as dbUpdate, remove as dbRemove } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import Sheet from "@/components/admin/Sheet";
import Budgets from "@/components/admin/Budgets";
import DailySpendTrend from "@/components/admin/DailySpendTrend";
import Pots from "@/components/admin/Pots";
import { loadPots, potKey } from "@/lib/pots";
import { useSaveFlash } from "@/lib/useSaveFlash";
import RecurringDue from "@/components/admin/RecurringDue";
import SwipeToDelete from "@/components/admin/SwipeToDelete";

const ACCOUNT_COLORS: Record<string, string> = {
  momo: "#f5b301",
  bank: "var(--os-accent)",
  cash: "var(--os-pos)",
};

const ACCOUNT_LABELS: Record<AccountKey, string> = {
  momo: "MoMo",
  bank: "Bank",
  cash: "Cash",
};

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function computeFlow(txns: TransactionPlain[]): CashFlow {
  return cashFlow(txns.map((plain) => ({ plain })));
}

const EMPTY_FORM: {
  date: string;
  type: "in" | "out";
  source: string;
  amount: number;
  account: AccountKey;
  kind: TransactionKind;
  inflowKind: "" | TransactionKind;
  category: string;
  note: string;
} = {
  date: localToday(),
  type: "out",
  source: "",
  amount: 0,
  account: "momo",
  kind: "expense",
  inflowKind: "",
  category: DEFAULT_CATEGORY,
  note: "",
};

const PAGE_SIZE = 50;

const EMPTY_TRANSFER: { date: string; from: AccountKey; to: AccountKey; amount: number; note: string } = {
  date: new Date().toISOString().split("T")[0],
  from: "momo",
  to: "bank",
  amount: 0,
  note: "",
};

function newTransferId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  return c?.randomUUID ? c.randomUUID() : `tr-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

type CoreAccount = "momo" | "bank" | "cash";
const CORE: CoreAccount[] = ["momo", "bank", "cash"];
const ACCOUNT_ICONS: Record<CoreAccount, string> = { momo: "fa-mobile-screen", bank: "fa-building-columns", cash: "fa-wallet" };
const TYPE_CHIPS = [
  { v: "all", label: "All", icon: null },
  { v: "in", label: "Income", icon: "fa-arrow-down" },
  { v: "out", label: "Expenses", icon: "fa-arrow-up" },
  { v: "transfer", label: "Transfers", icon: "fa-right-left" },
] as const;

/** Consecutive rows sharing a date, in the order given (rows arrive newest first). */
function groupByDay<T extends { row: { date: string } }>(items: T[]): { date: string; items: T[] }[] {
  const groups: { date: string; items: T[] }[] = [];
  for (const it of items) {
    const last = groups.at(-1);
    if (last && last.date === it.row.date) last.items.push(it);
    else groups.push({ date: it.row.date, items: [it] });
  }
  return groups;
}

function dayLabel(date: string): string {
  const today = new Date();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (date === iso(today)) return "Today";
  const y = new Date(today);
  y.setDate(y.getDate() - 1);
  if (date === iso(y)) return "Yesterday";
  return new Date(`${date}T00:00:00`).toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" });
}

export default function FinanceClient() {
  const [rows, setRows] = useState<TransactionRow[]>([]);
  const [decrypted, setDecrypted] = useState<TransactionPlain[]>([]);
  const [flow, setFlow] = useState<CashFlow | null>(null);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [filterType, setFilterType] = useState<"all" | "in" | "out" | "transfer">("all");
  const [filterAccount, setFilterAccount] = useState<"all" | "momo" | "bank" | "cash">("all");
  const [filterCategory, setFilterCategory] = useState("all");
  const [filterSearch, setFilterSearch] = useState("");
  const [filterFrom, setFilterFrom] = useState("");
  const [filterTo, setFilterTo] = useState("");
  const [balAccount, setBalAccount] = useState<TransactionPlain["account"]>("momo");
  const [balAmount, setBalAmount] = useState<number | "">("");
  const [logBalAdjustment, setLogBalAdjustment] = useState(true);
  const [balSaving, setBalSaving] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const balFlash = useSaveFlash();
  const [balError, setBalError] = useState("");
  const [accountBalances, setAccountBalances] = useState<Record<string, number>>({ momo: 0, bank: 0, cash: 0 });
  const [showAdd, setShowAdd] = useState(false);
  const addFlash = useSaveFlash();
  const [showTransfer, setShowTransfer] = useState(false);
  const [transferForm, setTransferForm] = useState({ ...EMPTY_TRANSFER, fee: "" });
  const [transferSaving, setTransferSaving] = useState(false);
  const transferFlash = useSaveFlash();
  const [transferError, setTransferError] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showFilters, setShowFilters] = useState(false);

  // Home links here with ?add=1 or ?transfer=1 to open the matching sheet.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.has("add")) setShowAdd(true);
    if (q.has("transfer")) setShowTransfer(true);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    await Promise.all([ensurePulled("transactions"), ensurePulled("account_balances"), ensurePulled("pots"), ensurePulled("savings_transfers")]);

    const [allTxns, balRows, potsList] = await Promise.all([
      localList<TransactionRow>("transactions"),
      localList<{ account: string; amount: number }>("account_balances"),
      loadPots(),
    ]);

    const txnRows = [...allTxns].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    const plains: TransactionPlain[] = [];
    for (const row of txnRows) {
      try {
        plains.push(JSON.parse(row.encrypted_data) as TransactionPlain);
      } catch (err) {
        plains.push({
          type: "out",
          source: "[Parse Error]",
          amount: 0,
          account: "cash",
          note: `Corrupt record: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    setRows(txnRows);
    setDecrypted(plains);
    setFlow(computeFlow(plains));

    // Account balances (from dedicated table + live active pots)
    const bals: Record<string, number> = { momo: 0, bank: 0, cash: 0 };
    for (const row of balRows) {
      bals[row.account] = Number(row.amount) || 0;
    }
    const archivedPotKeys = new Set(potsList.filter((p) => p.archived).map((p) => potKey(p.id)));
    for (const k of archivedPotKeys) delete bals[k];
    for (const pot of potsList) {
      if (!pot.archived) bals[potKey(pot.id)] = pot.balance;
    }
    setAccountBalances(bals);

    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["transactions", "account_balances", "pots", "savings_transfers"], load);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError("");

    const plain: TransactionPlain = {
      type: form.type,
      source: form.source,
      amount: Number(form.amount),
      account: form.account,
      ...(form.type === "out"
        ? { kind: form.kind, category: form.kind === "expense" ? form.category : undefined }
        : form.inflowKind
          ? { kind: form.inflowKind }
          : {}),
      note: form.note,
    };

    try {
      const newRow = await dbCreate("transactions", {
        date: form.date,
        encrypted_data: JSON.stringify(plain),
      }) as unknown as TransactionRow;

      const delta = plain.type === "in" ? plain.amount : -plain.amount;
      const updatedBalance = await adjustAccountBalance(plain.account, delta);

      const nextRows = [newRow, ...rows];
      const nextDecrypted = [plain, ...decrypted];
      setRows(nextRows);
      setDecrypted(nextDecrypted);
      setAccountBalances(prev => ({ ...prev, [plain.account]: updatedBalance }));
      setFlow(computeFlow(nextDecrypted));

      setForm({ ...EMPTY_FORM, date: localToday() });
      addFlash.flash();
      setShowAdd(false);
    } catch (err) {
      console.error("Failed to add transaction:", err);
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  /** Move money between two of your own accounts.
   *  Recorded as two linked legs (an out on the source, an in on the destination)
   *  so each account balance moves correctly while overall cash flow is unchanged. */
  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    const amount = Number(transferForm.amount);

    if (!(amount > 0)) {
      setTransferError("Enter an amount greater than zero.");
      return;
    }
    if (transferForm.from === transferForm.to) {
      setTransferError("Pick two different accounts.");
      return;
    }

    setTransferSaving(true);
    setTransferError("");

    try {
      const { from, to, date, note } = transferForm;
      const transferId = newTransferId();
      const source = `${ACCOUNT_LABELS[from]} → ${ACCOUNT_LABELS[to]}`;

      const outPlain: TransactionPlain = {
        type: "out", source, amount, account: from, note,
        transfer: { id: transferId, role: "from", counter: to },
      };
      const inPlain: TransactionPlain = {
        type: "in", source, amount, account: to, note,
        transfer: { id: transferId, role: "to", counter: from },
      };

      const outRow = await dbCreate("transactions", {
        date, encrypted_data: JSON.stringify(outPlain),
      }) as unknown as TransactionRow;
      const inRow = await dbCreate("transactions", {
        date, encrypted_data: JSON.stringify(inPlain),
      }) as unknown as TransactionRow;

      // A cash-out fee is real spending even though the transfer itself isn't,
      // so it is logged separately rather than buried in the moved amount.
      const fee = Number(transferForm.fee) || 0;
      if (fee > 0) {
        await dbCreate("transactions", {
          date,
          encrypted_data: JSON.stringify({
            type: "out", source: `${ACCOUNT_LABELS[from]} → ${ACCOUNT_LABELS[to]} fee`,
            amount: fee, account: from, kind: "expense", category: "fees", note,
          } satisfies TransactionPlain),
        });
      }

      const fromBalance = await adjustAccountBalance(from, -(amount + fee));
      const toBalance = await adjustAccountBalance(to, amount);

      // --- LOCAL STATE MUTATION (rows/decrypted stay index-parallel) ---
      const nextRows = [outRow, inRow, ...rows];
      const nextDecrypted = [outPlain, inPlain, ...decrypted];
      setRows(nextRows);
      setDecrypted(nextDecrypted);
      setAccountBalances(prev => ({ ...prev, [from]: fromBalance, [to]: toBalance }));
      setFlow(computeFlow(nextDecrypted));

      setTransferForm({ ...EMPTY_TRANSFER, date: localToday(), fee: "" });
      transferFlash.flash();
      setShowTransfer(false);
    } catch (err) {
      console.error("Failed to record transfer:", err);
      setTransferError(err instanceof Error ? err.message : String(err));
    } finally {
      setTransferSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      const idx = rows.findIndex((r) => r.id === id);
      if (idx === -1) throw new Error("Target transaction not found in local client state.");

      const plain = decrypted[idx];

      const targets = [idx];
      if (plain.transfer) {
        for (let i = 0; i < decrypted.length; i++) {
          if (i !== idx && decrypted[i].transfer?.id === plain.transfer.id) targets.push(i);
        }
      }

      const updatedBalances: Record<string, number> = {};
      for (const t of targets) {
        const p = decrypted[t];
        await dbRemove("transactions", rows[t].id);
        const reverseDelta = p.type === "in" ? -p.amount : p.amount;
        updatedBalances[p.account] = await adjustAccountBalance(p.account, reverseDelta);
      }

      const dropped = new Set(targets);
      const nextRows = rows.filter((_, i) => !dropped.has(i));
      const nextDecrypted = decrypted.filter((_, i) => !dropped.has(i));
      setRows(nextRows);
      setDecrypted(nextDecrypted);
      setAccountBalances(prev => ({ ...prev, ...updatedBalances }));
      setFlow(computeFlow(nextDecrypted));
    } catch (err) {
      console.error("Failed to delete transaction:", err);
      setBalError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleteId(null);
    }
  }

  async function handleSetBalance(e: React.FormEvent) {
    e.preventDefault();
    if (balAmount === "" || Number(balAmount) < 0) return;
    setBalSaving(true);
    setBalError("");

    try {
      const targetAmount = Number(balAmount);
      const prevAmount = Number(accountBalances[balAccount]) || 0;
      const diff = Math.round((targetAmount - prevAmount) * 100) / 100;

      const balances = await localList<{ id: string; account: string }>("account_balances");
      const existing = balances.find((b) => b.account === balAccount);
      if (existing) {
        await dbUpdate("account_balances", existing.id, { amount: targetAmount });
      } else {
        await dbCreate("account_balances", { account: balAccount, amount: targetAmount });
      }

      // Optionally log an explicit adjustment entry so balances & ledger stay reconciled
      // without ever affecting earned income or spending totals.
      if (logBalAdjustment && Math.abs(diff) >= 0.01) {
        const adjPlain: TransactionPlain = {
          type: diff > 0 ? "in" : "out",
          source: `Balance adjustment (${ACCOUNT_LABELS[balAccount as CoreAccount] ?? balAccount})`,
          amount: Math.abs(diff),
          account: balAccount,
          kind: "adjustment",
          note: `Reconciled from ₵${prevAmount.toLocaleString()} to ₵${targetAmount.toLocaleString()}`,
        };
        const adjRow = await dbCreate("transactions", {
          date: localToday(),
          encrypted_data: JSON.stringify(adjPlain),
        }) as unknown as TransactionRow;
        const nextRows = [adjRow, ...rows];
        const nextDecrypted = [adjPlain, ...decrypted];
        setRows(nextRows);
        setDecrypted(nextDecrypted);
        setFlow(computeFlow(nextDecrypted));
      }

      setAccountBalances(prev => ({
        ...prev,
        [balAccount]: targetAmount,
      }));
      setBalAmount("");
      balFlash.flash();
    } catch (err) {
      setBalError(err instanceof Error ? err.message : "Failed to save balance.");
    } finally {
      setBalSaving(false);
    }
  }

  async function handleReconcileDrift(drift: number) {
    if (Math.abs(drift) < 0.01) return;
    setReconciling(true);
    setBalError("");
    try {
      const adjPlain: TransactionPlain = {
        type: drift > 0 ? "in" : "out",
        source: "Opening / reconciliation adjustment",
        amount: Math.round(Math.abs(drift) * 100) / 100,
        account: "momo",
        kind: "adjustment",
        note: "Logged to reconcile ledger with actual account balances (does not affect income or spending)",
      };
      const adjRow = await dbCreate("transactions", {
        date: localToday(),
        encrypted_data: JSON.stringify(adjPlain),
      }) as unknown as TransactionRow;
      const nextRows = [adjRow, ...rows];
      const nextDecrypted = [adjPlain, ...decrypted];
      setRows(nextRows);
      setDecrypted(nextDecrypted);
      setFlow(computeFlow(nextDecrypted));
    } catch (err) {
      setBalError(err instanceof Error ? err.message : "Failed to log reconciliation adjustment.");
    } finally {
      setReconciling(false);
    }
  }


  function getFilteredRows() {
    const results: { row: TransactionRow; plain: TransactionPlain; idx: number }[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const plain = decrypted[i];
      if (filterType === "transfer") {
        if (!plain.transfer) continue;
      } else if (filterType !== "all") {
        // Income/expense views exclude transfer legs — they aren't real inflow/outflow.
        if (plain.transfer || plain.type !== filterType) continue;
      }
      if (filterAccount !== "all" && plain.account !== filterAccount) continue;
      // Only spending carries a category. Income and transfers have none, so a
      // category filter excludes them rather than guessing one from their text.
      if (filterCategory !== "all") {
        if (!isSpending(plain)) continue;
        if (categoryOf(plain) !== filterCategory) continue;
      }
      if (filterFrom && row.date < filterFrom) continue;
      if (filterTo && row.date > filterTo) continue;
      if (filterSearch) {
        const q = filterSearch.toLowerCase();
        if (!plain.source.toLowerCase().includes(q) && !(plain.note ?? "").toLowerCase().includes(q)) continue;
      }
      results.push({ row, plain, idx: i });
    }
    return results;
  }

  const filteredRows = getFilteredRows();
  const spendable = CORE.reduce((sum, a) => sum + (Number(accountBalances[a]) || 0), 0);
  // 600+ rows rendered twice (table + mobile list) is a lot of DOM for a page
  // nobody scrolls to the bottom of. Show a page at a time.
  const visibleRows = filteredRows.slice(0, visibleCount);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Wallet</h1>
        <p className="admin-page-sub">Income, spending and balances across MoMo, bank and cash.</p>
      </div>

      {/* The wallet card: what you can spend right now, split by account. */}
      <section className="os-hero os-hero-card os-wallet">
        <div className="os-hero-top">
          <span className="os-hero-label">Spendable cash</span>
          <span className="os-hero-chip"><i className="fas fa-circle" style={{ fontSize: ".45rem" }} />Active</span>
        </div>
        <div className="os-hero-amount">
          {spendable < 0 ? "−" : ""}₵{Math.abs(spendable).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
        </div>
        <div className="os-hero-split os-hero-split--three">
          {CORE.map((acct) => (
            <div key={acct}>
              <span>{ACCOUNT_LABELS[acct]}</span>
              <strong>{(accountBalances[acct] ?? 0) < 0 ? "−" : ""}₵{Math.abs(accountBalances[acct] ?? 0).toLocaleString()}</strong>
            </div>
          ))}
        </div>
      </section>

      <nav className="os-actions" aria-label="Wallet actions">
        <button type="button" className="os-action" onClick={() => setShowAdd(true)}>
          <span className="os-action-icon"><i className="fas fa-plus" /></span>Add
        </button>
        <button type="button" className="os-action" onClick={() => { setTransferError(""); setShowTransfer(true); }}>
          <span className="os-action-icon"><i className="fas fa-right-left" /></span>Transfer
        </button>
        <a className="os-action" href="#accounts">
          <span className="os-action-icon"><i className="fas fa-sliders" /></span>Balances
        </a>
        <a className="os-action" href="#history">
          <span className="os-action-icon"><i className="fas fa-clock-rotate-left" /></span>History
        </a>
      </nav>

      <RecurringDue />

      {flow && (
        <div className="os-kpis" style={{ marginTop: "1.1rem" }}>
          <div className="os-kpi">
            <span><i className="fas fa-arrow-down" style={{ color: "var(--os-pos)" }} />Income</span>
            <strong className="os-amount" style={{ color: "var(--os-pos)" }}>₵{flow.income.toLocaleString()}</strong>
            <small className="os-kpi-note">Earned only</small>
          </div>
          <div className="os-kpi">
            <span><i className="fas fa-arrow-up" style={{ color: "var(--os-neg)" }} />Spent</span>
            <strong className="os-amount">₵{flow.spending.toLocaleString()}</strong>
            {flow.debtRepaid > 0 && (
              <small className="os-kpi-note">₵{flow.debtRepaid.toLocaleString()} debt repaid</small>
            )}
          </div>
          <div className="os-kpi">
            <span><i className="fas fa-piggy-bank" style={{ color: "var(--os-c2)" }} />Set aside</span>
            <strong className="os-amount" style={{ color: "var(--os-c2)" }}>₵{flow.totalSetAside.toLocaleString()}</strong>
            <small className="os-kpi-note">
              {flow.savingsRatePct != null ? `${flow.savingsRatePct}% savings rate` : "Saved + invested"}
            </small>
          </div>
          <div className="os-kpi">
            <span><i className="fas fa-wallet" style={{ color: "var(--os-accent)" }} />Surplus</span>
            <strong className="os-amount" style={{ color: flow.surplus >= 0 ? "var(--os-pos)" : "var(--os-neg)" }}>
              {flow.surplus < 0 ? "−" : "+"}₵{Math.abs(flow.surplus).toLocaleString()}
            </strong>
            <small className="os-kpi-note">
              Net cash Δ {flow.netLiquidChange < 0 ? "−" : "+"}₵{Math.abs(flow.netLiquidChange).toLocaleString()}
            </small>
          </div>
        </div>
      )}

      <Budgets />

      <DailySpendTrend />

      <Pots onChange={() => load()} />

      {/* Account Balances + Set Balance */}
      <div id="accounts" className="glass-card" style={{ padding: "1.25rem", marginBottom: "1.5rem", scrollMarginTop: "80px" }}>
        <div className="os-chart-head">
          <div>
            <h3 className="os-chart-title">Account balances</h3>
            <p className="os-chart-sub">Update a balance when it drifts from your real account. Adjustments never inflate income or spending.</p>
          </div>
          <button
            className="btn btn-outline"
            style={{ fontSize: "0.82rem", padding: "0.4rem 1rem" }}
            onClick={() => { setTransferError(""); setShowTransfer(true); }}
          >
            <i className="fas fa-right-left" style={{ marginRight: "0.4rem" }} />Transfer
          </button>
        </div>
        <div className="os-accounts os-accounts--three" style={{ marginBottom: "1.1rem" }}>
          {CORE.map((acct) => (
            <div key={acct} className="os-account">
              <span className="os-account-icon" style={{ color: ACCOUNT_COLORS[acct] }}><i className={`fas ${ACCOUNT_ICONS[acct]}`} /></span>
              <span className="os-account-label">{ACCOUNT_LABELS[acct]}</span>
              <strong className={`os-amount${(accountBalances[acct] ?? 0) < 0 ? " neg" : ""}`}>
                {(accountBalances[acct] ?? 0) < 0 ? "−" : ""}₵{Math.abs(accountBalances[acct] ?? 0).toLocaleString()}
              </strong>
            </div>
          ))}
        </div>
        <form onSubmit={handleSetBalance} style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ fontSize: "0.85rem", color: "var(--text-muted)", fontWeight: 600 }}>Set balance:</span>
          <select className="form-control" style={{ width: "auto" }} value={balAccount} onChange={(e) => setBalAccount(e.target.value as TransactionPlain["account"])}>
            <option value="momo">MoMo</option>
            <option value="bank">Bank</option>
            <option value="cash">Cash</option>
          </select>
          <input type="number" className="form-control" style={{ width: 140 }} placeholder="Amount (₵)" min="0" step="0.01" value={balAmount} onChange={(e) => setBalAmount(e.target.value === "" ? "" : Number(e.target.value))} required />
          <button type="submit" className="btn btn-primary" disabled={balSaving} style={{ fontSize: "0.85rem" }}>
            {balSaving
              ? <i className="fas fa-circle-notch fa-spin" />
              : balFlash.saved
                ? <><i className="fas fa-check" style={{ marginRight: "0.35rem" }} />Saved</>
                : "Set"}
          </button>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.78rem", color: "var(--os-muted)", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={logBalAdjustment}
              onChange={(e) => setLogBalAdjustment(e.target.checked)}
            />
            Record difference as Adjustment entry
          </label>
        </form>
        {balError && (
          <p style={{ color: "var(--os-neg)", fontSize: "0.85rem", marginTop: "0.75rem" }}>
            <i className="fas fa-exclamation-triangle" style={{ marginRight: "0.4rem" }} />{balError}
          </p>
        )}
      </div>

      {/* Reconciliation check: stored balances vs exact ledger netLiquidChange */}
      {flow && (() => {
        const storedLiquid = Math.round(Object.values(accountBalances).reduce((sum, v) => sum + (Number(v) || 0), 0) * 100) / 100;
        const impliedLiquid = flow.netLiquidChange;
        const drift = Math.round((storedLiquid - impliedLiquid) * 100) / 100;
        if (Math.abs(drift) < 1) return null;

        return (
          <div className="glass-card recon-card">
            <div className="recon-head">
              <i className="fas fa-scale-unbalanced" />
              <span>Balances and ledger disagree by ₵{Math.abs(drift).toLocaleString()}</span>
            </div>
            <div className="recon-rows">
              <div><span>Balances say (cash + pots)</span><strong>₵{storedLiquid.toLocaleString()}</strong></div>
              <div><span>Ledger implies</span><strong>{impliedLiquid < 0 ? "−" : ""}₵{Math.abs(impliedLiquid).toLocaleString()}</strong></div>
              {(flow.adjustmentsIn > 0 || flow.adjustmentsOut > 0) && (
                <div>
                  <span>Logged adjustments</span>
                  <strong>{flow.adjustments >= 0 ? "+" : "−"}₵{Math.abs(flow.adjustments).toLocaleString()}</strong>
                </div>
              )}
            </div>
            <p className="recon-note">
              {drift > 0
                ? "You hold more than your logged transactions account for — usually an opening balance before you started tracking, or an unlogged inflow."
                : "You hold less than your logged transactions account for — usually unlogged spending or a manual balance reset."}
              {" "}Logging a reconciliation adjustment brings both numbers into agreement without changing income or spending.
            </p>
            <button
              type="button"
              className="btn btn-outline"
              style={{ marginTop: "0.75rem", fontSize: "0.8rem", padding: "0.4rem 0.9rem" }}
              disabled={reconciling}
              onClick={() => handleReconcileDrift(drift)}
            >
              {reconciling ? (
                <><i className="fas fa-circle-notch fa-spin" style={{ marginRight: "0.35rem" }} />Reconciling…</>
              ) : (
                <><i className="fas fa-check-double" style={{ marginRight: "0.35rem" }} />Reconcile with {drift > 0 ? "+" : "−"}₵{Math.abs(drift).toLocaleString()} Adjustment</>
              )}
            </button>
          </div>
        );
      })()}

      <div id="history" className="glass-card os-history" style={{ padding: 0, overflow: "hidden", scrollMarginTop: "80px" }}>
        <div className="os-history-head">
          <div className="os-chart-head" style={{ marginBottom: ".85rem" }}>
            <h3 className="os-chart-title">Transaction history</h3>
            <div style={{ display: "flex", gap: ".5rem" }}>
              <button
                type="button"
                className={`btn btn-outline os-icon-btn${showFilters ? " active" : ""}`}
                onClick={() => setShowFilters((v) => !v)}
                aria-expanded={showFilters}
                title="More filters"
              >
                <i className="fas fa-sliders" />
              </button>
              <button
                onClick={() => {
                  const filtered = getFilteredRows();
                  exportCsv(
                    `transactions-${new Date().toISOString().split("T")[0]}`,
                    ["Date", "Type", "Source", "Account", "Category", "Amount", "Note"],
                    filtered.map(({ row, plain }) => [
                      row.date,
                      plain.transfer ? `transfer-${plain.transfer.role === "from" ? "out" : "in"}` : plain.type,
                      plain.source,
                      plain.account,
                      isSpending(plain) ? CATEGORY_BY_ID[categoryOf(plain)]?.label ?? "" : "",
                      plain.amount,
                      plain.note ?? "",
                    ])
                  );
                }}
                className="btn btn-outline os-icon-btn"
                disabled={rows.length === 0}
                title="Export CSV"
              >
                <i className="fas fa-download" />
              </button>
            </div>
          </div>

          <label className="os-search">
            <i className="fas fa-magnifying-glass" />
            <input placeholder="Search transactions" value={filterSearch} onChange={(e) => setFilterSearch(e.target.value)} />
          </label>

          <div className="os-chips" role="tablist" aria-label="Transaction type">
            {TYPE_CHIPS.map((c) => (
              <button
                key={c.v}
                type="button"
                role="tab"
                aria-selected={filterType === c.v}
                className={`os-chip${filterType === c.v ? " active" : ""}`}
                onClick={() => setFilterType(c.v)}
              >
                {c.icon && <i className={`fas ${c.icon}`} />}{c.label}
              </button>
            ))}
          </div>

          {showFilters && (
            <div className="os-filter-row">
              <select className="form-control" value={filterAccount} onChange={(e) => setFilterAccount(e.target.value as typeof filterAccount)}>
                <option value="all">All accounts</option>
                <option value="momo">MoMo</option>
                <option value="bank">Bank</option>
                <option value="cash">Cash</option>
              </select>
              <select className="form-control" value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)} title="Spending category">
                <option value="all">All categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
              <input type="date" className="form-control" value={filterFrom} onChange={(e) => setFilterFrom(e.target.value)} title="From date" />
              <input type="date" className="form-control" value={filterTo} onChange={(e) => setFilterTo(e.target.value)} title="To date" />
            </div>
          )}
          {(filterType !== "all" || filterAccount !== "all" || filterCategory !== "all" || filterSearch || filterFrom || filterTo) && (
            <button type="button" className="os-clear" onClick={() => { setFilterType("all"); setFilterAccount("all"); setFilterCategory("all"); setFilterSearch(""); setFilterFrom(""); setFilterTo(""); }}>
              <i className="fas fa-xmark" /> Clear filters
            </button>
          )}
        </div>
        {loading ? (
          <div style={{ padding: "1.5rem" }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="skeleton sk-line" style={{ width: `${90 - i * 10}%`, marginBottom: "1rem" }} />
            ))}
          </div>
        ) : filteredRows.length === 0 ? (
          <div style={{ padding: "3rem", textAlign: "center", color: "var(--text-muted)" }}>
            {rows.length === 0
              ? "No transactions yet. Add your first one above."
              : "No transactions match your filters."}
          </div>
        ) : (
          <>
            <div className="lg-show-desktop admin-table-wrap" style={{ borderRadius: 0, border: "none" }}>
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Type</th>
                    <th>Source / Purpose</th>
                    <th>Account</th>
                    <th style={{ textAlign: "right" }}>Amount</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map(({ row, plain: t }) => (
                    <tr key={row.id}>
                      <td data-label="Date">{row.date}</td>
                      <td data-label="Type">
                        {t.transfer ? (
                          <span className="badge-transfer">⇄ {t.transfer.role === "from" ? "SENT" : "RECEIVED"}</span>
                        ) : (
                          <span className={t.type === "in" ? "badge-in" : "badge-out"}>
                            {transactionKindLabel(t)}
                          </span>
                        )}
                      </td>
                      <td data-label="Source">
                        {t.source}
                        {isSpending(t) && (() => {
                          const c = CATEGORY_BY_ID[categoryOf(t)];
                          if (!c) return null;
                          return (
                            <span className="txn-cat" style={{ color: c.color, background: `${c.color}18` }}>
                              <i className={c.icon} />{c.label}
                            </span>
                          );
                        })()}
                      </td>
                      <td data-label="Account" style={{ textTransform: "uppercase", fontSize: "0.8rem", color: ACCOUNT_COLORS[t.account] }}>
                        {t.account}
                      </td>
                      <td data-label="Amount" style={{ textAlign: "right", fontWeight: 600, color: t.transfer ? "var(--text-muted)" : undefined }}>
                        ₵{t.amount.toLocaleString()}
                      </td>
                      <td>
                        {deleteId === row.id ? (
                          <div style={{ display: "flex", gap: "0.5rem" }}>
                            <button onClick={() => handleDelete(row.id)} style={{ color: "var(--accent)", background: "none", border: "none", cursor: "pointer", fontSize: "0.85rem" }}>Confirm</button>
                            <button onClick={() => setDeleteId(null)} style={{ color: "var(--text-muted)", background: "none", border: "none", cursor: "pointer", fontSize: "0.85rem" }}>Cancel</button>
                          </div>
                        ) : (
                          <button onClick={() => setDeleteId(row.id)} style={{ color: "var(--text-muted)", background: "none", border: "none", cursor: "pointer", padding: "0.25rem" }}>
                            <i className="fas fa-trash-can" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="lg-show-mobile">
              {groupByDay(visibleRows).map(({ date, items }) => (
                <div key={date}>
                  <div className="os-day-head">{dayLabel(date)}</div>
                  {items.map(({ row, plain: t }) => {
                    const cat = isSpending(t) ? CATEGORY_BY_ID[categoryOf(t)] : undefined;
                    const icon = t.transfer ? "fas fa-right-left" : t.type === "in" ? "fas fa-arrow-down" : cat?.icon ?? "fas fa-receipt";
                    const tint = t.transfer ? "var(--os-muted)" : t.type === "in" ? "var(--os-pos)" : cat?.color ?? "var(--os-accent)";
                    return (
                      <SwipeToDelete key={row.id} onDelete={() => handleDelete(row.id)}>
                        <div className="os-row">
                          <span className="os-row-icon" style={{ color: tint, background: `color-mix(in srgb, ${tint} 14%, transparent)` }}>
                            <i className={icon} />
                          </span>
                          <div className="os-row-main">
                            <div className="os-row-title">{t.source || "—"}</div>
                            <div className="os-row-meta">
                              {cat?.label ?? transactionKindLabel(t)}
                              {" · "}{ACCOUNT_LABELS[t.account as AccountKey] ?? t.account}
                              {t.note ? ` · ${t.note}` : ""}
                            </div>
                          </div>
                          <span className={`os-row-amt ${t.transfer ? "muted" : t.type === "in" ? "pos" : "neg"}`}>
                            {t.transfer ? "" : t.type === "in" ? "+" : "−"}₵{t.amount.toLocaleString()}
                          </span>
                        </div>
                      </SwipeToDelete>
                    );
                  })}
                </div>
              ))}
            </div>
            <div style={{ padding: "0.75rem 1.5rem", borderTop: "1px solid var(--border)", fontSize: "0.8rem", color: "var(--text-muted)" }}>
              Showing {visibleRows.length} of {filteredRows.length}
              {filteredRows.length !== rows.length && ` (filtered from ${rows.length})`}
              {visibleRows.length < filteredRows.length && (
                <>
                  {" · "}
                  <button
                    onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
                    style={{
                      background: "none", border: "none", padding: 0, cursor: "pointer",
                      color: "var(--a-primary)", font: "inherit", fontWeight: 600,
                    }}
                  >
                    Show {Math.min(PAGE_SIZE, filteredRows.length - visibleRows.length)} more
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {/* Floating action button → opens the add-transaction sheet */}
      <button className="lg-fab" onClick={() => setShowAdd(true)} aria-label="Log transaction">
        <i className="fas fa-plus" />
      </button>

      <Sheet open={showAdd} onClose={() => { setShowAdd(false); setFormError(""); }} title="Log Transaction">
        <form onSubmit={handleAdd} style={{ display: "grid", gridTemplateColumns: "1fr", gap: "0.85rem" }}>
          <input type="date" className="form-control" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} required />
          <select className="form-control" value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as "in" | "out" }))}>
            <option value="out">Money out</option>
            <option value="in">Money in</option>
          </select>

          {form.type === "in" && (
            <div className="kind-picker">
              <button
                type="button"
                className={`kind-chip${form.inflowKind === "" ? " active" : ""}`}
                style={form.inflowKind === "" ? { borderColor: "var(--os-pos)", color: "var(--os-pos)", background: "rgba(16,185,129,0.12)" } : undefined}
                onClick={() => setForm((f) => ({ ...f, inflowKind: "" }))}
              >
                Earned income
              </button>
              {INFLOW_KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`kind-chip${form.inflowKind === k ? " active" : ""}`}
                  style={form.inflowKind === k ? { borderColor: KIND_COLORS[k], color: KIND_COLORS[k], background: `${KIND_COLORS[k]}18` } : undefined}
                  onClick={() => setForm((f) => ({ ...f, inflowKind: k }))}
                >
                  {KIND_LABELS[k]}
                </button>
              ))}
            </div>
          )}

          {form.type === "out" && (
            <div className="kind-picker">
              {KINDS.map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`kind-chip${form.kind === k ? " active" : ""}`}
                  style={form.kind === k ? { borderColor: KIND_COLORS[k], color: KIND_COLORS[k], background: `${KIND_COLORS[k]}18` } : undefined}
                  onClick={() => setForm((f) => ({ ...f, kind: k }))}
                >
                  {KIND_LABELS[k]}
                </button>
              ))}
            </div>
          )}

          {form.type === "out" && form.kind === "expense" && (
            <select
              className="form-control"
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          )}

          <input type="text" className="form-control" placeholder="Source / Purpose" value={form.source} onChange={(e) => {
            const source = e.target.value;
            setForm((f) => ({
              ...f,
              source,
              category: f.category === DEFAULT_CATEGORY ? (guessCategory(source) ?? DEFAULT_CATEGORY) : f.category,
            }));
          }} required />
          <input type="number" className="form-control" placeholder="Amount (₵)" min="0" step="0.01" value={form.amount || ""} onChange={(e) => setForm((f) => ({ ...f, amount: Number(e.target.value) }))} required />
          <select className="form-control" value={form.account} onChange={(e) => setForm((f) => ({ ...f, account: e.target.value as TransactionPlain["account"] }))}>
            <option value="momo">MoMo</option>
            <option value="bank">Bank</option>
            <option value="cash">Cash</option>
          </select>
          <input type="text" className="form-control" placeholder="Note (optional)" value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
          {formError && (
            <p style={{ color: "var(--os-neg)", fontSize: "0.82rem", margin: 0 }}>
              <i className="fas fa-triangle-exclamation" style={{ marginRight: "0.35rem" }} />{formError}
            </p>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving || addFlash.saved}
            style={{ marginTop: "0.25rem" }}
          >
            {saving
              ? <i className="fas fa-circle-notch fa-spin" />
              : addFlash.saved
                ? <><i className="fas fa-check" style={{ marginRight: "0.35rem" }} />Saved</>
                : "Add Transaction"}
          </button>
        </form>
      </Sheet>

      <Sheet
        open={showTransfer}
        onClose={() => { setShowTransfer(false); setTransferForm({ ...EMPTY_TRANSFER, fee: "" }); setTransferError(""); }}
        title="Transfer Between Accounts"
      >
        <form onSubmit={handleTransfer} style={{ display: "grid", gridTemplateColumns: "1fr", gap: "0.85rem" }}>
          <input
            type="date"
            className="form-control"
            value={transferForm.date}
            onChange={(e) => setTransferForm((f) => ({ ...f, date: e.target.value }))}
            required
          />
          <label style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>From</label>
          <select
            className="form-control"
            value={transferForm.from}
            onChange={(e) => setTransferForm((f) => ({ ...f, from: e.target.value as AccountKey }))}
          >
            {(["momo", "bank", "cash"] as AccountKey[]).map((a) => (
              <option key={a} value={a}>
                {ACCOUNT_LABELS[a]} — ₵{(accountBalances[a] ?? 0).toLocaleString()}
              </option>
            ))}
          </select>
          <label style={{ fontSize: "0.8rem", color: "var(--text-muted)", fontWeight: 600 }}>To</label>
          <select
            className="form-control"
            value={transferForm.to}
            onChange={(e) => setTransferForm((f) => ({ ...f, to: e.target.value as AccountKey }))}
          >
            {(["momo", "bank", "cash"] as AccountKey[]).map((a) => (
              <option key={a} value={a}>
                {ACCOUNT_LABELS[a]} — ₵{(accountBalances[a] ?? 0).toLocaleString()}
              </option>
            ))}
          </select>
          <input
            type="number"
            className="form-control"
            placeholder="Amount (₵)"
            min="0"
            step="0.01"
            value={transferForm.amount || ""}
            onChange={(e) => setTransferForm((f) => ({ ...f, amount: Number(e.target.value) }))}
            required
          />
          <input
            type="number"
            className="form-control"
            placeholder="Cash-out fee (₵, optional)"
            min="0"
            step="0.01"
            value={transferForm.fee}
            onChange={(e) => setTransferForm((f) => ({ ...f, fee: e.target.value }))}
            title="Logged as its own expense — the fee is spending, the transfer isn't"
          />
          <input
            type="text"
            className="form-control"
            placeholder="Note (optional)"
            value={transferForm.note}
            onChange={(e) => setTransferForm((f) => ({ ...f, note: e.target.value }))}
          />
          <p style={{ fontSize: "0.78rem", color: "var(--text-muted)", margin: 0 }}>
            <i className="fas fa-circle-info" style={{ marginRight: "0.4rem" }} />
            Moves the balance between accounts. It won&apos;t count as income or expense.
          </p>
          {transferError && (
            <p style={{ color: "#ef4444", fontSize: "0.85rem", margin: 0 }}>
              <i className="fas fa-exclamation-triangle" style={{ marginRight: "0.4rem" }} />{transferError}
            </p>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={transferSaving || transferForm.from === transferForm.to}
            style={{ marginTop: "0.25rem" }}
          >
            {transferSaving
              ? <i className="fas fa-circle-notch fa-spin" />
              : transferFlash.saved
                ? <><i className="fas fa-check" style={{ marginRight: "0.35rem" }} />Saved</>
                : "Transfer"}
          </button>
        </form>
      </Sheet>
    </div>
  );
}
