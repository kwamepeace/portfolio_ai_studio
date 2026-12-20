package com.elvisnkrumah.lifeos.feature.home

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.rounded.WarningAmber
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.prefs.HomeCard
import com.elvisnkrumah.lifeos.core.prefs.Privacy
import com.elvisnkrumah.lifeos.core.ui.AnimatedAmount
import com.elvisnkrumah.lifeos.core.ui.AnimatedBar
import com.elvisnkrumah.lifeos.core.ui.Avatar
import com.elvisnkrumah.lifeos.core.ui.HeroActionButton
import com.elvisnkrumah.lifeos.core.ui.HeroCard
import com.elvisnkrumah.lifeos.core.ui.IconTile
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.Placeholder
import com.elvisnkrumah.lifeos.core.ui.StatusBadge
import com.elvisnkrumah.lifeos.core.ui.enter
import com.elvisnkrumah.lifeos.core.ui.rememberToday
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.domain.money.BudgetState
import com.elvisnkrumah.lifeos.domain.money.CORE_ACCOUNTS
import com.elvisnkrumah.lifeos.domain.money.GuardrailHealth
import com.elvisnkrumah.lifeos.domain.money.PotRole
import com.elvisnkrumah.lifeos.domain.money.StewardshipPlan
import com.elvisnkrumah.lifeos.domain.money.StewardshipRecord
import com.elvisnkrumah.lifeos.domain.money.accountLabel
import com.elvisnkrumah.lifeos.domain.money.budgetStatuses
import com.elvisnkrumah.lifeos.domain.money.cashFlow
import com.elvisnkrumah.lifeos.domain.money.category
import com.elvisnkrumah.lifeos.domain.money.cedi
import com.elvisnkrumah.lifeos.domain.money.evaluateFinancialLadder
import com.elvisnkrumah.lifeos.domain.money.evaluateFixedCostGuardrail
import com.elvisnkrumah.lifeos.domain.money.signedCedi
import com.elvisnkrumah.lifeos.domain.money.toGhs
import com.elvisnkrumah.lifeos.feature.faith.DailyWordCard
import com.elvisnkrumah.lifeos.feature.planner.Day
import com.elvisnkrumah.lifeos.feature.wallet.AddTransactionSheet
import com.elvisnkrumah.lifeos.feature.wallet.TransferSheet
import com.elvisnkrumah.lifeos.ui.BudgetsRoute
import com.elvisnkrumah.lifeos.ui.FaithRoute
import com.elvisnkrumah.lifeos.ui.InvestmentsRoute
import com.elvisnkrumah.lifeos.ui.LocalGraph
import com.elvisnkrumah.lifeos.ui.PlanRoute
import com.elvisnkrumah.lifeos.ui.PlannerRoute
import com.elvisnkrumah.lifeos.ui.ProfileRoute
import com.elvisnkrumah.lifeos.ui.SettingsRoute
import com.elvisnkrumah.lifeos.ui.openTab
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import java.util.Locale

private fun greeting(): String = when (LocalTime.now().hour) {
    in 0..11 -> "Good morning"
    in 12..16 -> "Good afternoon"
    else -> "Good evening"
}

