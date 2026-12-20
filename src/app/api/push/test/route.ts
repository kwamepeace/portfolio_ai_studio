import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { sendToSubscriptions, type PushSub } from "@/lib/push/server";
import { fcmConfigured, sendToFcmTokens, type FcmToken } from "@/lib/push/fcm";

export const runtime = "nodejs";

/**
 * POST /api/push/test — send a notification to this device, right now.
 *
 * The scheduled nudges only fire once a day, so without this there is no way to
 * tell a broken subscription from a quiet one. Reports exactly how many
 * subscriptions were reachable, and prunes any the push service has retired.
 */
export async function POST() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "not found" }, { status: 404 });

  const { data: subs } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth");

  const { data: fcmRows } = await supabase.from("fcm_tokens").select("id, token");

  const webSubs = (subs ?? []) as PushSub[];
  const tokens = (fcmRows ?? []) as FcmToken[];
  if (webSubs.length === 0 && tokens.length === 0) {
    return NextResponse.json(
      { error: "This device has no push subscription. Turn notifications on first." },
      { status: 400 }
    );
  }

  const payload = { title: "Life OS", body: "🔔 Test notification — push is working.", url: "/app", tag: "test" };
  const dead = webSubs.length ? await sendToSubscriptions(webSubs, payload) : [];
  // Without server credentials the phone can't be reached; say so rather than
  // counting it as delivered.
  const canFcm = fcmConfigured();
  const deadFcm = canFcm ? await sendToFcmTokens(tokens, payload) : [];
  if (deadFcm.length) await supabase.from("fcm_tokens").delete().in("id", deadFcm);

  // A subscription the push service rejects is gone for good; drop it so the
  // count stays honest and the daily cron stops trying.
  if (dead.length) {
    await supabase.from("push_subscriptions").delete().in("id", dead);
  }

  const sent = webSubs.length - dead.length + (canFcm ? tokens.length - deadFcm.length : 0);
  return NextResponse.json({
    ok: sent > 0,
    sent,
    expired: dead.length + deadFcm.length,
    ...(tokens.length && !canFcm
      ? { error: "The Android app is registered, but the server has no Firebase credentials (FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY)." }
      : sent === 0
        ? { error: "Every subscription was rejected. Turn notifications off and on again." }
        : {}),
  });
}
