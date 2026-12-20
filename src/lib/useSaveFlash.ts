"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A brief "Saved" state on a button after a write succeeds.
 *
 * A spinner that simply disappears leaves you guessing whether the thing
 * actually landed — especially on a phone, where the form often closes at the
 * same moment. Confirming for a beat and then returning to normal answers that
 * without leaving a message on screen to dismiss.
 *
 * The timer is cleared on unmount, so a form that closes on save cannot call
 * setState on a component that is already gone.
 */
export function useSaveFlash(ms = 1800) {
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const flash = useCallback(() => {
    clear();
    setSaved(true);
    timer.current = setTimeout(() => setSaved(false), ms);
  }, [clear, ms]);

  /** Drop the confirmation immediately — for when a form is reopened. */
  const reset = useCallback(() => {
    clear();
    setSaved(false);
  }, [clear]);

  useEffect(() => clear, [clear]);

  return { saved, flash, reset };
}

/**
 * What a save button should show right now.
 *
 * Keeping this in one place means every button in the app confirms the same
 * way, rather than each form inventing its own wording.
 */
export function saveLabel(
  opts: { saving: boolean; saved: boolean; idle: string; savedText?: string }
): { text: string; icon: string | null; disabled: boolean } {
  if (opts.saving) return { text: "", icon: "fas fa-circle-notch fa-spin", disabled: true };
  if (opts.saved) return { text: opts.savedText ?? "Saved", icon: "fas fa-check", disabled: true };
  return { text: opts.idle, icon: null, disabled: false };
}
