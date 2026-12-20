"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

interface Props {
  slug: string;
}

export default function MobileBottomNav({ slug }: Props) {
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);

  // Avoid hydration mismatch by waiting for mount
  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const items = [
    { href: `/gate/${slug}/dashboard`, icon: "fas fa-house", label: "Home" },
    { href: `/gate/${slug}/dashboard/finance`, icon: "fas fa-wallet", label: "Wallet" },
    { href: `/gate/${slug}/dashboard/faith`, icon: "fas fa-dove", label: "Faith" },
    { href: `/gate/${slug}/dashboard/planner`, icon: "fas fa-calendar-check", label: "Planner" },
  ];

  function handleOpenMenu() {
    window.dispatchEvent(new Event("toggle-admin-popup"));
  }

  return (
    <div className="mobile-only-nav-container">
      <nav className="lg-dock">
        {items.map(({ href, icon, label }) => {
          const isActive = pathname === href || (href !== `/gate/${slug}/dashboard` && pathname?.startsWith(href));
          return (
            <Link key={href} href={href} className={`lg-dock-item${isActive ? " active" : ""}`}>
              <i className={icon} />
              <span>{label}</span>
            </Link>
          );
        })}

        <button onClick={handleOpenMenu} className="lg-dock-item" type="button">
          <i className="fas fa-bars-staggered" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
