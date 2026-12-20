"use client";

import { useState } from "react";
import { create as dbCreate, update as dbUpdate } from "@/lib/data/repo";
import { adjustAccountBalance } from "@/lib/supabase/utils";
import { positionOf, sortTrades, cashFlowOf, type Trade } from "@/lib/trades";
import { useSaveFlash } from "@/lib/useSaveFlash";
import type { InvestmentRow, InvestmentPlain, TransactionPlain, AccountKey } from "@/lib/types/finance";

interface Props {
  row: InvestmentRow;
  plain: InvestmentPlain;
  onChange: () => void;
}

const ACCOUNTS: { key: AccountKey; label: string }[] = [
  { key: "momo", label: "MoMo" },
  { key: "bank", label: "Bank" },
  { key: "cash", label: "Cash" },
];

const today = () => new Date().toISOString().split("T")[0];

const EMPTY = {
  date: today(),
  side: "buy" as Trade["side"],
  units: "",
  price: "",
  fee: "",
  note: "",
  recordCash: true,
  account: "momo" as AccountKey,
};

export default function TradeLog({ row, plain, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ ...EMPTY });
  const [saving, setSaving] = useState(false);
  const tradeFlash = useSaveFlash();
  const [error, setError] = useState("");

  const trades = sortTrades(plain.trades ?? []);
  const position = positionOf(plain);
  const cur = plain.currency ?? "GHS";
  const sym = cur === "GHS" ? "₵" : cur === "USD" ? "$" : "";
  const fmt = (n: number) => `${sym}${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}${sym ? "" : ` ${cur}`}`;

  async function addTrade(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const units = Number(form.units);
    const price = Number(form.price);
    const fee = Number(form.fee) || 0;
    if (!units || units <= 0) return setError("Units must be greater than zero.");
    if (!price || price < 0) return setError("Price must be greater than zero.");
    if (form.side === "sell" && units > position.units + 1e-9) {
      return setError(`You only hold ${position.units} units.`);
    }

    setSaving(true);
    try {
      const trade: Trade = {
        id: crypto.randomUUID(),
        date: form.date || today(),
        side: form.side,
        units,
        price,
        ...(fee > 0 ? { fee } : {}),
        ...(form.note.trim() ? { note: form.note.trim() } : {}),
      };

      // A trade is also a cash movement. Recording both here keeps the ledger
      // and the portfolio from drifting apart, which is what happens when the
      // two are logged separately and one gets forgotten.
      if (form.recordCash && cur === "GHS") {
        const cash = cashFlowOf(trade);
        const label = `${form.side === "buy" ? "Bought" : "Sold"} ${units} ${row.ticker || plain.name}`;
        const txn = await dbCreate("transactions", {
          date: trade.date,
          encrypted_data: JSON.stringify({
            type: form.side === "buy" ? "out" : "in",
            source: label,
            amount: cash,
            account: form.account,
            ...(form.side === "buy" ? { kind: "investment" as const } : {}),
            note: form.note.trim(),
          } satisfies TransactionPlain),
        });
        trade.txnId = txn.id;
        await adjustAccountBalance(form.account, form.side === "buy" ? -cash : cash);
      }

      const next: InvestmentPlain = { ...plain, trades: [...(plain.trades ?? []), trade] };
      // Keep the legacy fields in step so anything still reading them agrees.
      const after = positionOf(next);
      next.shares_held = after.units;
      next.avg_cost = after.avgCost;

      await dbUpdate("investments", row.id, { encrypted_data: JSON.stringify(next) });
      setForm({ ...EMPTY, account: form.account });
      tradeFlash.flash();
      setAdding(false);
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the trade.");
    } finally {
      setSaving(false);
    }
  }

  async function removeTrade(trade: Trade) {
    if (!confirm(`Remove this ${trade.side} of ${trade.units} units? The linked cash entry, if any, stays in your ledger.`)) return;
    const next: InvestmentPlain = {
      ...plain,
      trades: (plain.trades ?? []).filter((t) => t.id !== trade.id),
    };
    const after = positionOf(next);
    next.shares_held = after.units;
    next.avg_cost = after.avgCost;
    await dbUpdate("investments", row.id, { encrypted_data: JSON.stringify(next) });
    onChange();
  }

  return (
    <div className="trade-log">
      <button className="trade-toggle" onClick={() => setOpen((o) => !o)}>
        <i className={`fas fa-chevron-${open ? "down" : "right"}`} />
        {trades.length === 0
          ? "No trades logged"
          : `${trades.length} trade${trades.length === 1 ? "" : "s"}`}
        {position.fromTrades && (
          <span className="trade-derived">
            · {position.units} units @ {fmt(position.avgCost)} avg
          </span>
        )}
      </button>

      {open && (
        <div className="trade-body">
          {trades.length === 0 && !adding && (
            <p className="trade-empty">
              Log your buys and sells here and the units held, average cost and realised
              profit are worked out for you — no more keeping them up to date by hand.
            </p>
          )}

          {trades.length > 0 && (
            <div className="trade-table-wrap">
              <table className="trade-table">
                <thead>
                  <tr>
                    <th>Date</th><th>Side</th><th className="num">Units</th>
                    <th className="num">Price</th><th className="num">Fee</th>
                    <th className="num">Cash</th><th />
                  </tr>
                </thead>
                <tbody>
                  {[...trades].reverse().map((t) => (
                    <tr key={t.id}>
                      <td>{t.date}</td>
                      <td>
                        <span className={`trade-side trade-${t.side}`}>
                          {t.side === "buy" ? "BUY" : "SELL"}
                        </span>
                      </td>
                      <td className="num">{t.units}</td>
                      <td className="num">{fmt(t.price)}</td>
                      <td className="num">{t.fee ? fmt(t.fee) : "—"}</td>
                      <td className="num" style={{ color: t.side === "buy" ? "#ef4444" : "#10b981" }}>
                        {t.side === "buy" ? "−" : "+"}{fmt(cashFlowOf(t))}
                      </td>
                      <td>
                        <button className="trade-remove" onClick={() => removeTrade(t)} aria-label="Remove trade">
                          <i className="fas fa-xmark" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {position.realised !== 0 && (
            <p className="trade-realised">
              Realised {position.realised >= 0 ? "profit" : "loss"}:{" "}
              <strong style={{ color: position.realised >= 0 ? "#10b981" : "#ef4444" }}>
                {position.realised >= 0 ? "+" : "−"}{fmt(position.realised)}
              </strong>{" "}
              already banked from sales.
            </p>
          )}

          {adding ? (
            <form className="trade-form" onSubmit={addTrade}>
              <div className="trade-side-toggle">
                {(["buy", "sell"] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    className={form.side === side ? `active ${side}` : ""}
                    onClick={() => setForm((f) => ({ ...f, side }))}
                  >
                    {side === "buy" ? "Buy" : "Sell"}
                  </button>
                ))}
              </div>

              <div className="trade-form-grid">
                <label>Date
                  <input type="date" className="form-control" value={form.date}
                    onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} required />
                </label>
                <label>Units
                  <input type="number" className="form-control" step="any" min="0" placeholder="0"
                    value={form.units}
                    onChange={(e) => setForm((f) => ({ ...f, units: e.target.value }))} required />
                </label>
                <label>Price per unit ({cur})
                  <input type="number" className="form-control" step="any" min="0" placeholder="0.00"
                    value={form.price}
                    onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} required />
                </label>
                <label>Fee / commission
                  <input type="number" className="form-control" step="any" min="0" placeholder="0.00"
                    value={form.fee}
                    onChange={(e) => setForm((f) => ({ ...f, fee: e.target.value }))} />
                </label>
              </div>

              <input type="text" className="form-control" placeholder="Note (optional)"
                value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />

              {cur === "GHS" ? (
                <div className="trade-cash">
                  <label className="trade-check">
                    <input type="checkbox" checked={form.recordCash}
                      onChange={(e) => setForm((f) => ({ ...f, recordCash: e.target.checked }))} />
                    Also record the {form.side === "buy" ? "payment" : "proceeds"} in Finance
                  </label>
                  {form.recordCash && (
                    <select className="form-control" value={form.account}
                      onChange={(e) => setForm((f) => ({ ...f, account: e.target.value as AccountKey }))}>
                      {ACCOUNTS.map((a) => <option key={a.key} value={a.key}>{a.label}</option>)}
                    </select>
                  )}
                </div>
              ) : (
                <p className="trade-note-fx">
                  Priced in {cur}, so the cash side isn&apos;t written to Finance — your accounts are
                  in cedis and the rate you actually got is the one that matters.
                </p>
              )}

              {error && <p className="trade-error"><i className="fas fa-triangle-exclamation" /> {error}</p>}

              <div className="trade-form-actions">
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving
                    ? <i className="fas fa-circle-notch fa-spin" />
                    : tradeFlash.saved ? <><i className="fas fa-check" style={{ marginRight: "0.35rem" }} />Saved</>
                    : `Log ${form.side}`}
                </button>
                <button type="button" className="btn btn-outline" onClick={() => { setAdding(false); setError(""); }}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <button className="btn btn-outline trade-add" onClick={() => setAdding(true)}>
              <i className="fas fa-plus" /> Log a trade
            </button>
          )}
        </div>
      )}
    </div>
  );
}
