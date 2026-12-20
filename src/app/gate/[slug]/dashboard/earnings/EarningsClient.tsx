"use client";

import { useState, useEffect, useMemo, useCallback } from "react";
import { localList, create as dbCreate, remove as dbRemove } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import { DonutRing } from "@/components/admin/charts";
import { exportCsv } from "@/lib/exportCsv";
import Sheet from "@/components/admin/Sheet";

interface EarningRow {
  id: string;
  encrypted_data: string;
  created_at: string;
}

interface EarningPlain {
  title: string;
  amount: number;
  category: string;
  date: string;
  note: string;
}

const CATEGORIES = ["Freelance", "Side Hustle", "Investment Return", "Selling", "Reward", "Other"];
const COLORS = ["#7c6af7", "#63b3ed", "#68d391", "#f6ad55", "#fc8181", "#b794f4"];

const empty: EarningPlain = { title: "", amount: 0, category: "Side Hustle", date: new Date().toISOString().split("T")[0], note: "" };

export default function EarningsClient() {
  const [rows, setRows] = useState<(EarningRow & { plain?: EarningPlain })[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<EarningPlain>(empty);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    await ensurePulled("earnings");
    const data = await localList<EarningRow>("earnings");
    const decrypted = [...data]
      .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
      .map((r) => {
        try {
          const raw = JSON.parse(r.encrypted_data) as EarningPlain;
          const plain: EarningPlain = { ...raw, amount: Number(raw.amount) || 0 };
          return { ...r, plain };
        } catch { return { ...r }; }
      });
    setRows(decrypted);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["earnings"], load);

  const totals = useMemo(() => {
    const valid = rows.filter(r => r.plain);
    const total = valid.reduce((s, r) => s + (r.plain!.amount || 0), 0);
    const byCategory: Record<string, number> = {};
    valid.forEach(r => {
      const cat = r.plain!.category || "Other";
      byCategory[cat] = (byCategory[cat] || 0) + r.plain!.amount;
    });
    const pieData = Object.entries(byCategory).map(([name, value]) => ({ name, value }));
    return { total, pieData };
  }, [rows]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!form.title || form.amount <= 0) return;
    setSaving(true);
    await dbCreate("earnings", { encrypted_data: JSON.stringify(form) });
    setForm(empty);
    setShowForm(false);
    setSaving(false);
    await load();
  }

  async function handleDelete(id: string) {
    await dbRemove("earnings", id);
    setRows(prev => prev.filter(r => r.id !== id));
  }

  return (
    <div className="admin-page earnings-page">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Earnings</h1>
        <p className="admin-page-sub">Every cedi you have earned, by source.</p>
      </div>
      <div className="earnings-hero os-hero os-hero-card">
        <div className="earnings-hero-content">
          <div className="earnings-hero-label">Total Earnings</div>
          <div className="earnings-hero-amount">
            GH₵{totals.total.toLocaleString("en-GH", { minimumFractionDigits: 2 })}
          </div>
          <div className="earnings-hero-sub">{rows.filter(r => r.plain).length} income streams recorded</div>
        </div>
        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button className="earnings-add-btn" onClick={() => setShowForm(v => !v)}>
            <i className={`fas fa-${showForm ? "times" : "plus"}`} />
            {showForm ? "Cancel" : "Record Earning"}
          </button>
          <button
            className="earnings-add-btn"
            style={{ background: "rgba(255,255,255,0.15)" }}
            disabled={rows.filter(r => r.plain).length === 0}
            onClick={() => exportCsv(
              `earnings-${new Date().toISOString().split("T")[0]}`,
              ["Title", "Category", "Amount", "Date", "Note"],
              rows.filter(r => r.plain).map(r => [
                r.plain!.title,
                r.plain!.category,
                String(r.plain!.amount),
                r.plain!.date ?? "",
                r.plain!.note ?? "",
              ])
            )}
          >
            <i className="fas fa-download" /> Export CSV
          </button>
        </div>
      </div>

      <Sheet open={showForm} onClose={() => setShowForm(false)} title="New Earning">
          <form onSubmit={handleAdd} className="earnings-form">
            <div className="earnings-form-row">
              <div className="earnings-field">
                <label>Title</label>
                <input className="earnings-input" placeholder="e.g. Efootball tournament win"
                  value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} required />
              </div>
              <div className="earnings-field">
                <label>Amount (GH₵)</label>
                <input className="earnings-input" type="number" min="0" step="0.01" placeholder="0.00"
                  value={form.amount || ""} onChange={e => setForm(f => ({ ...f, amount: parseFloat(e.target.value) || 0 }))} required />
              </div>
            </div>
            <div className="earnings-form-row">
              <div className="earnings-field">
                <label>Category</label>
                <select className="earnings-input" value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
                  {CATEGORIES.map(c => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div className="earnings-field">
                <label>Date</label>
                <input className="earnings-input" type="date" value={form.date}
                  onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
              </div>
            </div>
            <div className="earnings-field">
              <label>Note</label>
              <input className="earnings-input" placeholder="Optional details..."
                value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} />
            </div>
            <button type="submit" className="earnings-submit-btn" disabled={saving}>
              {saving ? <><i className="fas fa-circle-notch fa-spin" /> Saving…</> : <><i className="fas fa-check" /> Save Earning</>}
            </button>
          </form>
      </Sheet>

      {loading ? (
        <div className="earnings-body">
          <div className="skeleton sk-chart" style={{ minHeight: 280 }} />
          <div className="skeleton sk-card" style={{ minHeight: 280 }} />
        </div>
      ) : (
        <div className="earnings-body">
          {totals.pieData.length > 0 && (
            <div className="earnings-charts">
              <div className="earnings-chart-card">
                <h4>By Category</h4>
                <DonutRing
                  data={totals.pieData.map((d, i) => ({ ...d, color: COLORS[i % COLORS.length] }))}
                  centerLabel="Earned"
                  format={(n) => `GH₵${n.toLocaleString()}`}
                />
              </div>
            </div>
          )}

          <div className="earnings-list">
            <div className="earnings-list-header">
              <h4>All Earnings</h4>
              <span className="earnings-count">{rows.filter(r => r.plain).length} records</span>
            </div>
            {rows.filter(r => r.plain).length === 0 ? (
              <div className="earnings-empty">
                <i className="fas fa-coins" />
                <p>No earnings recorded yet. Add your first one above.</p>
              </div>
            ) : (
              rows.filter(r => r.plain).map((r) => (
                <div key={r.id} className="earnings-item">
                  <div className="earnings-item-icon" style={{ background: COLORS[CATEGORIES.indexOf(r.plain!.category) % COLORS.length] + "22", color: COLORS[CATEGORIES.indexOf(r.plain!.category) % COLORS.length] }}>
                    <i className="fas fa-coins" />
                  </div>
                  <div className="earnings-item-info">
                    <div className="earnings-item-title">{r.plain!.title}</div>
                    <div className="earnings-item-meta">
                      <span className="earnings-item-cat">{r.plain!.category}</span>
                      {r.plain!.date && <span>{new Date(r.plain!.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</span>}
                      {r.plain!.note && <span className="earnings-item-note">{r.plain!.note}</span>}
                    </div>
                  </div>
                  <div className="earnings-item-amount">GH₵{r.plain!.amount.toLocaleString("en-GH", { minimumFractionDigits: 2 })}</div>
                  <button className="earnings-delete-btn" onClick={() => handleDelete(r.id)} title="Delete">
                    <i className="fas fa-trash" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
