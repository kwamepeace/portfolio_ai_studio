"use client";

import { useEffect, useState } from "react";
import { SettingsGroup, SettingsRow } from "./settings/SettingsList";

/**
 * Install the dashboard as an app, for the browser. An already-installed PWA
 * renders nothing (the Android app is native, in native/).
 *
 * Chrome fires beforeinstallprompt when the site qualifies, and the event must
 * be captured — calling prompt() later without it does nothing. iOS never fires
 * it at all, so Safari gets written instructions instead of a dead button.
 */

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function InstallApp() {
  const [show, setShow] = useState(false);
  const [deferred, setDeferred] = useState<InstallPromptEvent | null>(null);
  const [isIos, setIsIos] = useState(false);
  const [status, setStatus] = useState("");

  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    if (standalone) return;
    setShow(true);

    setIsIos(/iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent));

    const onPrompt = (e: Event) => {
      e.preventDefault();                 // keep it for our own button
      setDeferred(e as InstallPromptEvent);
    };
    const onInstalled = () => { setShow(false); setDeferred(null); };

    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  async function install() {
    if (!deferred) return;
    setStatus("");
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    setDeferred(null);                    // the event is single-use
    if (outcome === "dismissed") setStatus("Dismissed. Reload the page to be asked again.");
  }

  if (!show) return null;

  const sub = status
    || (isIos ? "In Safari, tap Share, then Add to Home Screen."
      : deferred ? "Full screen, with its own icon and notifications."
      : "Use your browser menu's Install app item.");

  return (
    <SettingsGroup title="Install">
      <SettingsRow
        icon="mobile-screen-button"
        tone="#12a150"
        title="Install Life OS"
        sub={sub}
        onClick={deferred ? install : undefined}
        chevron={!!deferred}
      />
    </SettingsGroup>
  );
}
