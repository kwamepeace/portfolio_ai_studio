package com.elvisnkrumah.lifeos.widget

import android.content.Context
import android.content.Intent
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.updateAll
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import com.elvisnkrumah.lifeos.LifeOsApp
import com.elvisnkrumah.lifeos.MainActivity
import com.elvisnkrumah.lifeos.core.notify.Reminders
import com.elvisnkrumah.lifeos.domain.money.CORE_ACCOUNTS
import com.elvisnkrumah.lifeos.domain.money.accountLabel
import com.elvisnkrumah.lifeos.domain.money.signedCedi
import com.elvisnkrumah.lifeos.domain.money.masked
import com.elvisnkrumah.lifeos.feature.faith.Bible
import kotlinx.coroutines.flow.first

/**
 * Home-screen widgets, drawn with Jetpack Glance in the system's widget
 * colours. Both read the phone's copy of the data, so they work offline;
 * tapping one opens the matching tab (behind the app lock, as usual).
 */

private fun open(context: Context, route: String) =
    actionStartActivity(
        Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra(Reminders.EXTRA_ROUTE, route),
    )

class DailyWordWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val graph = (context.applicationContext as LifeOsApp).graph
        val word = graph.dailyWords.forDate()
        val translation = runCatching { graph.faith.faith.first().settings.translation }.getOrDefault("kjv")
        val text = runCatching { Bible.passage(context, translation, word.ref).joinToString(" ") { it.second } }.getOrDefault("")
        val ref = runCatching { Bible.format(context, word.ref) }.getOrDefault("")
        provideContent {
            GlanceTheme {
                Column(
                    GlanceModifier.fillMaxSize().cornerRadius(24.dp).background(GlanceTheme.colors.widgetBackground)
                        .padding(16.dp).clickable(open(context, "faith")),
                ) {
                    Text("Daily Word · ${word.theme}", style = TextStyle(color = GlanceTheme.colors.primary, fontSize = 12.sp, fontWeight = FontWeight.Bold))
                    Spacer(GlanceModifier.height(6.dp))
                    Text(text, maxLines = 6, style = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 15.sp))
                    Spacer(GlanceModifier.height(6.dp))
                    Text("$ref · ${translation.uppercase()}", style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 12.sp))
                }
            }
        }
    }
}

class BalanceWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val graph = (context.applicationContext as LifeOsApp).graph
        val w = runCatching { graph.wallet.wallet.first() }.getOrNull()
        val prefs = graph.prefs.flow.first()
        val show = prefs.widgetAmounts && !prefs.hideAmounts
        fun amount(n: Double) = if (show) signedCedi(n) else masked(n)
        provideContent {
            GlanceTheme {
                Column(
                    GlanceModifier.fillMaxSize().cornerRadius(24.dp).background(GlanceTheme.colors.widgetBackground)
                        .padding(16.dp).clickable(open(context, "wallet")),
                ) {
                    Text("Total balance", style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 12.sp))
                    Text(if (w == null) "…" else amount(w.spendable + w.saved), style = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 24.sp, fontWeight = FontWeight.Bold))
                    Spacer(GlanceModifier.height(8.dp))
                    Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        for (a in CORE_ACCOUNTS) Column(GlanceModifier.defaultWeight()) {
                            Text(accountLabel(a), style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 11.sp))
                            Text(amount(w?.balances?.get(a) ?: 0.0), style = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 13.sp, fontWeight = FontWeight.Medium))
                        }
                    }
                }
            }
        }
    }
}

class DailyWordWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = DailyWordWidget()
}

class BalanceWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = BalanceWidget()
}

/** Redraw both widgets, e.g. after a sync or a new transaction. */
suspend fun refreshWidgets(context: Context) {
    runCatching { BalanceWidget().updateAll(context) }
    runCatching { DailyWordWidget().updateAll(context) }
}
