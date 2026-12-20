package com.elvisnkrumah.lifeos.core.notify

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.elvisnkrumah.lifeos.BuildConfig
import com.elvisnkrumah.lifeos.LifeOsApp
import com.elvisnkrumah.lifeos.MainActivity
import com.elvisnkrumah.lifeos.R
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.postgrest.from
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * Server push (the cron's time-block, due-date, agenda and money nudges) over
 * Firebase Cloud Messaging, into the same `fcm_tokens` table the Capacitor
 * app used, so the server needs no change.
 *
 * Every step is guarded. The first native build crashed at startup through
 * Firebase; here a missing config or a failed registration just means no push.
 */
object Push {
    private const val TAG = "LifeOS.push"

    val configured get() = BuildConfig.FCM_APP_ID.isNotEmpty()
    private var ready = false

    fun init(context: Context) {
        if (!configured) return
        if (FirebaseApp.getApps(context).isNotEmpty()) { ready = true; return }
        runCatching {
            FirebaseApp.initializeApp(context, FirebaseOptions.Builder()
                .setApplicationId(BuildConfig.FCM_APP_ID)
                .setApiKey(BuildConfig.FCM_API_KEY)
                .setProjectId(BuildConfig.FCM_PROJECT_ID)
                .setGcmSenderId(BuildConfig.FCM_SENDER_ID)
                .build())
            ready = true
        }.onFailure { Log.w(TAG, "Firebase init failed", it) }
    }

    private suspend fun token(): String? = if (!ready) null else
        suspendCancellableCoroutine { cont ->
            FirebaseMessaging.getInstance().token
                .addOnSuccessListener { cont.resume(it) }
                .addOnFailureListener { Log.w(TAG, "no FCM token", it); cont.resume(null) }
        }

    /** Store this device's token for the signed-in user (what /api/push/register-native did). */
    suspend fun register(supabase: SupabaseClient, known: String? = null) {
        val uid = supabase.auth.currentUserOrNull()?.id ?: return
        val t = known ?: token() ?: return
        runCatching {
            supabase.from("fcm_tokens").upsert(jsonOf("token" to t, "user_id" to uid, "platform" to "android")) { onConflict = "token" }
        }.onFailure { Log.w(TAG, "token upload failed", it) }
    }

    /** On sign-out, stop this phone receiving the account's pushes. */
    suspend fun unregister(supabase: SupabaseClient) {
        val t = token() ?: return
        runCatching { supabase.from("fcm_tokens").delete { filter { eq("token", t) } } }
    }

    /** Which tab a push's `url` should open. */
    fun routeFor(url: String?): String? = when {
        url == null -> null
        "finance" in url || "wallet" in url || "budget" in url -> "wallet"
        "faith" in url -> "faith"
        "planner" in url || "board" in url -> "planner"
        else -> null
    }
}

/**
 * Pushes that arrive while Life OS is open are shown here; in the background
 * Android shows them itself from the message's notification block.
 */
class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        val graph = (application as LifeOsApp).graph
        graph.scope.launch { graph.awaitSession(); Push.register(graph.supabase, token) }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val n = message.notification ?: return
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return
        val tag = message.data["tag"]
        val open = PendingIntent.getActivity(
            this, (tag ?: n.title ?: "").hashCode(),
            Intent(this, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra("url", message.data["url"]),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, Reminders.CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_lifeos)
            .setColor(0xFF6383FF.toInt())
            .setContentTitle(n.title)
            .setContentText(n.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(n.body))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        // One notification per tag, so a nudge replaces the last instead of stacking.
        runCatching { NotificationManagerCompat.from(this).notify(tag, 0, notification) }
    }
}
