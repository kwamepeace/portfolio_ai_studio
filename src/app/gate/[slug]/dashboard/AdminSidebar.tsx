"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, useEffect, Fragment } from "react";
import { createClient } from "@/lib/supabase/client";
import ThemeSwitcher from "@/components/admin/ThemeSwitcher";

interface Props {
  slug: string;
}

// Grouped by intent. What you open every day comes first (Home, Faith, AI),
// then money in the order it moves, then growth (goals, the weekly review and
// the journal it reads from), then work, then reference.
const navItems = [
  { href: "dashboard",              icon: "fas fa-house",               label: "Home",          section: "Daily" },
  { href: "dashboard/faith",        icon: "fas fa-dove",                label: "Faith",         section: "Daily" },
  { href: "dashboard/assistant",    icon: "fas fa-wand-magic-sparkles", label: "Ask AI",        section: "Daily" },

  { href: "dashboard/finance",      icon: "fas fa-wallet",              label: "Wallet",        section: "Money" },
  { href: "dashboard/plan",         icon: "fas fa-compass",             label: "Budget & Plan", section: "Money" },
  { href: "dashboard/earnings",     icon: "fas fa-sack-dollar",         label: "Earnings",      section: "Money" },
  { href: "dashboard/investments",  icon: "fas fa-chart-line",          label: "Investments",   section: "Money" },
  { href: "dashboard/debts",        icon: "fas fa-hand-holding-dollar", label: "Debts",         section: "Money" },
  { href: "dashboard/subscriptions",icon: "fas fa-rotate",              label: "Subscriptions", section: "Money" },

  { href: "dashboard/goals",        icon: "fas fa-bullseye",            label: "Goals",         section: "Grow" },
  { href: "dashboard/review",       icon: "fas fa-flag-checkered",      label: "Reviews",       section: "Grow" },
  { href: "dashboard/journal",      icon: "fas fa-book-open",           label: "Journal",       section: "Grow" },

  { href: "dashboard/planner",      icon: "fas fa-calendar-check",      label: "Planner",       section: "Work" },
  { href: "dashboard/board",        icon: "fas fa-table-columns",       label: "Board",         section: "Work" },
  { href: "dashboard/crm",          icon: "fas fa-address-card",        label: "Contacts",      section: "Work" },

  { href: "dashboard/vault",        icon: "fas fa-vault",               label: "Vault",         section: "Keep" },
];

// Pages already on the mobile dock (MobileBottomNav), left out of its "More" sheet.
const DOCK_HREFS = new Set(["dashboard", "dashboard/finance", "dashboard/faith", "dashboard/planner"]);

export default function AdminSidebar({ slug }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [popupOpen, setPopupOpen] = useState(false);

  // Close popup on route change
  useEffect(() => { setPopupOpen(false); }, [pathname]);

  // Prevent body scroll when popup is open
  useEffect(() => {
    document.body.style.overflow = popupOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [popupOpen]);

  // Listen to window-level custom events to toggle popup from mobile bottom nav
  useEffect(() => {
    const handleToggle = () => setPopupOpen((prev) => !prev);
    window.addEventListener("toggle-admin-popup", handleToggle);
    return () => window.removeEventListener("toggle-admin-popup", handleToggle);
  }, []);

  async function handleSignOut() {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.push(`/gate/${slug}`);
  }

  const NavLinks = ({ onClick }: { onClick?: () => void }) => (
    <>
      <nav className="admin-nav">
        {navItems.map(({ href, icon, label, section }, i) => {
          const fullPath = `/gate/${slug}/${href}`;
          const isExactDashboard = href === "dashboard";
          const isActive = pathname != null && (
            isExactDashboard
              ? pathname === fullPath          // Overview only highlights on exact match
              : (pathname === fullPath || pathname.startsWith(fullPath + "/"))
          );
          const startsSection = section !== navItems[i - 1]?.section;
          return (
            <Fragment key={href}>
            {startsSection && <p className="admin-nav-section">{section}</p>}
            <Link
              href={fullPath}
              className={`admin-nav-item${isActive ? " active" : ""}`}
              aria-current={isActive ? "page" : undefined}
              onClick={onClick}
            >
              <i className={icon} />
              <span>{label}</span>
            </Link>
            </Fragment>
          );
        })}
      </nav>
      <div className="admin-sidebar-bottom">
        <div className="admin-system-status">
          <span className="admin-status-pulse" />
          <div><strong>System online</strong><small>Local mirror synced</small></div>
        </div>
        <ThemeSwitcher />
        <button className="admin-signout" onClick={handleSignOut}>
          <i className="fas fa-right-from-bracket" />
          <span>Sign out</span>
        </button>
      </div>
    </>
  );

  return (
    <>
      {/* Mobile top bar removed — brand now lives in the single header bar,
          and nav lives in the bottom dock → "More". */}

      {/* ── Mobile bottom popup sheet overlay ─────────────────────── */}
      <div
        className={`admin-popup-overlay${popupOpen ? " open" : ""}`}
        onClick={() => setPopupOpen(false)}
        aria-hidden="true"
      />

      {/* ── Mobile bottom popup sheet ─────────────────────────────── */}
      <div className={`admin-popup-sheet${popupOpen ? " open" : ""}`}>
        <div className="admin-popup-pill" />

        <div className="admin-popup-header">
          <div className="admin-logo">
            <span className="admin-logo-mark">KP</span>
            <span className="admin-logo-copy"><strong>Life OS</strong><small>Faith · Money · Growth</small></span>
          </div>
          <button
            className="admin-popup-close"
            onClick={() => setPopupOpen(false)}
            aria-label="Close navigation"
          >
            <i className="fas fa-xmark" />
          </button>
        </div>

        <nav className="admin-popup-sections">
          {[...new Set(navItems.map((n) => n.section))].map((section) => {
            const items = navItems.filter((n) => n.section === section && !DOCK_HREFS.has(n.href));
            if (items.length === 0) return null;
            return (
              <div key={section}>
                <p className="admin-nav-section">{section}</p>
                <div className="admin-popup-grid">
                  {items.map(({ href, icon, label }) => {
                    const fullPath = `/gate/${slug}/${href}`;
                    const isActive = pathname != null && (pathname === fullPath || pathname.startsWith(fullPath + "/"));
                    return (
                      <Link
                        key={href}
                        href={fullPath}
                        className={`admin-popup-item${isActive ? " active" : ""}`}
                        aria-current={isActive ? "page" : undefined}
                        onClick={() => setPopupOpen(false)}
                      >
                        <i className={icon} />
                        <span>{label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="admin-popup-bottom">
          <ThemeSwitcher />
          <button className="admin-signout" onClick={handleSignOut}>
            <i className="fas fa-right-from-bracket" />
            <span>Sign out</span>
          </button>
        </div>
      </div>

      {/* ── Desktop sidebar (unchanged) ─────────────────────────── */}
      <aside className="admin-sidebar">
        <div className="admin-logo">
          <span className="admin-logo-mark">KP</span>
          <span className="admin-logo-copy"><strong>Life OS</strong><small>Faith · Money · Growth</small></span>
        </div>
        <NavLinks />
      </aside>
    </>
  );
}
