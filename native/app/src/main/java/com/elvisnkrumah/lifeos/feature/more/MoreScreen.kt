package com.elvisnkrumah.lifeos.feature.more

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.OpenInNew
import androidx.compose.material.icons.automirrored.rounded.ShowChart
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.AccountTree
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.AutoStories
import androidx.compose.material.icons.rounded.Book
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.EventAvailable
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.Insights
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Paid
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.ViewKanban
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.BuildConfig
import com.elvisnkrumah.lifeos.core.ui.HeroCard
import com.elvisnkrumah.lifeos.core.ui.IconTile
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.RowDivider
import com.elvisnkrumah.lifeos.core.ui.SettingsGroup
import com.elvisnkrumah.lifeos.core.ui.SettingsRow
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.ui.AssistantRoute
import com.elvisnkrumah.lifeos.ui.BoardRoute
import com.elvisnkrumah.lifeos.ui.DebtsRoute
import com.elvisnkrumah.lifeos.ui.EarningsRoute
import com.elvisnkrumah.lifeos.ui.FaithRoute
import com.elvisnkrumah.lifeos.ui.GoalsRoute
import com.elvisnkrumah.lifeos.ui.InvestmentsRoute
import com.elvisnkrumah.lifeos.ui.JournalRoute
import com.elvisnkrumah.lifeos.ui.LocalTabIds
import com.elvisnkrumah.lifeos.ui.ModuleRoute
import com.elvisnkrumah.lifeos.ui.PlanRoute
import com.elvisnkrumah.lifeos.ui.PlannerRoute
import com.elvisnkrumah.lifeos.ui.ReviewRoute
import com.elvisnkrumah.lifeos.ui.SettingsRoute
import com.elvisnkrumah.lifeos.ui.SubscriptionsRoute
import com.elvisnkrumah.lifeos.ui.VaultRoute
import com.elvisnkrumah.lifeos.ui.WalletRoute

/** Every Life OS module. */
data class Module(val id: String, val label: String, val blurb: String, val icon: ImageVector, val tint: Color, val group: String, val webPath: String, val route: Any? = null)

val MODULES = listOf(
    Module("wallet", "Wallet", "Balances, transactions, savings", Icons.Rounded.AccountBalanceWallet, Color(0xFF1F4FF2), "Money", "finance", WalletRoute),
    Module("plan", "Stewardship Plan", "10/20/70 router, 6-step ladder, 50% cap", Icons.Rounded.Shield, Color(0xFF0F9D58), "Money", "plan", PlanRoute),
    Module("faith", "Faith", "Daily Word, Bible, prayer", Icons.Rounded.AutoStories, Color(0xFF7C4DFF), "Growth", "faith", FaithRoute),
    Module("planner", "Planner", "Today's tasks", Icons.Rounded.EventAvailable, Color(0xFF0D9488), "Work", "planner", PlannerRoute),
    Module("debts", "Debts", "What you owe and what you've lent", Icons.Rounded.CreditCard, Color(0xFFD97706), "Money", "debts", DebtsRoute),
    Module("investments", "Investments", "Holdings, trades and prices", Icons.AutoMirrored.Rounded.ShowChart, Color(0xFF7C4DFF), "Money", "investments", InvestmentsRoute),
    Module("earnings", "Earnings", "Income by source", Icons.Rounded.Paid, Color(0xFF0F9D58), "Money", "earnings", EarningsRoute),
    Module("subscriptions", "Subscriptions", "Recurring bills", Icons.Rounded.AccountTree, Color(0xFF6366F1), "Money", "subscriptions", SubscriptionsRoute),
    Module("review", "Weekly review", "How the week went", Icons.Rounded.Insights, Color(0xFF0D9488), "Money", "review", ReviewRoute),
    Module("goals", "Goals", "What you're building toward", Icons.Rounded.Flag, Color(0xFFDB2777), "Growth", "goals", GoalsRoute),
    Module("journal", "Journal", "Entries and mood", Icons.Rounded.Book, Color(0xFFF97316), "Growth", "journal", JournalRoute),
    Module("board", "Board", "Cards by status", Icons.Rounded.ViewKanban, Color(0xFF1F4FF2), "Work", "board", BoardRoute),
    Module("vault", "Vault", "Documents and notes", Icons.Rounded.Lock, Color(0xFF64748B), "Keep", "vault", VaultRoute),
    Module("assistant", "Assistant", "Ask about your money", Icons.Rounded.AutoAwesome, Color(0xFF9333EA), "Keep", "assistant", AssistantRoute),
)

@Composable
fun MoreScreen(nav: NavController) {
    val tabIds = LocalTabIds.current
    LifeScreen(title = "More", subtitle = "All Life OS modules") { padding ->
        LazyColumn(Modifier.padding(padding), contentPadding = PaddingValues(top = 6.dp, bottom = 28.dp)) {
            if ("plan" !in tabIds) {
                item(key = "plan-spotlight") {
                    HeroCard(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
                        brush = LifeTheme.colors.heroEmerald,
                        glowColor = Color(0xFF34D399),
                        contentPadding = 18.dp,
                        onClick = { nav.navigate(PlanRoute) },
                    ) {
                        Row(
                            Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text("STEWARDSHIP & BUDGETING", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.74f))
                                Spacer(Modifier.height(3.dp))
                                Text("10/20/70 Payday & 6-Step Ladder", style = MaterialTheme.typography.titleMedium, color = Color.White)
                                Text(
                                    "Route income, guard the 50% ceiling, and track Granary months.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = Color.White.copy(alpha = 0.84f),
                                    modifier = Modifier.padding(top = 2.dp),
                                )
                            }
                            Spacer(Modifier.width(8.dp))
                            Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = Color.White)
                        }
                    }
                }
            }
            MODULES.filter { it.id !in tabIds && it.id != "plan" }.groupBy { it.group }.forEach { (group, mods) ->
                item(key = group) {
                    SettingsGroup(group) {
                        mods.forEachIndexed { i, m ->
                            if (i > 0) RowDivider()
                            SettingsRow(m.icon, m.label, m.blurb, tint = m.tint, chevron = true, onClick = { nav.navigate(m.route ?: ModuleRoute(m.id)) })
                        }
                    }
                }
            }
            item {
                SettingsGroup("Preferences") {
                    SettingsRow(Icons.Rounded.Settings, "Settings", "Theme, lock, notifications, sync", chevron = true, onClick = { nav.navigate(SettingsRoute) })
                }
            }
            item { Spacer(Modifier.height(8.dp)) }
            item { Footer() }
        }
    }
}

@Composable
private fun Footer() {
    Text(
        "Life OS for Android",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 28.dp),
    )
}

@Composable
fun ModuleScreen(nav: NavController, id: String) {
    val m = MODULES.firstOrNull { it.id == id } ?: return
    val context = LocalContext.current
    LifeScreen(title = m.label, onBack = { nav.popBackStack() }) { padding ->
        Column(Modifier.padding(padding).padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            IconTile(m.icon, m.tint, size = 64)
            Text("${m.label} isn't in the Android app yet", style = MaterialTheme.typography.titleLarge)
            Text(
                "It's being rebuilt natively. Until then it works on the website, with the same account and the same data.",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Button(onClick = {
                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("${BuildConfig.SITE_URL}/app")))
            }) {
                Icon(Icons.AutoMirrored.Rounded.OpenInNew, null)
                Spacer(Modifier.padding(4.dp))
                Text("Open on the web")
            }
        }
    }
}
