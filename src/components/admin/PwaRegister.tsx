"use client";

import { useEffect } from "react";

/** Registers the service worker on every dashboard load so the PWA meets
 *  install criteria (Chrome only offers a real "Install app" — not a shortcut —
 *  when an active SW with a fetch handler controls the page). Renders nothing. */
export default function PwaRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}
