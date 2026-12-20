package com.elvisnkrumah.lifeos.widget

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.service.quicksettings.TileService
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import com.elvisnkrumah.lifeos.MainActivity
import com.elvisnkrumah.lifeos.R
import com.elvisnkrumah.lifeos.core.notify.Reminders

/**
 * Two fast ways to log money without hunting for the screen: long-press the
 * app icon ("Add transaction", "Move money"), or a Quick Settings tile. Both
 * open the app — behind the app lock — straight to the add sheet.
 */

fun quickIntent(context: Context, route: String): Intent =
    Intent(context, MainActivity::class.java)
        .setAction(Intent.ACTION_VIEW)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        .putExtra(Reminders.EXTRA_ROUTE, route)

/** Long-press shortcuts on the launcher icon. Dynamic, so they follow the build's package name. */
fun publishShortcuts(context: Context) {
    val icon = IconCompat.createWithResource(context, R.drawable.ic_stat_lifeos)
    val shortcuts = listOf(
        ShortcutInfoCompat.Builder(context, "add").setShortLabel("Add transaction").setIcon(icon).setIntent(quickIntent(context, "add")).build(),
        ShortcutInfoCompat.Builder(context, "move").setShortLabel("Move money").setIcon(icon).setIntent(quickIntent(context, "move")).build(),
        ShortcutInfoCompat.Builder(context, "word").setShortLabel("Daily Word").setIcon(icon).setIntent(quickIntent(context, "faith")).build(),
    )
    runCatching { ShortcutManagerCompat.setDynamicShortcuts(context, shortcuts) }
}

class AddTransactionTile : TileService() {
    @SuppressLint("StartActivityAndCollapseDeprecated")
    override fun onClick() {
        super.onClick()
        val intent = quickIntent(this, "add")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startActivityAndCollapse(PendingIntent.getActivity(this, 7001, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }
}
