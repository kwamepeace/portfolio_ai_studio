"use client";

import { useMemo } from "react";
import { AreaTrend, ChartCard } from "@/components/admin/charts";
import { HABITS, HABIT_BY_ID } from "@/lib/faith/habits";
import { streak, todayIso, type FaithStore } from "@/lib/faith/store";

const WEEKS = 12;

/** The last WEEKS×7 dates, oldest first, ending on today. */
function lastDays(n: number): string[] {
  const out: string[] = [];
  const d = new Date();
  d.setDate(d.getDate() - (n - 1));
  for (let i = 0; i < n; i++) {
    out.push(todayIso(d));
    d.setDate(d.getDate() + 1);
  }
  return out;
}

export default function DisciplinesTab({ store }: { store: FaithStore }) {
  const { settings, saveSettings, days, updateDay } = store;
  const tracked = settings.habits.filter((id) => HABIT_BY_ID[id]);
  const today = todayIso();
  const todayDay = days.get(today);
  const grid = useMemo(() => lastDays(WEEKS * 7), []);

  // Weekly score: share of tracked habit-days completed, per week.
  const weekly = useMemo(() => {
    const rows: { week: string; score: number }[] = [];
    for (let w = 0; w < 8; w++) {
      const slice = grid.slice(grid.length - (8 - w) * 7, grid.length - (7 - w) * 7);
      let hit = 0;
      for (const date of slice) for (const id of tracked) if (days.get(date)?.habits[id]) hit++;
      const possible = slice.length * Math.max(tracked.length, 1);
      rows.push({
        week: new Date(`${slice[0]}T00:00:00`).toLocaleDateString("en-GH", { day: "numeric", month: "short" }),
        score: Math.round((hit / possible) * 100),
      });
    }
    return rows;
  }, [grid, days, tracked]);

  const thisWeek = weekly.at(-1)?.score ?? 0;
  const lastWeek = weekly.at(-2)?.score ?? 0;
  const doneToday = tracked.filter((id) => todayDay?.habits[id]).length;

  function toggle(id: string, date = today) {
    updateDay(date, (d) => ({ ...d, habits: { ...d.habits, [id]: !d.habits[id] } }));
  }

  function setTracked(id: string) {
    const next = tracked.includes(id) ? tracked.filter((x) => x !== id) : [...tracked, id];
    saveSettings({ habits: next });
  }

  return (
    <div className="os-disciplines">
      <div className="os-chart-grid">
        <section className="glass-card os-faith-card">
          <div className="os-chart-head">
            <div>
              <h3 className="os-chart-title">Today</h3>
              <p className="os-chart-sub">{doneToday} of {tracked.length} done</p>
            </div>
            <Ring pct={tracked.length ? doneToday / tracked.length : 0} />
          </div>
          <div className="os-habit-today">
            {tracked.map((id) => {
              const h = HABIT_BY_ID[id];
              const on = Boolean(todayDay?.habits[id]);
              const s = streak(days, (d) => Boolean(d.habits[id]));
              return (
                <button key={id} type="button" className={`os-habit-row${on ? " on" : ""}`} style={{ ["--h" as string]: h.color }} onClick={() => toggle(id)} aria-pressed={on}>
                  <span className="os-habit-icon"><i className={`fas ${h.icon}`} /></span>
                  <span className="os-habit-name">{h.label}<small>{h.why}</small></span>
                  <span className="os-habit-streak">{s > 0 && <><i className="fas fa-fire" />{s}</>}</span>
                  <span className="os-tick"><i className="fas fa-check" /></span>
                </button>
              );
            })}
          </div>
        </section>

        <ChartCard
          title="Weekly faithfulness"
          subtitle="Share of your tracked habits kept, week by week"
          kpi={`${thisWeek}%`}
          delta={lastWeek ? ((thisWeek - lastWeek) / lastWeek) * 100 : null}
        >
          <AreaTrend
            data={weekly}
            xKey="week"
            height={210}
            series={[{ key: "score", name: "Score", color: "var(--os-c2)" }]}
            format={(n) => `${Math.round(n)}%`}
          />
        </ChartCard>
      </div>

      <section className="glass-card os-faith-card">
        <h3 className="os-chart-title">Last {WEEKS} weeks</h3>
        <p className="os-chart-sub">Each square is a day. Tap one to fix a day you forgot to log.</p>
        <div className="os-heat-list">
          {tracked.map((id) => {
            const h = HABIT_BY_ID[id];
            const count = grid.filter((d) => days.get(d)?.habits[id]).length;
            return (
              <div key={id} className="os-heat-row">
                <div className="os-heat-label"><i className={`fas ${h.icon}`} style={{ color: h.color }} />{h.label}<small>{count}/{grid.length}</small></div>
                <div className="os-heat" style={{ ["--h" as string]: h.color }}>
                  {grid.map((date) => (
                    <button
                      key={date}
                      type="button"
                      className={days.get(date)?.habits[id] ? "on" : undefined}
                      title={`${new Date(`${date}T00:00:00`).toLocaleDateString("en-GH", { weekday: "short", day: "numeric", month: "short" })}`}
                      onClick={() => toggle(id, date)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="glass-card os-faith-card">
        <h3 className="os-chart-title">What to track</h3>
        <p className="os-chart-sub">Fewer, kept faithfully, beats many, kept sometimes. Start with four to six.</p>
        <div className="os-habit-chips">
          {HABITS.map((h) => (
            <button key={h.id} type="button" className={`os-habit-chip${tracked.includes(h.id) ? " on" : ""}`} style={{ ["--h" as string]: h.color }} onClick={() => setTracked(h.id)} aria-pressed={tracked.includes(h.id)}>
              <i className={`fas ${h.icon}`} />{h.label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

/** A small progress ring for today's completion. */
function Ring({ pct }: { pct: number }) {
  const r = 22;
  const c = 2 * Math.PI * r;
  return (
    <svg width="56" height="56" viewBox="0 0 56 56" className="os-ring" aria-label={`${Math.round(pct * 100)}% done`}>
      <circle cx="28" cy="28" r={r} fill="none" stroke="var(--os-track)" strokeWidth="6" />
      <circle
        cx="28" cy="28" r={r} fill="none" stroke="var(--os-accent)" strokeWidth="6" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - pct)} transform="rotate(-90 28 28)"
        style={{ transition: "stroke-dashoffset .5s var(--os-ease)" }}
      />
      <text x="28" y="32" textAnchor="middle" fontSize="12" fontWeight="800" fill="var(--os-ink)">{Math.round(pct * 100)}%</text>
    </svg>
  );
}
