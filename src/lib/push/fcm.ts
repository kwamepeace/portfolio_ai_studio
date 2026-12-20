import type { App } from "firebase-admin/app";
import type { PushPayload } from "@/lib/push/server";

/**
 * Sends a payload to native devices via FCM (HTTP v1) using firebase-admin.
 * Mirrors `sendToSubscriptions`: returns the ids of tokens that are no longer
 * valid so the caller can prune them.
 *
 * Credentials come from FCM_PROJECT_ID / FCM_CLIENT_EMAIL / FCM_PRIVATE_KEY. If
 * they aren't configured this is a no-op (returns []), so the existing web-push
 * pipeline keeps working without Firebase set up.
 */

export interface FcmToken {
  id: string;
  token: string;
}

let appPromise: Promise<App | null> | null = null;

/** True when the server has Firebase credentials to send with. */
export function fcmConfigured(): boolean {
  return Boolean(process.env.FCM_PROJECT_ID && process.env.FCM_CLIENT_EMAIL && process.env.FCM_PRIVATE_KEY);
}

async function getApp(): Promise<App | null> {
  if (!appPromise) {
    appPromise = (async () => {
      const projectId = process.env.FCM_PROJECT_ID;
      const clientEmail = process.env.FCM_CLIENT_EMAIL;
      // Vercel-style env vars escape newlines — restore them.
      const privateKey = process.env.FCM_PRIVATE_KEY?.replace(/\\n/g, "\n");
      if (!projectId || !clientEmail || !privateKey) return null;

      const { initializeApp, getApps, cert } = await import("firebase-admin/app");
      const existing = getApps();
      if (existing.length) return existing[0];
      return initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
    })();
  }
  return appPromise;
}

export async function sendToFcmTokens(tokens: FcmToken[], payload: PushPayload): Promise<string[]> {
  if (!tokens.length) return [];
  const app = await getApp();
  if (!app) return []; // FCM not configured — skip silently.

  const { getMessaging } = await import("firebase-admin/messaging");
  const messaging = getMessaging(app);

  const dead: string[] = [];
  await Promise.all(
    tokens.map(async (t) => {
      try {
        await messaging.send({
          token: t.token,
          notification: { title: payload.title, body: payload.body },
          data: { url: payload.url ?? "/", ...(payload.tag ? { tag: payload.tag } : {}) },
          // Shown by Android itself, like any installed app: Life OS's own
          // channel (heads-up, sound), the cross status-bar icon tinted in the
          // app's blue, and one notification per tag so a nudge replaces the
          // last one instead of stacking.
          android: {
            priority: "high",
            notification: {
              channelId: "lifeos",
              icon: "ic_stat_lifeos",
              color: "#6383ff",
              tag: payload.tag,
              defaultSound: true,
            },
          },
        });
      } catch (err: unknown) {
        const code =
          (err as { code?: string }).code ??
          (err as { errorInfo?: { code?: string } }).errorInfo?.code;
        if (
          code === "messaging/registration-token-not-registered" ||
          code === "messaging/invalid-registration-token" ||
          code === "messaging/invalid-argument"
        ) {
          dead.push(t.id);
        } else {
          console.error("fcm send failed:", code, err);
        }
      }
    })
  );
  return dead;
}
