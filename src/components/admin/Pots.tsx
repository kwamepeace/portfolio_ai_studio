"use client";

import { useState, useEffect, useCallback } from "react";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import {
  loadPots, createPot, updatePot, moveSavings, potsTotal, refreshPotsFromServer,
  POT_ROLE_LABELS, type Pot, type PotRole,
} from "@/lib/pots";
import { useSaveFlash } from "@/lib/useSaveFlash";
import { localList } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { CORE_ACCOUNTS, type CoreAccount } from "@/lib/types/finance";

const LABELS: Record<string, string> = { momo: "MoMo", bank: "Bank", cash: "Cash" };
const GHS = (n: number) =>
  `₵${Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const ROLE_HINTS: Record<PotRole, string> = {
  granary: "Liquid emergency rations only — never routine spending",
  sinking: "Planned 1–5 yr outlays (rent advance, equipment, fees)",
  seed: "Investable capital awaiting deployment into productive assets",
};

export default function Pots({ onChange }: { onChange?: () => void }) {
  const [pots, setPots] = useState<Pot[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState<Pot | null>(null);
  const [editingRole, setEditingRole] = useState<string | null>(null);
  const [granaryConfirm, setGranaryConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const moveFlash = useSaveFlash();
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  /** Pull pot data directly from the server, bypassing the local cache. */
  const refreshFromServer = useCallback(async () => {
    setRefreshing(true);
    try {
      const [list, bal] = await Promise.all([
        refreshPotsFromServer(),
        (async () => {
          await ensurePulled("account_balances");
          return localList<{ account: string; amount: number }>("account_balances");
        })(),
      ]);
      const map: Record<string, number> = {};
      for (const b of bal) map[b.account] = Number(b.amount) || 0;
      setPots(list);
      setBalances(map);
      onChange?.();
    } finally { setRefreshing(false); }
  }, [onChange]);

  const [newPot, setNewPot] = useState({ label: "", note: "", target: "", role: "granary" as PotRole });
  const [move, setMove] = useState({ direction: "in" as "in" | "out", account: "momo" as CoreAccount, amount: "" });

  const load = useCallback(async () => {
    setLoading(true);
    await ensurePulled("account_balances");
    const [list, bal] = await Promise.all([
      loadPots(),
      localList<{ account: string; amount: number }>("account_balances"),
    ]);
    const map: Record<string, number> = {};
    for (const b of bal) map[b.account] = Number(b.amount) || 0;
    setPots(list);
    setBalances(map);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["pots", "account_balances", "savings_transfers"], load);

  async function addPot(e: React.FormEvent) {
    e.preventDefault();
    if (!newPot.label.trim()) return;
    setBusy(true);
    try {
      await createPot({
        label: newPot.label.trim(),
        note: newPot.note.trim() || undefined,
        target: Number(newPot.target) || undefined,
        role: newPot.role,
      });
      setNewPot({ label: "", note: "", target: "", role: "granary" });
      setAdding(false);
      await load();
      onChange?.();
    } finally { setBusy(false); }
  }

  async function changeRole(pot: Pot, nextRole: PotRole) {
    setBusy(true);
    try {
      await updatePot(pot.id, {
        label: pot.label,
        note: pot.note,
        target: pot.target,
        icon: pot.icon,
        archived: pot.archived,
        role: nextRole,
      });
      setEditingRole(null);
      await load();
      onChange?.();
    } finally { setBusy(false); }
  }

  async function applyMove(e: React.FormEvent) {
    e.preventDefault();
    if (!moving) return;
    const amount = Number(move.amount);
    if (!amount || amount <= 0) return setError("Enter an amount above zero.");

    const isGranaryOut = move.direction === "out" && (moving.role ?? "granary") === "granary";
    if (isGranaryOut && !granaryConfirm) {
      setError("Confirm this is a genuine emergency before drawing from your Granary.");
      return;
    }

    const available = move.direction === "in" ? (balances[move.account] ?? 0) : moving.balance;
    if (amount > available) {
      setError(`Only ${GHS(available)} available in ${move.direction === "in" ? LABELS[move.account] : moving.label}.`);
      return;
    }

    setBusy(true);
    setError("");
    try {
      await moveSavings({
        pot: moving,
        direction: move.direction,
        account: move.account,
        amount,
        date: today(),
      });

      setMove({ direction: "in", account: "momo", amount: "" });
      setGranaryConfirm(false);
      moveFlash.flash();
      setMoving(null);
      await load();
      onChange?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not move the money.");
    } finally { setBusy(false); }
  }

  const activePots = pots.filter((p) => !p.archived);
  const total = potsTotal(pots);
  const granaryTotal = activePots.filter((p) => (p.role ?? "granary") === "granary").reduce((s, p) => s + p.balance, 0);
  const sinkingTotal = activePots.filter((p) => p.role === "sinking").reduce((s, p) => s + p.balance, 0);
  const seedTotal = activePots.filter((p) => p.role === "seed").reduce((s, p) => s + p.balance, 0);
  const needsGranaryGuard = moving && move.direction === "out" && (moving.role ?? "granary") === "granary";

  return (
    <div className="glass-card pots-card">
      <div className="pots-head">
        <div>
          <h3>
            <i className="fas fa-piggy-bank" style={{ color: "var(--a-primary)", marginRight: "0.5rem" }} />
            Savings pots
          </h3>
          <p>
            Keep a hard wall between <strong>Granary</strong> (emergency rations), <strong>Sinking Funds</strong> (planned expenses like rent), and <strong>Seed Reserve</strong> (investable capital).
          </p>
        </div>
        <div className="pots-total">
          <span>Set aside</span>
          <strong>{GHS(total)}</strong>
          <button
            className="btn btn-outline"
            style={{ fontSize: "0.72rem", padding: "0.2rem 0.6rem", marginTop: "0.25rem" }}
            onClick={refreshFromServer}
            disabled={refreshing}
            title="Pull latest balances from the server"
          >
            <i className={`fas fa-sync${refreshing ? " fa-spin" : ""}`} style={{ marginRight: "0.3rem" }} />
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {activePots.length > 0 && (
        <div className="pots-role-summary">
          <span>Granary: <strong>{GHS(granaryTotal)}</strong></span>
          <span>Sinking: <strong>{GHS(sinkingTotal)}</strong></span>
          <span>Seed: <strong>{GHS(seedTotal)}</strong></span>
        </div>
      )}

      {loading ? (
        <div className="skeleton" style={{ height: 60, borderRadius: 12, marginTop: "1rem" }} />
      ) : (
        <>
          {activePots.length > 0 && (
            <div className="pots-list">
              {activePots.map((pot) => {
                const pct = pot.target ? Math.min((pot.balance / pot.target) * 100, 100) : null;
                const role: PotRole = pot.role ?? "granary";
                return (
                  <div key={pot.id} className="pot-row">
                    <div className="pot-main">
                      <div className="pot-label">
                        {pot.label}
                        <button
                          type="button"
                          className={`pot-role-tag pot-role-${role}`}
                          onClick={() => setEditingRole(editingRole === pot.id ? null : pot.id)}
                          title="Click to change pot role"
                        >
                          {POT_ROLE_LABELS[role]}
                        </button>
                      </div>
                      {editingRole === pot.id && (
                        <div className="pot-role-switcher">
                          {(["granary", "sinking", "seed"] as PotRole[]).map((r) => (
                            <button
                              key={r}
                              type="button"
                              className={role === r ? "active" : ""}
                              disabled={busy}
                              onClick={() => changeRole(pot, r)}
                            >
                              {POT_ROLE_LABELS[r]}
                            </button>
                          ))}
                        </div>
                      )}
                      {pot.note && <div className="pot-note">{pot.note}</div>}
                      {pct !== null && (
                        <div className="pot-bar">
                          <div className="pot-bar-fill" style={{ width: `${pct}%` }} />
                        </div>
                      )}
                    </div>
                    <div className="pot-figures">
                      <strong>{GHS(pot.balance)}</strong>
                      {pot.target ? <span>of {GHS(pot.target)}</span> : <span>&nbsp;</span>}
                    </div>
                    <button
                      className="btn btn-outline pot-move"
                      onClick={() => { setMoving(pot); setGranaryConfirm(false); setError(""); }}
                    >
                      Move
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {moving && (
            <form className="pot-form" onSubmit={applyMove}>
              <div className="pot-form-title">
                {move.direction === "in" ? "Into" : "Out of"} <strong>{moving.label}</strong>
              </div>
              <div className="pot-dir">
                {(["in", "out"] as const).map((d) => (
                  <button key={d} type="button"
                    className={move.direction === d ? "active" : ""}
                    onClick={() => { setMove((m) => ({ ...m, direction: d })); setGranaryConfirm(false); setError(""); }}>
                    {d === "in" ? "Put in" : "Take out"}
                  </button>
                ))}
              </div>
              <div className="pot-form-row">
                <select className="form-control" value={move.account}
                  onChange={(e) => setMove((m) => ({ ...m, account: e.target.value as CoreAccount }))}>
                  {CORE_ACCOUNTS.map((a) => (
                    <option key={a} value={a}>
                      {move.direction === "in" ? "From" : "To"} {LABELS[a]} ({GHS(balances[a] ?? 0)})
                    </option>
                  ))}
                </select>
                <input className="form-control" type="number" step="0.01" min="0" placeholder="Amount (₵)"
                  value={move.amount}
                  onChange={(e) => setMove((m) => ({ ...m, amount: e.target.value }))} required />
              </div>
              {needsGranaryGuard && (
                <label className="pot-guardrail-box">
                  <input
                    type="checkbox"
                    checked={granaryConfirm}
                    onChange={(e) => { setGranaryConfirm(e.target.checked); setError(""); }}
                  />
                  <span>
                    <strong>Granary Hard Wall:</strong> I confirm this withdrawal is for a true emergency or dry spell, not routine spending or an impulse purchase.
                  </span>
                </label>
              )}
              {error && <p className="pot-error"><i className="fas fa-triangle-exclamation" /> {error}</p>}
              <div className="pot-form-actions">
                <button className="btn btn-primary" type="submit" disabled={busy || (!!needsGranaryGuard && !granaryConfirm)}>
                  {busy
                    ? <i className="fas fa-circle-notch fa-spin" />
                    : moveFlash.saved ? <><i className="fas fa-check" style={{ marginRight: "0.35rem" }} />Saved</>
                    : "Move it"}
                </button>
                <button className="btn btn-outline" type="button"
                  onClick={() => { setMoving(null); setGranaryConfirm(false); setError(""); }}>Cancel</button>
              </div>
            </form>
          )}

          {adding ? (
            <form className="pot-form" onSubmit={addPot}>
              <input className="form-control" placeholder="What is it for? e.g. Emergency Granary, Rent Advance"
                value={newPot.label} autoFocus
                onChange={(e) => setNewPot((p) => ({ ...p, label: e.target.value }))} required />
              <div className="pot-form-row">
                <select
                  className="form-control"
                  value={newPot.role}
                  onChange={(e) => setNewPot((p) => ({ ...p, role: e.target.value as PotRole }))}
                >
                  {(["granary", "sinking", "seed"] as PotRole[]).map((r) => (
                    <option key={r} value={r}>{POT_ROLE_LABELS[r]}</option>
                  ))}
                </select>
                <input className="form-control" type="number" step="0.01" min="0" placeholder="Target (₵, optional)"
                  value={newPot.target}
                  onChange={(e) => setNewPot((p) => ({ ...p, target: e.target.value }))} />
              </div>
              <small style={{ fontSize: "0.74rem", color: "var(--os-muted)" }}>{ROLE_HINTS[newPot.role]}</small>
              <input className="form-control" placeholder="Note (optional)"
                value={newPot.note}
                onChange={(e) => setNewPot((p) => ({ ...p, note: e.target.value }))} />
              <div className="pot-form-actions">
                <button className="btn btn-primary" type="submit" disabled={busy}>Create pot</button>
                <button className="btn btn-outline" type="button" onClick={() => setAdding(false)}>Cancel</button>
              </div>
            </form>
          ) : (
            !moving && (
              <button className="btn btn-outline pot-add" onClick={() => setAdding(true)}>
                <i className="fas fa-plus" /> New pot
              </button>
            )
          )}

          {activePots.length === 0 && !adding && (
            <p className="pots-empty">
              No pots yet. Start with a <strong>Granary</strong> pot for your 1-month starter buffer (then 3–6 months), and a separate <strong>Sinking Fund</strong> pot for rent advance.
            </p>
          )}
        </>
      )}
    </div>
  );
}
