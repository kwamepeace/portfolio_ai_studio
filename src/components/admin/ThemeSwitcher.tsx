"use client";

import { useEffect, useState } from "react";

type Theme = "system" | "light" | "dark";

const NEXT: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
const ICON: Record<Theme, string> = { system: "circle-half-stroke", light: "sun", dark: "moon" };
const LABEL: Record<Theme, string> = { system: "System", light: "Light", dark: "Dark" };
const EVENT = "admin-theme-change";

function apply(theme: Theme) {
  const shell = document.querySelector(".admin-shell");
  if (!shell) return;
  // "system" removes the override so prefers-color-scheme drives the look.
  if (theme === "system") shell.removeAttribute("data-theme");
  else shell.setAttribute("data-theme", theme);
}

/**
 * The current theme, shared by every control that shows it — the sidebar
 * toggle and the Settings picker are both mounted at once and must agree.
 */
function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>("system");

  useEffect(() => {
    let saved: Theme = "system";
    try { saved = (localStorage.getItem("admin-theme") as Theme) || "system"; } catch {}
    setTheme(saved);
    apply(saved);
    const onChange = (e: Event) => setTheme((e as CustomEvent<Theme>).detail);
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
  }, []);

  function set(next: Theme) {
    try { localStorage.setItem("admin-theme", next); } catch {}
    apply(next);
    window.dispatchEvent(new CustomEvent<Theme>(EVENT, { detail: next }));
  }

  return [theme, set];
}

export default function ThemeSwitcher() {
  const [theme, set] = useTheme();
  return (
    <button className="theme-switcher" onClick={() => set(NEXT[theme])} title={`Theme: ${LABEL[theme]} (tap to change)`}>
      <i className={`fas fa-${ICON[theme]}`} />
      {LABEL[theme]}
    </button>
  );
}

/** Three preview cards for Settings. */
export function ThemePicker() {
  const [theme, set] = useTheme();
  return (
    <div className="os-theme-pick" role="radiogroup" aria-label="Theme">
      {(["light", "dark", "system"] as const).map((t) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={theme === t}
          className={`os-theme-opt${theme === t ? " active" : ""}`}
          onClick={() => set(t)}
        >
          <span className={`os-theme-swatch ${t}`} />
          <span><i className={`fas fa-${ICON[t]}`} style={{ marginRight: ".4rem" }} />{LABEL[t]}</span>
        </button>
      ))}
    </div>
  );
}
