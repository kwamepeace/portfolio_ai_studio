"use client";

import { useState } from "react";
import { PRAYER_CATEGORIES, todayIso, type FaithStore, type Prayer, type PrayerCategory } from "@/lib/faith/store";

const CAT_ICON: Record<PrayerCategory, string> = {
  Family: "fa-house-chimney-user",
  Health: "fa-heart-pulse",
  "Studies & work": "fa-briefcase",
  Finances: "fa-coins",
  Church: "fa-church",
  Friends: "fa-user-group",
  Nation: "fa-flag",
  Myself: "fa-user",
};

const fmt = (iso?: string) =>
  iso ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" }) : "";

function daysBetween(a: string, b: string) {
  return Math.max(0, Math.round((new Date(`${b}T00:00:00`).getTime() - new Date(`${a.slice(0, 10)}T00:00:00`).getTime()) / 86_400_000));
}

export default function PrayerTab({ store }: { store: FaithStore }) {
  const { prayers, savePrayer, deletePrayer } = store;
  const [view, setView] = useState<"open" | "answered">("open");
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [category, setCategory] = useState<PrayerCategory>("Family");
  const [answering, setAnswering] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");

  const today = todayIso();
  const open = prayers.filter((p) => p.status === "open");
  const answered = prayers.filter((p) => p.status === "answered");

  // Today's focus: the three requests that have waited longest since you last prayed them.
  const focus = [...open]
    .sort((a, b) => (a.lastPrayed ?? a.created).localeCompare(b.lastPrayed ?? b.created))
    .filter((p) => p.lastPrayed !== today)
    .slice(0, 3);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    await savePrayer({ kind: "prayer", title: title.trim(), detail: detail.trim() || undefined, category, status: "open", created: today, prayedCount: 0 });
    setTitle("");
    setDetail("");
  }

  function prayed(p: Prayer & { id: string }) {
    if (p.lastPrayed === today) return;
    const { id, ...rest } = p;
    savePrayer({ ...rest, prayedCount: (p.prayedCount ?? 0) + 1, lastPrayed: today }, id);
  }

  function markAnswered(p: Prayer & { id: string }) {
    const { id, ...rest } = p;
    savePrayer({ ...rest, status: "answered", answeredAt: today, answer: answer.trim() || undefined }, id);
    setAnswering(null);
    setAnswer("");
  }

  return (
    <div className="os-prayer">
      <form className="glass-card os-faith-card os-prayer-form" onSubmit={add}>
        <h3 className="os-chart-title"><i className="fas fa-hands-praying" /> New prayer</h3>
        <input className="form-control" placeholder="What are you asking God for?" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea className="form-control" rows={2} placeholder="Details, names, a verse you are standing on… (optional)" value={detail} onChange={(e) => setDetail(e.target.value)} />
        <div className="os-chips">
          {PRAYER_CATEGORIES.map((c) => (
            <button key={c} type="button" className={`os-chip${category === c ? " active" : ""}`} onClick={() => setCategory(c)}>
              <i className={`fas ${CAT_ICON[c]}`} />{c}
            </button>
          ))}
        </div>
        <button type="submit" className="btn btn-primary" disabled={!title.trim()}><i className="fas fa-plus" style={{ marginRight: ".4rem" }} />Add to my list</button>
      </form>

      {focus.length > 0 && (
        <section className="os-focus">
          <div className="os-section-head" style={{ marginTop: ".25rem" }}><h3>Pray for these today</h3></div>
          <div className="os-focus-list">
            {focus.map((p) => (
              <button key={p.id} type="button" className="os-focus-item" onClick={() => prayed(p)}>
                <i className={`fas ${CAT_ICON[p.category] ?? "fa-hands-praying"}`} />
                <span>{p.title}</span>
                <small>Tap when prayed</small>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="os-section-head">
        <div className="os-segment">
          <button type="button" className={view === "open" ? "active" : undefined} onClick={() => setView("open")}>Praying ({open.length})</button>
          <button type="button" className={view === "answered" ? "active" : undefined} onClick={() => setView("answered")}>Answered ({answered.length})</button>
        </div>
      </div>

      {view === "open" ? (
        open.length === 0 ? (
          <p className="os-empty">Nothing on your list. &ldquo;Ask, and it shall be given you&rdquo; — Matthew 7:7.</p>
        ) : (
          <div className="os-prayer-list">
            {open.map((p) => (
              <article key={p.id} className="glass-card os-prayer-card">
                <div className="os-prayer-head">
                  <span className="os-row-icon"><i className={`fas ${CAT_ICON[p.category] ?? "fa-hands-praying"}`} /></span>
                  <div className="os-row-main">
                    <div className="os-row-title" style={{ whiteSpace: "normal" }}>{p.title}</div>
                    <div className="os-row-meta">
                      {p.category} · since {fmt(p.created)} · prayed {p.prayedCount ?? 0}×
                      {daysBetween(p.created, today) > 0 && ` over ${daysBetween(p.created, today)} days`}
                    </div>
                  </div>
                </div>
                {p.detail && <p className="os-prayer-detail">{p.detail}</p>}
                {answering === p.id ? (
                  <div className="os-answer-form">
                    <textarea className="form-control" rows={3} autoFocus placeholder="How did God answer? Write the testimony so you never forget it." value={answer} onChange={(e) => setAnswer(e.target.value)} />
                    <div style={{ display: "flex", gap: ".5rem" }}>
                      <button type="button" className="btn btn-primary" onClick={() => markAnswered(p)}><i className="fas fa-monument" style={{ marginRight: ".4rem" }} />Raise an Ebenezer</button>
                      <button type="button" className="btn btn-outline" onClick={() => setAnswering(null)}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div className="os-prayer-actions">
                    <button type="button" className={`btn ${p.lastPrayed === today ? "btn-outline" : "btn-primary"}`} onClick={() => prayed(p)} disabled={p.lastPrayed === today}>
                      <i className={`fas fa-${p.lastPrayed === today ? "check" : "hands-praying"}`} style={{ marginRight: ".4rem" }} />{p.lastPrayed === today ? "Prayed today" : "I prayed"}
                    </button>
                    <button type="button" className="btn btn-outline" onClick={() => { setAnswering(p.id); setAnswer(""); }}>
                      <i className="fas fa-star" style={{ marginRight: ".4rem" }} />Answered
                    </button>
                    <button type="button" className="os-link danger" onClick={() => { if (confirm("Remove this prayer?")) deletePrayer(p.id); }} aria-label="Remove">
                      <i className="fas fa-trash-can" />
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )
      ) : (
        <section className="os-ebenezer">
          <header>
            <i className="fas fa-monument" />
            <div>
              <h3>Ebenezer</h3>
              <p>&ldquo;Hitherto hath the LORD helped us.&rdquo; — 1 Samuel 7:12</p>
            </div>
          </header>
          {answered.length === 0 ? (
            <p className="os-empty">Answered prayers will be set here as stones of remembrance.</p>
          ) : (
            <div className="os-eben-wall">
              {answered.map((p) => (
                <article key={p.id} className="os-eben">
                  <small>{fmt(p.answeredAt)} · {p.category}{p.created && p.answeredAt ? ` · ${daysBetween(p.created, p.answeredAt)} days of prayer` : ""}</small>
                  <h4>{p.title}</h4>
                  {p.answer && <p>{p.answer}</p>}
                  <button type="button" className="os-link" onClick={() => { const { id, ...rest } = p; savePrayer({ ...rest, status: "open", answeredAt: undefined }, id); }}>
                    Move back to praying
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
