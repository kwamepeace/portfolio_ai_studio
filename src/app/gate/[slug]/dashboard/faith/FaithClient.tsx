"use client";

import { useEffect, useState } from "react";
import type { Passage } from "@/lib/faith/bible";
import { wordFor } from "@/lib/faith/daily";
import { useFaith } from "@/lib/faith/store";
import TodayTab from "@/components/admin/faith/TodayTab";
import BibleTab from "@/components/admin/faith/BibleTab";
import PrayerTab from "@/components/admin/faith/PrayerTab";
import DisciplinesTab from "@/components/admin/faith/DisciplinesTab";
import StewardshipTab from "@/components/admin/faith/StewardshipTab";

const TABS = [
  { id: "today", label: "Today", icon: "fa-sun" },
  { id: "bible", label: "Bible", icon: "fa-book-bible" },
  { id: "prayer", label: "Prayer", icon: "fa-hands-praying" },
  { id: "habits", label: "Disciplines", icon: "fa-fire-flame-curved" },
  { id: "steward", label: "Stewardship", icon: "fa-hand-holding-heart" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export default function FaithClient() {
  const store = useFaith();
  const [tab, setTab] = useState<Tab>("today");
  const [at, setAt] = useState<Passage>(() => ({ ...wordFor(new Date()).ref }));

  // ?tab=prayer deep-links, and the tab survives a refresh.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("tab");
    if (q && TABS.some((t) => t.id === q)) setTab(q as Tab);
  }, []);

  function go(next: Tab) {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  }

  function read(p: Passage) {
    setAt(p);
    go("bible");
  }

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Morning devotion" : hour < 17 ? "Midday pause" : "Evening reflection";

  return (
    <div className="admin-page os-faith">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Faith</h1>
        <p className="admin-page-sub">{greeting} · {new Date().toLocaleDateString("en-GH", { weekday: "long", day: "numeric", month: "long" })}</p>
      </div>

      <nav className="os-faith-tabs" role="tablist" aria-label="Faith sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "active" : undefined} onClick={() => go(t.id)}>
            <i className={`fas ${t.icon}`} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      {store.loading ? (
        <div className="glass-card os-faith-card"><div className="os-reader-skel"><span /><span /><span /><span /></div></div>
      ) : (
        <>
          {tab === "today" && <TodayTab store={store} onRead={read} />}
          {tab === "bible" && <BibleTab store={store} at={at} onNavigate={setAt} />}
          {tab === "prayer" && <PrayerTab store={store} />}
          {tab === "habits" && <DisciplinesTab store={store} />}
          {tab === "steward" && <StewardshipTab store={store} />}
        </>
      )}
    </div>
  );
}
