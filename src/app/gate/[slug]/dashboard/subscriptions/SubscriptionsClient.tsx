"use client";

import { useState, useEffect, useCallback } from "react";
import RecurringRules from "@/components/admin/RecurringRules";
import { localList, create as dbCreate, remove as dbRemove } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import Sheet from "@/components/admin/Sheet";
import SwipeToDelete from "@/components/admin/SwipeToDelete";

interface Subscription {
  id: string;
  name: string;
  amount: number;
  frequency: "monthly" | "yearly";
  nextBillingDate: string;
  category: "entertainment" | "software" | "utilities" | "other";
}

export default function SubscriptionsClient() {
  const [subs, setSubs] = useState<Subscription[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);

  // Form State
  const [newName, setNewName] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [newFreq, setNewFreq] = useState<Subscription["frequency"]>("monthly");
  const [newDate, setNewDate] = useState("");

  const sortByDate = (list: Subscription[]) =>
    [...list].sort((a, b) => new Date(a.nextBillingDate).getTime() - new Date(b.nextBillingDate).getTime());

  const load = useCallback(async () => {
    setLoading(true);
    await ensurePulled("subscriptions");
    const rows = await localList<{ id: string; encrypted_data: string }>("subscriptions");
    const parsed: Subscription[] = rows.map((row) => {
      try {
        const p = JSON.parse(row.encrypted_data) as Omit<Subscription, "id">;
        return { id: row.id, ...p };
      } catch {
        return { id: row.id, name: "[corrupt]", amount: 0, frequency: "monthly" as const, nextBillingDate: "", category: "other" as const };
      }
    });
    setSubs(sortByDate(parsed));
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["subscriptions"], load);

  const monthlyBurn = subs.reduce((acc, sub) => {
    return acc + (sub.frequency === "monthly" ? sub.amount : sub.amount / 12);
  }, 0);

  const yearlyBurn = monthlyBurn * 12;

  const handleAddSub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newAmount || !newDate) return;
    const plain: Omit<Subscription, "id"> = {
      name: newName.trim(),
      amount: Number(newAmount),
      frequency: newFreq,
      nextBillingDate: newDate,
      category: "other",
    };
    try {
      const created = await dbCreate("subscriptions", { encrypted_data: JSON.stringify(plain) });
      setSubs((prev) => sortByDate([...prev, { id: created.id, ...plain }]));
      setNewName("");
      setNewAmount("");
      setNewDate("");
      setShowAdd(false);
    } catch (err) {
      alert(`Could not add subscription: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDelete = async (id: string) => {
    setSubs((s) => s.filter((x) => x.id !== id)); // optimistic
    await dbRemove("subscriptions", id);
  };

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Subscriptions</h1>
        <p className="admin-page-sub">Track recurring expenses and manage your monthly burn rate</p>
      </div>

      <RecurringRules />

      <div className="admin-stats-grid" style={{ marginBottom: "2rem" }}>
        <div className="admin-stat-card">
          <div className="stat-icon" style={{ background: "rgba(239,68,68,0.1)", color: "#ef4444" }}>
            <i className="fas fa-fire" />
          </div>
          <div>
            <div className="stat-label">Monthly Burn Rate</div>
            <div className="stat-value" style={{ color: "#ef4444" }}>
              ₵{monthlyBurn.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </div>
          </div>
        </div>
        <div className="admin-stat-card">
          <div className="stat-icon" style={{ background: "rgba(139,92,246,0.15)", color: "var(--secondary)" }}>
            <i className="fas fa-calendar-alt" />
          </div>
          <div>
            <div className="stat-label">Yearly Projection</div>
            <div className="stat-value">
              ₵{yearlyBurn.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </div>
          </div>
        </div>
        <div className="admin-stat-card">
          <div className="stat-icon" style={{ background: "rgba(6,182,212,0.15)", color: "var(--primary)" }}>
            <i className="fas fa-rotate" />
          </div>
          <div>
            <div className="stat-label">Active Subs</div>
            <div className="stat-value">{subs.length}</div>
          </div>
        </div>
      </div>

      {/* Add subscription lives in the FAB bottom-sheet below */}

      <div className="glass-card" style={{ padding: 0, overflow: "hidden" }}>
        <table className="admin-table lg-show-desktop">
          <thead>
            <tr>
              <th>Service Name</th>
              <th>Amount</th>
              <th>Frequency</th>
              <th>Next Billing</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {subs.map(sub => (
              <tr key={sub.id}>
                <td data-label="Service" style={{ fontWeight: 600 }}>{sub.name}</td>
                <td data-label="Amount">₵{sub.amount.toLocaleString()}</td>
                <td data-label="Frequency" style={{ textTransform: "capitalize", color: "var(--a-muted)" }}>{sub.frequency}</td>
                <td data-label="Next Billing">{sub.nextBillingDate}</td>
                <td>
                  <button onClick={() => handleDelete(sub.id)} style={{ color: "var(--a-muted)", background: "none", border: "none", cursor: "pointer", padding: "0.25rem" }}>
                    <i className="fas fa-trash-can" />
                  </button>
                </td>
              </tr>
            ))}
            {!loading && subs.length === 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: "center", padding: "2rem", color: "var(--a-muted)" }}>No subscriptions found.</td>
              </tr>
            )}
          </tbody>
        </table>

        <div className="lg-show-mobile" style={{ padding: "1rem" }}>
          <div className="lg-list">
            {subs.map(sub => (
              <SwipeToDelete key={sub.id} onDelete={() => handleDelete(sub.id)}>
                <div className="lg-row">
                  <div className="lg-row-icon" style={{ background: "var(--lg-tint)" }}>
                    <i className="fas fa-rotate" />
                  </div>
                  <div className="lg-row-body">
                    <div className="lg-row-title">{sub.name}</div>
                    <div className="lg-row-sub" style={{ textTransform: "capitalize" }}>{sub.frequency} · next {sub.nextBillingDate}</div>
                  </div>
                  <div className="lg-row-amount">₵{sub.amount.toLocaleString()}</div>
                </div>
              </SwipeToDelete>
            ))}
            {!loading && subs.length === 0 && (
              <div style={{ padding: "2rem", textAlign: "center", color: "var(--lg-muted)" }}>No subscriptions yet.</div>
            )}
          </div>
        </div>
      </div>

      <button className="lg-fab" onClick={() => setShowAdd(true)} aria-label="Add subscription">
        <i className="fas fa-plus" />
      </button>

      <Sheet open={showAdd} onClose={() => setShowAdd(false)} title="Add Subscription">
        <form onSubmit={handleAddSub} style={{ display: "grid", gridTemplateColumns: "1fr", gap: "0.85rem" }}>
          <input type="text" className="form-control" placeholder="Service Name (e.g., Netflix)" value={newName} onChange={(e) => setNewName(e.target.value)} required />
          <input type="number" className="form-control" placeholder="Amount (₵)" value={newAmount} onChange={(e) => setNewAmount(e.target.value)} required min="0" step="0.01" />
          <select className="form-control" value={newFreq} onChange={(e) => setNewFreq(e.target.value as Subscription["frequency"])}>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </select>
          <input type="date" className="form-control" value={newDate} onChange={(e) => setNewDate(e.target.value)} required />
          <button type="submit" className="btn btn-primary" style={{ marginTop: "0.25rem" }}>Add Subscription</button>
        </form>
      </Sheet>
    </div>
  );
}
