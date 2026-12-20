package com.elvisnkrumah.lifeos.core.notify

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.elvisnkrumah.lifeos.MainActivity
import com.elvisnkrumah.lifeos.R
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

/**
 * The two daily reminders the Capacitor app scheduled (components/admin/NativeReminders):
 * the Daily Word at 06:00 and an evening check-in at 20:30. Scheduled on the
 * phone, so they need no server and arrive offline.
 *
 * Inexact alarms (setAndAllowWhileIdle) — a few minutes' drift is fine for a
 * nudge, and exact alarms need a permission Android now discourages.
 */
object Reminders {
    const val CHANNEL = "lifeos"
    const val EXTRA_ROUTE = "lifeos.route"

    enum class Kind(val id: Int, val time: LocalTime, val title: String, val body: String, val route: String) {
        Word(6001, LocalTime.of(6, 0), "Your Daily Word is ready", "A verse, a question to sit with, and one step for today.", "faith"),
        Evening(6002, LocalTime.of(20, 30), "Evening check-in", "Tick off today's tasks, log your spending, and give thanks.", "planner"),
    }

    fun createChannel(context: Context) {
        val channel = NotificationChannel(CHANNEL, "Life OS", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Daily Word, reminders and money nudges"
            enableVibration(true)
        }
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    private fun pending(context: Context, kind: Kind): PendingIntent =
        PendingIntent.getBroadcast(
            context, kind.id,
            Intent(context, ReminderReceiver::class.java).putExtra("kind", kind.name),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    /** Next occurrence of [time] after now, in the phone's time zone. */
    private fun nextAt(time: LocalTime): Long {
        val zone = ZoneId.systemDefault()
        var at = LocalDateTime.of(LocalDate.now(zone), time)
        if (!at.isAfter(LocalDateTime.now(zone))) at = at.plusDays(1)
        return at.atZone(zone).toInstant().toEpochMilli()
    }

    fun schedule(context: Context, kind: Kind) {
        context.getSystemService(AlarmManager::class.java)
            .setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextAt(kind.time), pending(context, kind))
    }

    /** Turn both reminders on or off. Rescheduling is idempotent: the PendingIntent is replaced, never duplicated. */
    fun apply(context: Context, enabled: Boolean) {
        val alarms = context.getSystemService(AlarmManager::class.java)
        for (k in Kind.entries) {
            if (enabled) schedule(context, k) else alarms.cancel(pending(context, k))
        }
    }

    fun show(context: Context, kind: Kind) {
        if (!NotificationManagerCompat.from(context).areNotificationsEnabled()) return
        val open = PendingIntent.getActivity(
            context, kind.id,
            Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra(EXTRA_ROUTE, kind.route),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_lifeos)
            .setColor(0xFF6383FF.toInt())
            .setContentTitle(kind.title)
            .setContentText(kind.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(kind.body))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        runCatching { NotificationManagerCompat.from(context).notify(kind.id, n) }
    }
}

/** Fires a reminder, then books the same one for tomorrow. */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val kind = intent.getStringExtra("kind")?.let { runCatching { Reminders.Kind.valueOf(it) }.getOrNull() } ?: return
        Reminders.show(context, kind)
        Reminders.schedule(context, kind)
    }
}

/** Alarms don't survive a reboot or an app update; put them back. */
class RescheduleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val on = context.getSharedPreferences("lifeos_reminders", Context.MODE_PRIVATE).getBoolean("on", true)
        Reminders.apply(context, on)
    }
}