private val DATE_FMT = DateTimeFormatter.ofPattern("EEEE, d MMM", Locale.UK)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(nav: NavController) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val wallet by graph.wallet.wallet.collectAsState(initial = null)
    val todayDate = rememberToday()
    val today = todayDate.toString()
    val day by remember(today) { graph.planner.day(today) }.collectAsState(initial = Day(null, emptyList()))
    val syncState by graph.sync.state.collectAsState()
    var adding by rememberSaveable { mutableStateOf(false) }
    var moving by rememberSaveable { mutableStateOf(false) }
    val profile by graph.profile.profile.collectAsState(initial = graph.profile.current())
    val debts by graph.debts.debts.collectAsState(initial = emptyList())
    val holdings by graph.investments.holdings.collectAsState(initial = emptyList())
    val budgets by graph.budgets.budgets.collectAsState(initial = emptyList())
    val earnings by graph.earnings.earnings.collectAsState(initial = emptyList())
    val stewardshipRec by graph.stewardship.record.collectAsState(initial = StewardshipRecord(null, StewardshipPlan()))
    var period by rememberSaveable { mutableStateOf(HomePeriod.Month) }
    var rates by remember { mutableStateOf<Map<String, Double>?>(null) }
    LaunchedEffect(holdings.any { it.currency != "GHS" }) { if (holdings.any { it.currency != "GHS" }) rates = graph.investments.fxRates() }

    val initials = remember(profile.name) {
        profile.name.trim().split(" ").filter { it.isNotBlank() }.take(2).joinToString("") { it.first().uppercase() }.ifEmpty { "L" }
    }

    LifeScreen(
        title = "",
        topBar = {
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(MaterialTheme.colorScheme.background)
                    .statusBarsPadding()
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Avatar(
                    text = initials,
                    modifier = Modifier.size(44.dp).clip(CircleShape).clickable { nav.navigate(ProfileRoute) },
                )
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        todayDate.format(DATE_FMT),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Text(
                        greeting() + (profile.firstName.takeIf { it.isNotEmpty() }?.let { ", $it" } ?: ""),
                        style = MaterialTheme.typography.titleLarge,
                        maxLines = 1,
                    )
                }
                HeaderIconButton(
                    icon = if (Privacy.hidden) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                    contentDescription = if (Privacy.hidden) "Show amounts" else "Hide amounts",
                    onClick = { scope.launch { graph.prefs.setHideAmounts(!Privacy.hidden) } },
                )
                Spacer(Modifier.width(8.dp))
                HeaderIconButton(
                    icon = Icons.Rounded.Settings,
                    contentDescription = "Settings",
                    onClick = { nav.navigate(SettingsRoute) },
                )
            }
        },
    ) { padding ->
        PullToRefreshBox(
            isRefreshing = syncState.running,
            onRefresh = { scope.launch { graph.sync.sync() } },
            modifier = Modifier.padding(padding),
        ) {
            LazyColumn(
                contentPadding = PaddingValues(top = 4.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                val w = wallet
                item {
                    HeroCard(
                        modifier = Modifier.enter(0).fillMaxWidth().padding(horizontal = 16.dp),
                    ) {
                        Row(
                            Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                "TOTAL LIQUID BALANCE",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color.White.copy(alpha = 0.72f),
                                modifier = Modifier.weight(1f),
                            )
                            Surface(
                                onClick = { scope.launch { graph.prefs.setHideAmounts(!Privacy.hidden) } },
                                shape = RoundedCornerShape(10.dp),
                                color = Color.White.copy(alpha = 0.14f),
                            ) {
                                Text(
                                    if (Privacy.hidden) "Hidden" else "GHS",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Color.White.copy(alpha = 0.9f),
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp),
                                )
                            }
                        }
                        Spacer(Modifier.height(6.dp))
                        if (w == null) {
                            Placeholder(Modifier.padding(vertical = 8.dp).width(210.dp).height(40.dp))
                        } else {
                            AnimatedAmount(
                                value = w.spendable + w.saved,
                                format = ::signedCedi,
                                style = MaterialTheme.typography.displaySmall,
                                color = Color.White,
                                modifier = Modifier.clickable { scope.launch { graph.prefs.setHideAmounts(!Privacy.hidden) } },
                            )
                        }
                        Spacer(Modifier.height(16.dp))
                        val accountsStrip = buildList {
                            for (a in CORE_ACCOUNTS) {
                                val dot = when (a) {
                                    "momo" -> LifeTheme.colors.momo
                                    "bank" -> Color(0xFF93C5FD)
                                    else -> Color(0xFF6EE7B7)
                                }
                                add(Triple(accountLabel(a), signedCedi(w?.balances?.get(a) ?: 0.0), dot))
                            }
                            if ((w?.saved ?: 0.0) > 0) {
                                add(Triple("Pots", cedi(w!!.saved), Color(0xFFFDE68A)))
                            }
                        }
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(accountsStrip) { (label, amt, dot) ->
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = Color.White.copy(alpha = 0.12f),
                                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.16f)),
                                ) {
                                    Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Box(Modifier.size(6.dp).clip(CircleShape).background(dot))
                                            Spacer(Modifier.width(5.dp))
                                            Text(label, style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.78f))
                                        }
                                        Spacer(Modifier.height(2.dp))
                                        Text(amt, style = MaterialTheme.typography.titleSmall, color = Color.White, maxLines = 1)
                                    }
                                }
                            }
                        }
                        Spacer(Modifier.height(18.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                            HeroActionButton(Icons.Rounded.Add, "Add", onClick = { adding = true }, modifier = Modifier.weight(1f), emphasized = true)
                            HeroActionButton(Icons.Rounded.SwapHoriz, "Move", onClick = { moving = true }, modifier = Modifier.weight(1f))
                            HeroActionButton(Icons.Rounded.Shield, "Plan", onClick = { nav.navigate(PlanRoute) }, modifier = Modifier.weight(1f))
                        }
                    }
                }

                if (profile.shows(HomeCard.Actions)) {
                    item { QuickActions(nav, onLog = { adding = true }, Modifier.enter(1)) }
                }

                // Live Stewardship snapshot card tying mobile directly to the 10/20/70 & 6-Step Plan.
                if (w != null) {
                    val monthKey = today.take(7)
                    val monthTxns = w.txns.filter { it.date.startsWith(monthKey) }
                    val monthFlow = cashFlow(monthTxns)
                    val plan = stewardshipRec.plan
                    val activePots = w.pots.filterNot { it.archived }
                    val granary = activePots.filter { it.role == PotRole.Granary }.sumOf { it.balance }
                    val sinking = activePots.filter { it.role == PotRole.Sinking }.sumOf { it.balance }
                    val seedPots = activePots.filter { it.role == PotRole.Seed }.sumOf { it.balance }
                    val invested = holdings.sumOf { toGhs(it.perf.marketValue, it.currency, rates) }
                    val owed = debts.filter { !it.closed && it.iOwe }.sumOf { it.remaining }
                    val guardrail = evaluateFixedCostGuardrail(monthTxns, if (monthFlow.income > 0) monthFlow.income else plan.baselineIncome, plan)
                    val ladder = evaluateFinancialLadder(
                        monthlyLivingCost = plan.baselineIncome * (plan.livingCeilingPct / 100.0),
                        consumerDebt = owed,
                        granaryBalance = granary,
                        sinkingBalance = sinking,
                        seedCapital = invested + seedPots,
                        monthlyIncome = monthFlow.income,
                        monthlySetAside = monthFlow.totalSetAside,
                        monthlyGiving = guardrail.givingSpent,
                        plan = plan,
                    )
                    val activeRung = ladder.activeRung
                    val capTint = when (guardrail.fixedStatus) {
                        GuardrailHealth.Healthy -> LifeTheme.colors.positive
                        GuardrailHealth.Watch -> LifeTheme.colors.warning
                        GuardrailHealth.Over -> LifeTheme.colors.negative
                    }
                    item {
                        LifeCard(
                            modifier = Modifier.enter(2).fillMaxWidth().padding(horizontal = 16.dp),
                            onClick = { nav.navigate(PlanRoute) },
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconTile(Icons.Rounded.Shield, LifeTheme.colors.positive, size = 40)
                                Spacer(Modifier.width(12.dp))
                                Column(Modifier.weight(1f)) {
                                    Text("Step ${activeRung.step}: ${activeRung.title}", style = MaterialTheme.typography.titleMedium)
                                    Text(
                                        activeRung.summary,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            Spacer(Modifier.height(12.dp))
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                StatusBadge("Fixed ${guardrail.fixedPct}% / ${plan.fixedCapPct}%", capTint)
                                StatusBadge("Granary %.1f mo".format(ladder.granaryMonthsCovered), MaterialTheme.colorScheme.primary)
                                Spacer(Modifier.weight(1f))
                                Text("Payday split →", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                }

                if (profile.shows(HomeCard.Word)) {
                    item { DailyWordCard(Modifier.enter(3).padding(horizontal = 16.dp)) { nav.openTab(FaithRoute) } }
                }

                if (w != null && profile.shows(HomeCard.Charts)) {
                    val day0 = LocalDate.parse(today)
                    item { PeriodSummary(w.txns, earnings, period, day0, { period = it }, Modifier.enter(4)) }
                    item { SpentThisWeek(w.txns, day0, Modifier.enter(5).padding(horizontal = 16.dp)) }
                    item { CashFlowChart(w.txns, day0, Modifier.enter(6).padding(horizontal = 16.dp)) }
                    if (holdings.isNotEmpty()) item { PortfolioAllocation(holdings, rates, Modifier.enter(7).padding(horizontal = 16.dp)) }
                }

                if (w != null && profile.shows(HomeCard.NetWorth)) {
                    item {
                        val open = debts.filterNot { it.closed }
                        val owed = open.filter { it.iOwe }.sumOf { it.remaining }
                        val lent = open.filterNot { it.iOwe }.sumOf { it.remaining }
                        val invested = holdings.sumOf { toGhs(it.perf.marketValue, it.currency, rates) }
                        val cash = w.spendable + w.saved
                        val assets = maxOf(0.0, cash) + maxOf(0.0, invested) + maxOf(0.0, lent)
                        val totalBasis = (assets + owed).coerceAtLeast(1.0)
                        LifeCard(
                            Modifier.enter(4).fillMaxWidth().padding(horizontal = 16.dp),
                            onClick = { nav.openTab(InvestmentsRoute) },
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Net worth", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                                if (owed > 0) StatusBadge("Debt ${cedi(owed)}", LifeTheme.colors.negative)
                                else StatusBadge("Debt-free", LifeTheme.colors.positive)
                            }
                            Spacer(Modifier.height(4.dp))
                            AnimatedAmount(cash + invested + lent - owed, ::signedCedi, MaterialTheme.typography.headlineMedium)
                            Spacer(Modifier.height(12.dp))
                            // Assets vs. Liabilities visual bar
                            Row(
                                Modifier.fillMaxWidth().height(7.dp).clip(CircleShape).background(MaterialTheme.colorScheme.surfaceContainerHighest),
                            ) {
                                val assetFrac = (assets / totalBasis).toFloat().coerceIn(0f, 1f)
                                if (assetFrac > 0f) Box(Modifier.weight(assetFrac).height(7.dp).background(LifeTheme.colors.positive))
                                if (owed > 0) {
                                    val debtFrac = (owed / totalBasis).toFloat().coerceIn(0.02f, 1f)
                                    Box(Modifier.weight(debtFrac).height(7.dp).background(LifeTheme.colors.negative))
                                }
                            }
                            Spacer(Modifier.height(10.dp))
                            NetRow("Spendable accounts", w.spendable)
                            if (w.saved > 0) NetRow("Savings pots", w.saved)
                            if (invested != 0.0) NetRow("Investments", invested)
                            if (lent > 0) NetRow("Owed to you", lent)
                            if (owed > 0) NetRow("You owe", -owed, LifeTheme.colors.negative)
                            if (holdings.any { it.currency != "GHS" } && rates == null) {
                                Text(
                                    "Foreign holdings at face value until exchange rates load.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(top = 6.dp),
                                )
                            }
                        }
                    }
                }

                if (w != null && profile.shows(HomeCard.Budgets)) {
                    val attention = budgetStatuses(budgets, w.txns).filter { it.state == BudgetState.Over || it.state == BudgetState.Pace }
                    if (attention.isNotEmpty()) {
                        item {
                            LifeCard(
                                Modifier.enter(5).fillMaxWidth().padding(horizontal = 16.dp),
                                borderColor = LifeTheme.colors.warning.copy(alpha = 0.45f),
                                onClick = { nav.navigate(BudgetsRoute) },
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    IconTile(Icons.Rounded.WarningAmber, LifeTheme.colors.warning, size = 36)
                                    Spacer(Modifier.width(10.dp))
                                    Text("Budgets needing attention", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                                    Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Spacer(Modifier.height(10.dp))
                                for (b in attention.take(3)) {
                                    Text(
                                        "${category(b.budget.category)?.label ?: "All spending"} · ${b.message()}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        modifier = Modifier.padding(top = 4.dp),
                                    )
                                }
                            }
                        }
                    }
                }

                if (profile.shows(HomeCard.Today)) {
                    item {
                        LifeCard(
                            Modifier.enter(6).fillMaxWidth().padding(horizontal = 16.dp),
                            onClick = { nav.openTab(PlannerRoute) },
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconTile(Icons.Rounded.CheckCircle, MaterialTheme.colorScheme.tertiary, size = 36)
                                Spacer(Modifier.width(10.dp))
                                Text("Today's Focus", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                                if (day.tasks.isNotEmpty()) {
                                    StatusBadge("${day.doneCount}/${day.tasks.size}", MaterialTheme.colorScheme.tertiary)
                                }
                            }
                            Spacer(Modifier.height(10.dp))
                            if (day.tasks.isEmpty()) {
                                Text("No tasks planned yet. Tap to map your day.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            } else {
                                AnimatedBar(day.doneCount.toFloat() / day.tasks.size, color = MaterialTheme.colorScheme.tertiary, modifier = Modifier.fillMaxWidth())
                                Spacer(Modifier.height(6.dp))
                                for (t in day.tasks.filterNot { it.done }.take(3)) {
                                    Text("• ${t.text}", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 4.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    if (adding) AddTransactionSheet { adding = false }
    if (moving) TransferSheet { moving = false }
}

@Composable
private fun HeaderIconButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
        modifier = Modifier.size(40.dp),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription, tint = MaterialTheme.colorScheme.onSurface, modifier = Modifier.size(20.dp))
        }
    }
}

@Composable
private fun NetRow(label: String, amount: Double, valueColor: Color = MaterialTheme.colorScheme.onSurface) {
    Row(Modifier.fillMaxWidth().padding(top = 5.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
        Text(signedCedi(amount), style = MaterialTheme.typography.titleSmall, color = valueColor)
    }
}
