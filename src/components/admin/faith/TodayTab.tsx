"use client";

import { useEffect, useState } from "react";
import { formatRef, loadBooks, type BookInfo, type Passage } from "@/lib/faith/bible";
import { wordFor } from "@/lib/faith/daily";
import { HABIT_BY_ID } from "@/lib/faith/habits";
import { PLAN_BY_ID, planDayOn, readingFor } from "@/lib/faith/plans";
import { passageKey, streak, todayIso, type FaithStore } from "@/lib/faith/store";
import DailyWordCard from "./DailyWordCard";

interface Props {
  store: FaithStore;
  onRead: (p: Passage) => void;
}

export default function TodayTab({ store, onRead }: Props) {
  const { settings, days, prayers, updateDay, saveSettings } = store;
  const today = todayIso();
  const day = days.get(today);
  const word = wordFor(new Date());
  const [books, setBooks] = useState<BookInfo[]>([]);
  const [reflection, setReflection] = useState(day?.reflection ?? "");
  const [gratitude, setGratitude] = useState<string[]>(day?.gratitude ?? ["", "", ""]);

  useEffect(() => { loadBooks().then(setBooks).catch(() => {}); }, []);
  // Synced edits from another device should show up when nothing is being typed here.
  useEffect(() => {
    setReflection(day?.reflection ?? "");
    setGratitude(day?.gratitude?.length ? [...day.gratitude, "", "", ""].slice(0, 3) : ["", "", ""]);
  }, [day?.reflection, day?.gratitude]);

  const plan = PLAN_BY_ID[settings.planId] ?? PLAN_BY_ID.year;
  const planDay = planDayOn(settings.planStart, today);
  const reading = books.length && planDay <= plan.days ? readingFor(plan, Math.max(planDay, 1), books) : [];
  const readSet = new Set(day?.read ?? []);
  // Reading counts on whichever day you did it — a chapter caught up tomorrow still counts.
  const allRead = new Set([...days.values()].flatMap((d) => d.read));
  const readToday = reading.filter((p) => allRead.has(passageKey(p.book, p.chapter))).length;

  const wordStreak = streak(days, (d) => Boolean(d.reflection?.trim() || d.actDone));
  const readStreak = streak(days, (d) => d.read.length > 0);
  const openPrayers = prayers.filter((p) => p.status === "open").length;
  const answered = prayers.length - openPrayers;

  function toggleHabit(id: string) {
    updateDay(today, (d) => ({ ...d, habits: { ...d.habits, [id]: !d.habits[id] } }));
  }

  function toggleRead(p: Passage) {
    const key = passageKey(p.book, p.chapter);
    updateDay(today, (d) => ({ ...d, read: d.read.includes(key) ? d.read.filter((k) => k !== key) : [...d.read, key] }));
  }

  return (
    <div className="os-faith-today">
      <DailyWordCard translation={settings.translation} onTranslation={(t) => saveSettings({ translation: t })} />

      <div className="os-faith-grid">
        {/* Reflect + act */}
        <section className="glass-card os-faith-card">
          <h3 className="os-chart-title"><i className="fas fa-feather-pointed" /> Sit with it</h3>
          <p className="os-faith-q">{word.reflect}</p>
          <textarea
            className="form-control os-faith-journal"
            placeholder="Write honestly. Only you will read this."
            rows={4}
            value={reflection}
            onChange={(e) => setReflection(e.target.value)}
            onBlur={() => { if ((day?.reflection ?? "") !== reflection) updateDay(today, (d) => ({ ...d, reflection })); }}
          />
          <button
            type="button"
            className={`os-step${day?.actDone ? " done" : ""}`}
            onClick={() => updateDay(today, (d) => ({ ...d, actDone: !d.actDone }))}
          >
            <span className="os-step-check"><i className="fas fa-check" /></span>
            <span>
              <small>Today&apos;s step</small>
              {word.act}
            </span>
          </button>
        </section>

        {/* Reading plan */}
        <section className="glass-card os-faith-card">
          <div className="os-chart-head" style={{ marginBottom: ".6rem" }}>
            <div>
              <h3 className="os-chart-title"><i className="fas fa-book-bible" /> Today&apos;s reading</h3>
              <p className="os-chart-sub">
                {planDay > plan.days ? `${plan.name} — complete` : `${plan.name} · day ${Math.max(planDay, 1)} of ${plan.days}`}
              </p>
            </div>
            {reading.length > 0 && <span className="os-pill">{readToday}/{reading.length}</span>}
          </div>
          {planDay > plan.days ? (
            <div className="os-faith-done">
              <i className="fas fa-crown" />
              <p>You finished the plan. &ldquo;Well done, good and faithful servant.&rdquo;</p>
              <button type="button" className="btn btn-primary" onClick={() => saveSettings({ planStart: today })}>Start it again</button>
            </div>
          ) : (
            <>
              <div className="os-progress"><span style={{ width: `${Math.min(100, ((Math.max(planDay, 1) - 1) / plan.days) * 100)}%` }} /></div>
              <ul className="os-reading">
                {reading.map((p) => {
                  const key = passageKey(p.book, p.chapter);
                  const done = allRead.has(key);
                  return (
                    <li key={key}>
                      <button type="button" className={`os-tick${done ? " on" : ""}`} onClick={() => toggleRead(p)} aria-label={done ? "Mark unread" : "Mark read"}>
                        <i className="fas fa-check" />
                      </button>
                      <span className={done ? "done" : undefined}>{formatRef(p, books)}</span>
                      <button type="button" className="os-link" onClick={() => onRead(p)}>Read <i className="fas fa-arrow-right" /></button>
                    </li>
                  );
                })}
              </ul>
              {readSet.size > 0 && <p className="os-chart-sub" style={{ marginTop: ".5rem" }}>{readSet.size} chapter{readSet.size === 1 ? "" : "s"} read today</p>}
            </>
          )}
        </section>

        {/* Disciplines check-in */}
        <section className="glass-card os-faith-card">
          <h3 className="os-chart-title"><i className="fas fa-fire-flame-curved" /> Check in</h3>
          <p className="os-chart-sub">Tap what you did today. Small, faithful, daily.</p>
          <div className="os-habit-chips">
            {settings.habits.map((id) => {
              const h = HABIT_BY_ID[id];
              if (!h) return null;
              const on = Boolean(day?.habits[id]);
              return (
                <button
                  key={id}
                  type="button"
                  className={`os-habit-chip${on ? " on" : ""}`}
                  style={{ ["--h" as string]: h.color }}
                  onClick={() => toggleHabit(id)}
                  aria-pressed={on}
                >
                  <i className={`fas ${h.icon}`} />{h.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Gratitude */}
        <section className="glass-card os-faith-card">
          <h3 className="os-chart-title"><i className="fas fa-heart" /> Three thanks</h3>
          <p className="os-chart-sub">Name them specifically. Gratitude grows where it is counted.</p>
          <div className="os-thanks">
            {gratitude.map((g, i) => (
              <label key={i}>
                <span>{i + 1}</span>
                <input
                  className="form-control"
                  value={g}
                  placeholder={["Something from today…", "Someone…", "Something you usually overlook…"][i]}
                  onChange={(e) => setGratitude((list) => list.map((x, j) => (j === i ? e.target.value : x)))}
                  onBlur={() => {
                    const clean = gratitude.map((x) => x.trim());
                    if (JSON.stringify(clean) !== JSON.stringify(day?.gratitude ?? ["", "", ""])) {
                      updateDay(today, (d) => ({ ...d, gratitude: clean, habits: { ...d.habits, gratitude: clean.some(Boolean) || d.habits.gratitude } }));
                    }
                  }}
                />
              </label>
            ))}
          </div>
        </section>
      </div>

      <div className="os-kpis os-faith-stats">
        <div className="os-kpi"><span><i className="fas fa-dove" style={{ color: "var(--os-c2)" }} />Word streak</span><strong>{wordStreak} day{wordStreak === 1 ? "" : "s"}</strong></div>
        <div className="os-kpi"><span><i className="fas fa-book-bible" style={{ color: "var(--os-accent)" }} />Reading streak</span><strong>{readStreak} day{readStreak === 1 ? "" : "s"}</strong></div>
        <div className="os-kpi"><span><i className="fas fa-hands-praying" style={{ color: "var(--os-c3)" }} />Praying for</span><strong>{openPrayers}</strong></div>
        <div className="os-kpi"><span><i className="fas fa-monument" style={{ color: "var(--os-gold)" }} />Answered</span><strong>{answered}</strong></div>
      </div>
    </div>
  );
}
