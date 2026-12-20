import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { CacheFirst, Serwist } from "serwist";

declare global {
  interface ServiceWorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  // No runtime caching for pages or data. Every page and API response comes
  // from the network, so what you see is always what the server holds — no
  // stale dashboard, no figures from a previous session. The service worker
  // stays because push notifications and installing to the home screen both
  // require one.
  //
  // The one exception is Scripture: /bible/* is public-domain text that never
  // changes, so each book is kept after its first read and works offline.
  runtimeCaching: [
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/bible/"),
      handler: new CacheFirst({ cacheName: "bible" }),
    },
  ],
});

serwist.addEventListeners();

// Purge caches written by earlier versions, which would otherwise keep serving
// saved pages long after runtime caching was switched off.
(self as unknown as {
  addEventListener(t: "activate", l: (e: { waitUntil(p: Promise<unknown>): void }) => void): void;
}).addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k === "pages" || k === "google-fonts" || k === "cloudinary-images")
          .map((k) => caches.delete(k))
      );
    })()
  );
});

// ─── Web Push ─────────────────────────────────────────────────────────────────
// The project's tsconfig uses the DOM lib (not webworker), so the SW globals
// aren't typed here. Declare the minimal surface we actually use.
interface PushMessageDataLike { json(): unknown; text(): string }
interface PushEventLike { data: PushMessageDataLike | null; waitUntil(p: Promise<unknown>): void }
interface WindowClientLike { navigate(url: string): Promise<unknown>; focus(): Promise<unknown> }
interface NotificationClickEventLike {
  notification: { close(): void; data?: { url?: string } };
  waitUntil(p: Promise<unknown>): void;
}
interface PushSwScope {
  addEventListener(type: "push", listener: (e: PushEventLike) => void): void;
  addEventListener(type: "notificationclick", listener: (e: NotificationClickEventLike) => void): void;
  registration: { showNotification(title: string, options?: Record<string, unknown>): Promise<void> };
  clients: {
    matchAll(o?: { type?: string; includeUncontrolled?: boolean }): Promise<WindowClientLike[]>;
    openWindow(url: string): Promise<unknown>;
  };
}
const swScope = self as unknown as PushSwScope;
const NOTIF_ICON = "/favicon_io/android-chrome-192x192.png";

swScope.addEventListener("push", (event) => {
  let data: { title?: string; body?: string; url?: string; tag?: string } = {};
  try {
    const raw = event.data ? event.data.json() : {};
    if (raw && typeof raw === "object") data = raw as typeof data;
  } catch {
    data = { body: event.data?.text() };
  }
  event.waitUntil(
    swScope.registration.showNotification(data.title || "Life OS", {
      body: data.body || "",
      icon: NOTIF_ICON,
      badge: NOTIF_ICON,
      tag: data.tag,
      data: { url: data.url || "/" },
    })
  );
});

swScope.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    swScope.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        client.navigate(url).catch(() => {});
        return client.focus();
      }
      return swScope.clients.openWindow(url);
    })
  );
});
