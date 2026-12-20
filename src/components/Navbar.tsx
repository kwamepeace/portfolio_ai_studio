"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

export default function Navbar() {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setScrolled(window.scrollY > 50);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Scroll progress bar
  useEffect(() => {
    const handleScrollProgress = () => {
      const el = document.getElementById("scrollProgress");
      if (!el) return;
      const windowHeight =
        document.documentElement.scrollHeight -
        document.documentElement.clientHeight;
      const scrolled = windowHeight > 0 ? (window.scrollY / windowHeight) * 100 : 0;
      el.style.width = `${scrolled}%`;
    };

    window.addEventListener("scroll", handleScrollProgress, { passive: true });
    return () => window.removeEventListener("scroll", handleScrollProgress);
  }, []);

  const navClass = scrolled ? "scrolled" : "";

  const links = [
    { href: "/#about", label: "About" },
    { href: "/#services", label: "Services" },
    { href: "/#skills", label: "Skills" },
    { href: "/projects", label: "Work" },
  ];

  return (
    <nav id="navbar" className={navClass} aria-label="Primary navigation">
      <div className="container nav-content">
        <Link href="/" className="logo" aria-label="Elvis Ofori Nkrumah — home">
          <span className="logo-mark" aria-hidden="true">EO</span>
          <span className="logo-name">Elvis Ofori Nkrumah</span>
        </Link>

        <button
          className="mobile-toggle"
          id="mobileToggle"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label="Toggle menu"
          aria-expanded={menuOpen}
        >
          <span aria-hidden="true">{menuOpen ? "Close" : "Menu"}</span>
        </button>

        <div className={`nav-links${menuOpen ? " show" : ""}`} id="navLinks">
          {links.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className={pathname === href ? "active" : ""}
              onClick={() => setMenuOpen(false)}
            >
              {label}
            </Link>
          ))}
          <Link href="/contact" className="nav-cta" onClick={() => setMenuOpen(false)}>
            Start a project <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </div>
    </nav>
  );
}
