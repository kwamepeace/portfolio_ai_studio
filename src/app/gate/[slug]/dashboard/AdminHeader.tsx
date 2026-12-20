"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import { localList } from "@/lib/data/repo";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import { useRouter } from "next/navigation";
import { enablePush, sendTestPush } from "@/lib/push/client";

interface Notif {
  id: string;
  title: string;
  sub: string;
  icon: string;
  color: string;
  unread: boolean;
  href: string;
}

export default function AdminHeader({ slug, userEmail }: { slug: string; userEmail: string }) {
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [notifRead, setNotifRead] = useState(false);
  const router = useRouter();

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setShowProfile(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Real notifications from board cards + subscriptions + debts.
  const loadNotifs = useCallback(async () => {
    const today = new Date().toLocaleDateString("en-CA"); // local yyyy-mm-dd
    const board = `/gate/${slug}/dashboard/board`;
    const [cards, subs, debts] = await Promise.all([
      localList<{ id: string; status: string; encrypted_data: string }>("board_cards"),
      localList<{ id: string; encrypted_data: string }>("subscriptions"),
      localList<{ id: string; encrypted_data: string; due_date: string | null; is_closed: boolean }>("debts"),
    ]);
    const list: Notif[] = [];

    for (const row of cards) {
      if (row.status === "done") continue;
      let p: { title?: string; due_date?: string; scheduled_date?: string; scheduled_start?: string };
      try { p = JSON.parse(row.encrypted_data); } catch { continue; }
      const title = p.title || "Untitled task";
      if (p.due_date && p.due_date < today) list.push({ id: `c-${row.id}`, title, sub: `Overdue — was due ${p.due_date}`, icon: "fa-triangle-exclamation", color: "#ff3b30", unread: true, href: board });
      else if (p.due_date === today) list.push({ id: `c-${row.id}`, title, sub: "Due today", icon: "fa-calendar-day", color: "#ff9500", unread: true, href: board });
      else if (p.scheduled_date === today) list.push({ id: `c-${row.id}`, title, sub: p.scheduled_start ? `Scheduled at ${p.scheduled_start}` : "Scheduled today", icon: "fa-clock", color: "#0a84ff", unread: false, href: board });
    }

    for (const row of subs) {
      let p: { name?: string; amount?: number; nextBillingDate?: string };
      try { p = JSON.parse(row.encrypted_data); } catch { continue; }
      if (!p.nextBillingDate) continue;
      const amt = p.amount ? ` · ₵${Number(p.amount).toLocaleString()}` : "";
      const href = `/gate/${slug}/dashboard/subscriptions`;
      if (p.nextBillingDate < today) list.push({ id: `s-${row.id}`, title: p.name || "Subscription", sub: `Payment overdue${amt}`, icon: "fa-rotate", color: "#ff3b30", unread: true, href });
      else if (p.nextBillingDate === today) list.push({ id: `s-${row.id}`, title: p.name || "Subscription", sub: `Bills today${amt}`, icon: "fa-rotate", color: "#ff9500", unread: true, href });
    }

    for (const row of debts) {
      if (row.is_closed || !row.due_date) continue;
      let p: { label?: string; counterparty?: string };
      try { p = JSON.parse(row.encrypted_data); } catch { continue; }
      const name = p.label || p.counterparty || "Debt";
      const href = `/gate/${slug}/dashboard/debts`;
      if (row.due_date < today) list.push({ id: `d-${row.id}`, title: name, sub: `Debt overdue — was due ${row.due_date}`, icon: "fa-hand-holding-dollar", color: "#ff3b30", unread: true, href });
      else if (row.due_date === today) list.push({ id: `d-${row.id}`, title: name, sub: "Debt due today", icon: "fa-hand-holding-dollar", color: "#ff9500", unread: true, href });
    }

    const rank = (s: string) => (/overdue/i.test(s) ? 0 : /today/i.test(s) ? 1 : 2);
    list.sort((a, b) => rank(a.sub) - rank(b.sub));
    setNotifs(list.slice(0, 12));
  }, [slug]);

  useEffect(() => {
    loadNotifs();
    const onFocus = () => loadNotifs();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadNotifs]);
  useSyncedRefresh(["board_cards", "subscriptions", "debts"], loadNotifs);

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push(`/gate/${slug}`);
  }

  const requestNotificationPermission = async () => {
    const res = await enablePush();
    if (res.ok) {
      alert("Notifications enabled! Sending a test push…");
      const sent = await sendTestPush();
      if (!sent) alert("Subscribed, but the test push could not be sent. Check that VAPID keys are configured.");
    } else if (res.reason === "unsupported") {
      alert("This browser/device doesn't support push notifications. On iPhone, add this app to your Home Screen first, then enable from there.");
    } else if (res.reason === "denied") {
      alert("Notifications were blocked. Enable them in your browser/site settings to receive reminders.");
    } else if (res.reason === "no-key") {
      alert("Push is not configured yet (missing VAPID public key).");
    } else {
      alert(`Could not enable notifications: ${res.message ?? "unknown error"}`);
    }
  };

  const handleTestPush = async () => {
    const sent = await sendTestPush();
    alert(sent ? "Test notification sent!" : "Could not send — enable notifications first.");
  };

  const searchLinks = [
    { name: "Overview", url: `/gate/${slug}/dashboard`, icon: "fa-house" },
    { name: "Finance", url: `/gate/${slug}/dashboard/finance`, icon: "fa-coins" },
    { name: "Investments", url: `/gate/${slug}/dashboard/investments`, icon: "fa-chart-pie" },
    { name: "Journal", url: `/gate/${slug}/dashboard/journal`, icon: "fa-pen-to-square" },
    { name: "Planner", url: `/gate/${slug}/dashboard/planner`, icon: "fa-list-check" },
    { name: "Earnings", url: `/gate/${slug}/dashboard/earnings`, icon: "fa-trophy" },
    { name: "Debts", url: `/gate/${slug}/dashboard/debts`, icon: "fa-hand-holding-dollar" },
    { name: "Settings", url: `/gate/${slug}/dashboard/settings`, icon: "fa-cog" },
  ];
  const filteredLinks = searchLinks.filter(l => l.name.toLowerCase().includes(searchQuery.toLowerCase()));

  return (
    <header className={`admin-topbar-desktop${searchOpen ? " search-open" : ""}`}>
      {/* Brand (mobile only — desktop shows it in the sidebar) */}
      <div className="admin-header-logo">
        <span className="admin-logo-mark">KP</span>
        <span className="admin-logo-copy"><strong>Life OS</strong><small>Faith · Money · Growth</small></span>
      </div>

      {/* Global search */}
      <div className="admin-search-wrapper" style={{ position: "relative" }}>
        <i className="fas fa-search"></i>
        <input
          ref={searchInputRef}
          type="text"
          placeholder="Search Life OS..."
          className="admin-search-input"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          onFocus={() => setIsSearchFocused(true)}
          onBlur={() => setTimeout(() => setIsSearchFocused(false), 200)}
        />
        <button type="button" className="admin-search-close" onClick={() => { setSearchOpen(false); setSearchQuery(""); }} aria-label="Close search">
          <i className="fas fa-xmark"></i>
        </button>
        {isSearchFocused && searchQuery && (
          <div className="admin-dropdown-menu" style={{ display: 'block', top: '100%', left: 0, marginTop: '0.5rem', width: '100%', minWidth: '250px' }}>
            <div className="dropdown-items">
              {filteredLinks.length > 0 ? filteredLinks.map(link => (
                <a key={link.url} href={link.url} className="dropdown-item">
                  <i className={`fas ${link.icon}`}></i> {link.name}
                </a>
              )) : (
                <div style={{ padding: '0.5rem 1rem', color: 'var(--a-muted)', fontSize: '0.85rem' }}>No results found</div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="admin-topbar-actions">
        {/* Search toggle (mobile only) */}
        <button type="button" className="admin-icon-btn admin-search-toggle" onClick={() => { setSearchOpen(true); setTimeout(() => searchInputRef.current?.focus(), 60); }} aria-label="Search">
          <i className="fas fa-search"></i>
        </button>

        {/* Notification Bell */}
        <div className="admin-dropdown-container" ref={notifRef}>
          <button className="admin-icon-btn" onClick={() => { if (!showNotifications) loadNotifs(); setShowNotifications(!showNotifications); }} aria-label="Notifications">
            <i className="fas fa-bell"></i>
            {!notifRead && notifs.some((n) => n.unread) && (
              <span className="admin-notification-badge">{notifs.filter((n) => n.unread).length}</span>
            )}
          </button>

          {showNotifications && (
            <div className="admin-dropdown-menu notifications-menu">
              <div className="dropdown-header">
                <h4>Notifications</h4>
                {notifs.some((n) => n.unread) && !notifRead && (
                  <button onClick={() => setNotifRead(true)} style={{ fontSize: "0.75rem", color: "var(--a-primary)", background: "none", border: "none", cursor: "pointer", fontFamily: "inherit" }}>Mark all as read</button>
                )}
              </div>
              <div className="dropdown-items">
                {notifs.length === 0 ? (
                  <div style={{ padding: "1.75rem 1rem", textAlign: "center", color: "var(--a-muted)", fontSize: "0.85rem" }}>
                    <i className="fas fa-circle-check" style={{ color: "#34c759", marginRight: "0.4rem" }} />You&apos;re all caught up.
                  </div>
                ) : (
                  notifs.map((n) => (
                    <a key={n.id} href={n.href} className={`notification-item${n.unread && !notifRead ? " unread" : ""}`} style={{ textDecoration: "none" }}>
                      <div className="notif-icon" style={{ background: `${n.color}1f` }}>
                        <i className={`fas ${n.icon}`} style={{ color: n.color }}></i>
                      </div>
                      <div className="notif-content">
                        <p><strong>{n.title}</strong></p>
                        <span>{n.sub}</span>
                      </div>
                      {n.unread && !notifRead && <div className="notif-dot"></div>}
                    </a>
                  ))
                )}
              </div>
              <div className="dropdown-footer">
                <a href={`/gate/${slug}/dashboard/board`}>Open the board</a>
              </div>
            </div>
          )}
        </div>

        {/* User Profile */}
        <div className="admin-dropdown-container" ref={profileRef}>
          <button className="admin-profile-btn admin-profile-btn--compact" onClick={() => setShowProfile(!showProfile)} aria-label="Account">
            <div className="profile-avatar">
              {userEmail.charAt(0).toUpperCase()}
            </div>
          </button>

          {showProfile && (
            <div className="admin-dropdown-menu profile-menu">
              <div className="profile-header-dropdown">
                <div className="profile-avatar lg">
                  {userEmail.charAt(0).toUpperCase()}
                </div>
                <div>
                  <p className="profile-email-full">{userEmail}</p>
                  <span className="pro-badge" style={{ background: 'rgba(16, 185, 129, 0.1)', color: '#10b981' }}>OWNER</span>
                </div>
              </div>
              <div className="dropdown-divider"></div>
              <button onClick={requestNotificationPermission} className="dropdown-item" style={{ width: '100%', textAlign: 'left', border: 'none', background: 'none', cursor: 'pointer' }}>
                <i className="fas fa-bell"></i> Enable Notifications
              </button>
              <button onClick={handleTestPush} className="dropdown-item" style={{ width: '100%', textAlign: 'left', border: 'none', background: 'none', cursor: 'pointer' }}>
                <i className="fas fa-paper-plane"></i> Send Test Notification
              </button>
              <a href={`/gate/${slug}/dashboard/settings`} className="dropdown-item">
                <i className="fas fa-cog"></i> Settings
              </a>
              <div className="dropdown-divider"></div>
              <button onClick={handleSignOut} className="dropdown-item text-danger" style={{ width: '100%', textAlign: 'left', border: 'none', background: 'none', cursor: 'pointer' }}>
                <i className="fas fa-right-from-bracket"></i> Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
