"use client";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export type PushResult =
  | { ok: true }
  | { ok: false; reason: "unsupported" | "denied" | "no-key" | "error"; message?: string };

/** Registers the SW, asks permission, subscribes to push, and stores the
 *  subscription server-side. Safe to call repeatedly (idempotent upsert). */
export async function enablePush(): Promise<PushResult> {
  if (typeof window === "undefined") return { ok: false, reason: "unsupported" };
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    return { ok: false, reason: "unsupported" };
  }
  const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!vapid) return { ok: false, reason: "no-key" };

  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return { ok: false, reason: "denied" };

    const reg = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid) as BufferSource,
      });
    }

    const json = sub.toJSON();
    const res = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
    });
    if (!res.ok) return { ok: false, reason: "error", message: `subscribe failed (${res.status})` };
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: "error", message: err instanceof Error ? err.message : String(err) };
  }
}

export interface TestResult { ok: boolean; message: string }

/**
 * Fire a notification at this device now.
 *
 * Reports what actually happened rather than a bare true/false: a silent
 * failure is indistinguishable from a blocked notification otherwise, and that
 * is the difference between "fix the subscription" and "fix Android settings".
 */
export async function sendTestPush(): Promise<TestResult> {
  // Permission can be revoked in OS settings long after subscribing, and the
  // server has no way to know — so check locally first.
  if (typeof Notification !== "undefined" && Notification.permission !== "granted") {
    return {
      ok: false,
      message: Notification.permission === "denied"
        ? "Notifications are blocked for this site. Allow them in your browser or Android settings, then try again."
        : "Notifications aren't enabled yet — turn them on first.",
    };
  }

  try {
    const res = await fetch("/api/push/test", { method: "POST" });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, message: json.error || `Request failed (${res.status}).` };
    if (!json.sent) return { ok: false, message: json.error || "Nothing was delivered." };
    return {
      ok: true,
      message: `Sent to ${json.sent} device${json.sent === 1 ? "" : "s"}.` +
        (json.expired ? ` ${json.expired} expired subscription removed.` : ""),
    };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : "Could not reach the server." };
  }
}
