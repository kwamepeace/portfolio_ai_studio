"use client";

import { useState, useEffect, useCallback } from "react";
import { localList, create as dbCreate, update as dbUpdate, remove as dbRemove } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import type { JournalRow, JournalPlain } from "@/lib/types/finance";
import { exportCsv } from "@/lib/exportCsv";

const MOODS = [
  { key: "great", label: "😄 Great" },
  { key: "good", label: "🙂 Good" },
  { key: "neutral", label: "😐 Neutral" },
  { key: "bad", label: "😔 Bad" },
  { key: "terrible", label: "😞 Terrible" },
] as const;

type Mood = JournalPlain["mood"];

interface JournalData { row: JournalRow; plain: JournalPlain }

const today = new Date().toISOString().split("T")[0];

export default function JournalClient() {
  const [entries, setEntries] = useState<JournalData[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState(today);
  const [form, setForm] = useState<{ title: string; body: string; mood: Mood }>({
    title: "",
    body: "",
    mood: "neutral",
  });
  const [saving, setSaving] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [viewEntry, setViewEntry] = useState<JournalData | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    await ensurePulled("journal");
    const rows = await localList<JournalRow>("journal");
    const sorted = [...rows].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")).slice(0, 100);

    const result: JournalData[] = [];
    for (const row of sorted) {
      try {
        const plain = JSON.parse(row.encrypted_data) as JournalPlain;
        result.push({ row, plain });
      } catch { /* skip */ }
    }
    setEntries(result);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["journal"], load);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);

    const plain: JournalPlain = { title: form.title, body: form.body, mood: form.mood };

    if (editId) {
      await dbUpdate("journal", editId, { encrypted_data: JSON.stringify(plain) });
      setEditId(null);
    } else {
      await dbCreate("journal", { date: selectedDate, encrypted_data: JSON.stringify(plain) });
    }

    setForm({ title: "", body: "", mood: "neutral" });
    setSaving(false);
    setViewEntry(null);
    await load();
  }

  function startEdit(entry: JournalData) {
    setEditId(entry.row.id);
    setSelectedDate(entry.row.date);
    setForm({ title: entry.plain.title || "", body: entry.plain.body, mood: entry.plain.mood ?? "neutral" });
    setViewEntry(null);
  }

  async function handleDelete(id: string) {
    await dbRemove("journal", id);
    setViewEntry(null);
    await load();
  }



  const moodOf = (key?: string) => MOODS.find((m) => m.key === key);
  const fmtDate = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString("en-GH", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

  return (
    <div className="admin-page os-journal">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Journal</h1>
        <div className="os-journal-sub">
          <p className="admin-page-sub" style={{ margin: 0 }}>Private · {entries.length} entr{entries.length === 1 ? "y" : "ies"}</p>
          <button
            className="btn btn-outline os-icon-btn"
            title="Export CSV"
            disabled={entries.length === 0}
            onClick={() => exportCsv(
              `journal-${new Date().toISOString().split("T")[0]}`,
              ["Date", "Title", "Mood", "Body"],
              entries.map((e) => [
                e.row.date,
                e.plain.title ?? "",
                e.plain.mood ?? "",
                e.plain.body ?? "",
              ])
            )}
          >
            <i className="fas fa-download" />
          </button>
        </div>
      </div>

      <div className="os-journal-layout">
        {/* Entry list */}
        <aside className="os-journal-side">
          <div className="glass-card os-journal-new">
            <input type="date" className="form-control" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} aria-label="Entry date" />
            <button className="btn btn-primary" onClick={() => { setEditId(null); setForm({ title: "", body: "", mood: "neutral" }); setViewEntry(null); }}>
              <i className="fas fa-pen" style={{ marginRight: ".4rem" }} />Write
            </button>
          </div>

          <div className="os-journal-list">
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 64, borderRadius: 14 }} />)
            ) : entries.length === 0 ? (
              <p className="os-empty">No entries yet. Start with one honest sentence.</p>
            ) : (
              entries.map((entry) => (
                <button
                  key={entry.row.id}
                  type="button"
                  className={`os-journal-item${viewEntry?.row.id === entry.row.id ? " active" : ""}`}
                  onClick={() => {
                    setViewEntry(entry);
                    // On a phone the entry opens below the list; bring it into view.
                    if (window.innerWidth < 900) requestAnimationFrame(() => document.querySelector(".os-journal-main")?.scrollIntoView({ behavior: "smooth", block: "start" }));
                  }}
                >
                  <span className="os-journal-mood" aria-hidden="true">{moodOf(entry.plain.mood)?.label.split(" ")[0] ?? "📝"}</span>
                  <span className="os-journal-item-main">
                    <strong>{entry.plain.title || "Untitled"}</strong>
                    <small>{fmtDate(entry.row.date)}</small>
                    <em>{entry.plain.body}</em>
                  </span>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* Editor / viewer */}
        <section className="glass-card os-journal-main">
          {viewEntry && editId !== viewEntry.row.id ? (
            <article className="os-journal-view">
              <header>
                <div style={{ minWidth: 0 }}>
                  <small>{fmtDate(viewEntry.row.date)} · {moodOf(viewEntry.plain.mood)?.label}</small>
                  <h2>{viewEntry.plain.title || "Untitled"}</h2>
                </div>
                <div className="os-journal-actions">
                  <button className="btn btn-outline os-icon-btn" title="Edit" onClick={() => startEdit(viewEntry)}><i className="fas fa-pen" /></button>
                  <button className="btn btn-outline os-icon-btn danger" title="Delete" onClick={() => handleDelete(viewEntry.row.id)}><i className="fas fa-trash-can" /></button>
                </div>
              </header>
              <div className="os-journal-body">{viewEntry.plain.body}</div>
            </article>
          ) : (
            <>
              <h3 className="os-chart-title" style={{ marginBottom: "1rem" }}>{editId ? "Edit entry" : `New entry · ${fmtDate(selectedDate)}`}</h3>
              <form onSubmit={handleSave} className="os-journal-form">
                <input className="form-control" placeholder="Title (optional)" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
                <div className="os-chips" role="radiogroup" aria-label="Mood">
                  {MOODS.map((m) => (
                    <button
                      type="button"
                      key={m.key}
                      role="radio"
                      aria-checked={form.mood === m.key}
                      className={`os-chip${form.mood === m.key ? " active" : ""}`}
                      onClick={() => setForm((f) => ({ ...f, mood: m.key as Mood }))}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <textarea
                  className="form-control os-journal-text"
                  placeholder="Write your thoughts…"
                  value={form.body}
                  onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
                  required
                />
                <div style={{ display: "flex", gap: "0.75rem" }}>
                  <button type="submit" className="btn btn-primary" disabled={saving}>
                    {saving ? <i className="fas fa-circle-notch fa-spin" /> : editId ? "Save changes" : "Save entry"}
                  </button>
                  {editId && (
                    <button type="button" className="btn btn-outline" onClick={() => { setEditId(null); setForm({ title: "", body: "", mood: "neutral" }); }}>
                      Cancel
                    </button>
                  )}
                </div>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
