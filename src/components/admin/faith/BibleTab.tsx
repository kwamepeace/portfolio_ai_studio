"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loadBooks, loadBook, TRANSLATIONS, type BookInfo, type Passage } from "@/lib/faith/bible";
import { PLANS, PLAN_BY_ID, planDayOn } from "@/lib/faith/plans";
import { passageKey, todayIso, type FaithStore } from "@/lib/faith/store";

interface Props {
  store: FaithStore;
  at: Passage;
  onNavigate: (p: Passage) => void;
}

const SIZES = [0.95, 1.05, 1.18, 1.32];

/**
 * The reader. Moving between chapters never needs a scroll to the bottom:
 * a sticky bar keeps ‹ › and the book/chapter picker at the top, a floating
 * bar keeps ‹ Mark read › above the dock, and a sideways swipe on the text
 * turns the page.
 */
export default function BibleTab({ store, at, onNavigate }: Props) {
  const { settings, saveSettings, days, updateDay } = store;
  const [books, setBooks] = useState<BookInfo[]>([]);
  const [chapter, setChapter] = useState<string[] | null>(null);
  const [error, setError] = useState(false);
  const [size, setSize] = useState(1.05);
  const [picker, setPicker] = useState<null | "book" | "chapter">(null);
  const [pickBook, setPickBook] = useState(at.book);
  const [testament, setTestament] = useState<"OT" | "NT">("NT");
  const touch = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    loadBooks().then(setBooks).catch(() => setError(true));
    try { setSize(Number(localStorage.getItem("bible-size")) || 1.05); } catch {}
  }, []);

  useEffect(() => {
    let live = true;
    setChapter(null);
    setError(false);
    loadBook(settings.translation, at.book)
      .then((b) => live && setChapter(b[at.chapter - 1] ?? []))
      .catch(() => live && setError(true));
    return () => { live = false; };
  }, [settings.translation, at.book, at.chapter]);

  // A new chapter starts at its top; a referenced verse is centred instead.
  useEffect(() => {
    if (!chapter) return;
    if (at.verse) document.getElementById(`v${at.verse}`)?.scrollIntoView({ block: "center" });
    else document.querySelector(".os-reader-anchor")?.scrollIntoView({ block: "start" });
  }, [chapter, at.verse]);

  const book = books.find((b) => b.id === at.book);
  const idx = books.findIndex((b) => b.id === at.book);
  const key = passageKey(at.book, at.chapter);
  const readEver = useMemo(() => new Set([...days.values()].flatMap((d) => d.read)), [days]);
  const isRead = readEver.has(key);
  const atStart = idx <= 0 && at.chapter <= 1;
  const atEnd = idx === books.length - 1 && at.chapter >= (book?.chapters ?? 1);

  function step(delta: number) {
    if (!book) return;
    const c = at.chapter + delta;
    if (c >= 1 && c <= book.chapters) return onNavigate({ book: at.book, chapter: c });
    const next = books[idx + delta];
    if (next) onNavigate({ book: next.id, chapter: delta > 0 ? 1 : next.chapters });
  }

  function toggleRead() {
    if (isRead) {
      for (const [date, d] of days) if (d.read.includes(key)) updateDay(date, (x) => ({ ...x, read: x.read.filter((k) => k !== key) }));
    } else {
      updateDay(todayIso(), (d) => ({ ...d, read: [...d.read, key] }));
    }
  }

  function changeSize(delta: number) {
    const i = Math.max(0, Math.min(SIZES.length - 1, SIZES.findIndex((s) => s >= size - 0.001) + delta));
    setSize(SIZES[i]);
    try { localStorage.setItem("bible-size", String(SIZES[i])); } catch {}
  }

  function openPicker() {
    setPickBook(at.book);
    setTestament(book?.testament ?? "NT");
    setPicker(picker ? null : "book");
  }

  function onTouchEnd(e: React.TouchEvent) {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    // A deliberate sideways swipe, not a scroll that drifted.
    if (Math.abs(dx) > 70 && Math.abs(dy) < 50) step(dx < 0 ? 1 : -1);
  }

  const plan = PLAN_BY_ID[settings.planId] ?? PLAN_BY_ID.year;
  const chosen = books.find((b) => b.id === pickBook);

  return (
    <div className="os-bible">
      <div className="os-reader-anchor" />

      {/* Sticky bar: always reachable while reading */}
      <div className="os-bible-sticky">
        <button type="button" className="os-bible-nav" onClick={() => step(-1)} disabled={atStart} aria-label="Previous chapter">
          <i className="fas fa-chevron-left" />
        </button>
        <button type="button" className="os-bible-title" onClick={openPicker} aria-expanded={picker !== null}>
          <span>{book?.name ?? "…"} {at.chapter}</span>
          <i className={`fas fa-chevron-${picker ? "up" : "down"}`} />
        </button>
        <button type="button" className="os-bible-nav" onClick={() => step(1)} disabled={atEnd} aria-label="Next chapter">
          <i className="fas fa-chevron-right" />
        </button>
        <div className="os-bible-tools">
          <div className="os-segment">
            {TRANSLATIONS.map((t) => (
              <button key={t.id} type="button" className={settings.translation === t.id ? "active" : undefined} onClick={() => saveSettings({ translation: t.id })} title={t.long}>{t.label}</button>
            ))}
          </div>
          <div className="os-segment" aria-label="Text size">
            <button type="button" onClick={() => changeSize(-1)} aria-label="Smaller text">A−</button>
            <button type="button" onClick={() => changeSize(1)} aria-label="Larger text">A+</button>
          </div>
        </div>
      </div>

      {picker && (
        <section className="glass-card os-bible-picker">
          {picker === "book" ? (
            <>
              <div className="os-segment" style={{ marginBottom: ".75rem" }}>
                <button type="button" className={testament === "OT" ? "active" : undefined} onClick={() => setTestament("OT")}>Old Testament</button>
                <button type="button" className={testament === "NT" ? "active" : undefined} onClick={() => setTestament("NT")}>New Testament</button>
              </div>
              <div className="os-book-grid">
                {books.filter((b) => b.testament === testament).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className={b.id === at.book ? "active" : undefined}
                    onClick={() => {
                      setPickBook(b.id);
                      // One-chapter books open straight away.
                      if (b.chapters === 1) { onNavigate({ book: b.id, chapter: 1 }); setPicker(null); }
                      else setPicker("chapter");
                    }}
                  >
                    {b.name}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <div className="os-picker-head">
                <button type="button" className="os-link" onClick={() => setPicker("book")}><i className="fas fa-chevron-left" /> Books</button>
                <strong>{chosen?.name}</strong>
              </div>
              <div className="os-chapter-grid">
                {Array.from({ length: chosen?.chapters ?? 0 }, (_, i) => i + 1).map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`${pickBook === at.book && c === at.chapter ? "active" : ""}${readEver.has(passageKey(pickBook, c)) ? " read" : ""}`}
                    onClick={() => { onNavigate({ book: pickBook, chapter: c }); setPicker(null); }}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      <article
        className="glass-card os-reader"
        style={{ ["--reader-size" as string]: `${size}rem` }}
        onTouchStart={(e) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; }}
        onTouchEnd={onTouchEnd}
      >
        <header>
          <small>{TRANSLATIONS.find((t) => t.id === settings.translation)?.long}</small>
          <h2>{book?.name ?? ""} {at.chapter}</h2>
        </header>
        {error ? (
          <p className="os-empty">Couldn&apos;t open this chapter. Connect once and it will be kept for offline reading.</p>
        ) : !chapter ? (
          <div className="os-reader-skel">{Array.from({ length: 8 }, (_, i) => <span key={i} />)}</div>
        ) : (
          <p className="os-reader-text">
            {chapter.map((v, i) => (
              <span key={i} id={`v${i + 1}`} className={at.verse && i + 1 >= at.verse && i + 1 <= (at.to ?? at.verse) ? "hl" : undefined}>
                <sup>{i + 1}</sup>{v}{" "}
              </span>
            ))}
          </p>
        )}
        <p className="os-reader-hint">Swipe sideways to turn the chapter</p>
      </article>

      {/* Floating bar above the dock */}
      <div className="os-bible-float" role="toolbar" aria-label="Chapter controls">
        <button type="button" onClick={() => step(-1)} disabled={atStart} aria-label="Previous chapter"><i className="fas fa-chevron-left" /></button>
        <button type="button" className={`os-bible-read${isRead ? " on" : ""}`} onClick={toggleRead}>
          <i className={`fas fa-${isRead ? "check-double" : "check"}`} />{isRead ? "Read" : "Mark read"}
        </button>
        <button type="button" onClick={() => step(1)} disabled={atEnd} aria-label="Next chapter"><i className="fas fa-chevron-right" /></button>
      </div>

      <section className="glass-card os-faith-card">
        <h3 className="os-chart-title"><i className="fas fa-route" /> Reading plan</h3>
        <p className="os-chart-sub">
          {plan.name} · day {Math.max(1, Math.min(planDayOn(settings.planStart, todayIso()), plan.days))} of {plan.days} · started {new Date(`${settings.planStart}T00:00:00`).toLocaleDateString("en-GH", { day: "numeric", month: "short", year: "numeric" })}
        </p>
        <div className="os-plan-list">
          {PLANS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`os-plan${p.id === plan.id ? " active" : ""}`}
              onClick={() => {
                if (p.id === plan.id) return;
                if (confirm(`Switch to "${p.name}"? It starts today at day 1.`)) saveSettings({ planId: p.id, planStart: todayIso() });
              }}
            >
              <strong>{p.name}</strong>
              <span>{p.blurb}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
