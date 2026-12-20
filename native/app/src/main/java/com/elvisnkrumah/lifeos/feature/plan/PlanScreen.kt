package com.elvisnkrumah.lifeos.feature.plan

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AccountBalance
import androidx.compose.material.icons.rounded.Bolt
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Savings
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material.icons.rounded.VolunteerActivism
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.ui.AnimatedBar
import com.elvisnkrumah.lifeos.core.ui.HeroCard
import com.elvisnkrumah.lifeos.core.ui.IconTile
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.SegmentedSwitch
import com.elvisnkrumah.lifeos.core.ui.StatusBadge
import com.elvisnkrumah.lifeos.core.ui.enter
import com.elvisnkrumah.lifeos.core.ui.rememberToday
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.domain.money.CORE_ACCOUNTS
import com.elvisnkrumah.lifeos.domain.money.GuardrailHealth
import com.elvisnkrumah.lifeos.domain.money.Kind
import com.elvisnkrumah.lifeos.domain.money.PotRole
import com.elvisnkrumah.lifeos.domain.money.RungStatus
import com.elvisnkrumah.lifeos.domain.money.StewardshipPlan
import com.elvisnkrumah.lifeos.domain.money.StewardshipRecord
import com.elvisnkrumah.lifeos.domain.money.accountLabel
import com.elvisnkrumah.lifeos.domain.money.calculatePaydaySplit
import com.elvisnkrumah.lifeos.domain.money.calculateRentSinkingFund
import com.elvisnkrumah.lifeos.domain.money.cashFlow
import com.elvisnkrumah.lifeos.domain.money.cedi
import com.elvisnkrumah.lifeos.domain.money.evaluateFinancialLadder
import com.elvisnkrumah.lifeos.domain.money.evaluateFixedCostGuardrail
import com.elvisnkrumah.lifeos.domain.money.toGhs
import com.elvisnkrumah.lifeos.ui.DebtsRoute
import com.elvisnkrumah.lifeos.ui.LocalGraph
import com.elvisnkrumah.lifeos.ui.WalletRoute
import com.elvisnkrumah.lifeos.ui.backUnlessTab
import com.elvisnkrumah.lifeos.ui.openTab
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PlanScreen(nav: NavController) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    val today = rememberToday().toString()
    val monthKey = today.take(7)

    val record by graph.stewardship.record.collectAsState(initial = StewardshipRecord(null, StewardshipPlan()))
    val wallet by graph.wallet.wallet.collectAsState(initial = null)
    val debts by graph.debts.debts.collectAsState(initial = emptyList())
    val holdings by graph.investments.holdings.collectAsState(initial = emptyList())
    var rates by remember { mutableStateOf<Map<String, Double>?>(null) }
    LaunchedEffect(holdings.any { it.currency != "GHS" }) {
        if (holdings.any { it.currency != "GHS" }) rates = graph.investments.fxRates()
    }

    val plan = record.plan
    val monthTxns = remember(wallet?.txns, monthKey) {
        wallet?.txns?.filter { it.date.startsWith(monthKey) } ?: emptyList()
    }
    val monthFlow = remember(monthTxns) { cashFlow(monthTxns) }
    val activePots = remember(wallet?.pots) { wallet?.pots?.filterNot { it.archived } ?: emptyList() }
    val granaryBalance = remember(activePots) { activePots.filter { it.role == PotRole.Granary }.sumOf { it.balance } }
    val sinkingBalance = remember(activePots) { activePots.filter { it.role == PotRole.Sinking }.sumOf { it.balance } }
    val seedPotBalance = remember(activePots) { activePots.filter { it.role == PotRole.Seed }.sumOf { it.balance } }
    val investedTotal = remember(holdings, rates) { holdings.sumOf { toGhs(it.perf.marketValue, it.currency, rates) } }
    val consumerDebt = remember(debts) { debts.filter { !it.closed && it.iOwe }.sumOf { it.remaining } }

    val refIncome = if (monthFlow.income > 0) monthFlow.income else plan.baselineIncome
    val guardrail = remember(monthTxns, refIncome, plan) {
        evaluateFixedCostGuardrail(monthTxns, refIncome, plan)
    }
    val ladder = remember(consumerDebt, granaryBalance, sinkingBalance, seedPotBalance, investedTotal, monthFlow, guardrail, plan) {
        evaluateFinancialLadder(
            monthlyLivingCost = plan.baselineIncome * (plan.livingCeilingPct / 100.0),
            consumerDebt = consumerDebt,
            granaryBalance = granaryBalance,
            sinkingBalance = sinkingBalance,
            seedCapital = investedTotal + seedPotBalance,
            monthlyIncome = monthFlow.income,
            monthlySetAside = monthFlow.totalSetAside,
            monthlyGiving = guardrail.givingSpent,
            plan = plan,
        )
    }

    var tab by rememberSaveable { mutableIntStateOf(0) }
    var paydayText by rememberSaveable(plan.baselineIncome) { mutableStateOf(plan.baselineIncome.toInt().toString()) }
    var routeAccount by rememberSaveable { mutableStateOf("momo") }
    var editingRules by rememberSaveable { mutableStateOf(false) }

    LifeScreen(
        title = "Stewardship Plan",
        subtitle = "10 / 20 / 70 · Season of Plenty",
        onBack = backUnlessTab(nav, "plan"),
        snackbar = snackbar,
        actions = {
            IconButton(onClick = { editingRules = true }) {
                Icon(Icons.Rounded.Tune, "Edit rulebook")
            }
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier.padding(padding),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item {
                val activeRung = ladder.activeRung
                HeroCard(
                    modifier = Modifier.enter(0).fillMaxWidth(),
                    brush = LifeTheme.colors.heroEmerald,
                    glowColor = Color(0xFF4ADE80),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = Color.White.copy(alpha = 0.16f),
                            border = BorderStroke(1.dp, Color.White.copy(alpha = 0.24f)),
                        ) {
                            Text(
                                "STEP ${activeRung.step} OF 6",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color.White,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                            )
                        }
                        Spacer(Modifier.weight(1f))
                        Text(
                            activeRung.scripture,
                            style = MaterialTheme.typography.labelMedium,
                            color = Color.White.copy(alpha = 0.78f),
                        )
                    }
                    Spacer(Modifier.height(10.dp))
                    Text(activeRung.title, style = MaterialTheme.typography.headlineSmall, color = Color.White)
                    Text(
                        activeRung.summary,
                        style = MaterialTheme.typography.bodyMedium,
                        color = Color.White.copy(alpha = 0.85f),
                        modifier = Modifier.padding(top = 4.dp),
                    )
                    Spacer(Modifier.height(14.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        HeroMiniMetric("Granary", "%.1f mo".format(ladder.granaryMonthsCovered), Modifier.weight(1f))
                        HeroMiniMetric("Fixed Cap", "${guardrail.fixedPct}% / ${plan.fixedCapPct}%", Modifier.weight(1f))
                        HeroMiniMetric("Debt", if (consumerDebt > 0) cedi(consumerDebt) else "Clear", Modifier.weight(1f))
                    }
                }
            }

            item {
                SegmentedSwitch(
                    options = listOf("Payday", "Ladder", "Guardrails"),
                    selectedIndex = tab,
                    onSelect = { tab = it },
                )
            }

            when (tab) {
                0 -> {
                    val amount = paydayText.replace(",", "").toDoubleOrNull() ?: 0.0
                    val split = calculatePaydaySplit(amount, plan)
                    item {
                        LifeCard(Modifier.enter(1).fillMaxWidth()) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("Payday Router", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                                if (split.isSeasonOfPlenty) {
                                    StatusBadge("Season of Plenty 60/10/30", LifeTheme.colors.positive)
                                } else {
                                    StatusBadge("${plan.givingPct}/${plan.savingsPct}/${plan.livingCeilingPct}", MaterialTheme.colorScheme.primary)
                                }
                            }
                            Spacer(Modifier.height(10.dp))
                            OutlinedTextField(
                                value = paydayText,
                                onValueChange = { paydayText = it.filter { ch -> ch.isDigit() || ch == '.' } },
                                label = { Text("Incoming pay or windfall (₵)") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Spacer(Modifier.height(10.dp))
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                item {
                                    FilterChip(
                                        selected = amount == plan.baselineIncome,
                                        onClick = { paydayText = plan.baselineIncome.toInt().toString() },
                                        label = { Text("Baseline ${cedi(plan.baselineIncome)}") },
                                    )
                                }
                                item {
                                    FilterChip(
                                        selected = amount == plan.futureIncome,
                                        onClick = { paydayText = plan.futureIncome.toInt().toString() },
                                        label = { Text("Raise ${cedi(plan.futureIncome)}") },
                                    )
                                }
                                if (monthFlow.income > 0) {
                                    item {
                                        FilterChip(
                                            selected = amount == monthFlow.income,
                                            onClick = { paydayText = monthFlow.income.toInt().toString() },
                                            label = { Text("This month ${cedi(monthFlow.income)}") },
                                        )
                                    }
                                }
                            }
                            Spacer(Modifier.height(14.dp))
                            SplitRow(
                                icon = Icons.Rounded.VolunteerActivism,
                                tint = LifeTheme.colors.positive,
                                title = "Giving & Margin (${split.givingPct}%)",
                                subtitle = "Firstfruits before routine spending",
                                amount = split.giving,
                            )
                            HorizontalDivider(Modifier.padding(vertical = 10.dp), color = LifeTheme.colors.cardBorder)
                            SplitRow(
                                icon = Icons.Rounded.Savings,
                                tint = MaterialTheme.colorScheme.primary,
                                title = "Granary & Seed (${split.savingsPct}%)",
                                subtitle = if (split.isSeasonOfPlenty) "20% base + ${plan.raiseSeedPct}% of raise above ${cedi(plan.baselineIncome)}" else "Emergency rations & investment seed",
                                amount = split.granaryAndSeed,
                            )
                            HorizontalDivider(Modifier.padding(vertical = 10.dp), color = LifeTheme.colors.cardBorder)
                            SplitRow(
                                icon = Icons.Rounded.Home,
                                tint = LifeTheme.colors.warning,
                                title = "Living Ceiling (${split.livingPct}%)",
                                subtitle = "Fixed max ${cedi(split.fixedEssentialsMax)} · Flexible ${cedi(split.flexibleLivingMax)}",
                                amount = split.livingCeiling,
                            )
                            if (split.taxReserve > 0) {
                                HorizontalDivider(Modifier.padding(vertical = 10.dp), color = LifeTheme.colors.cardBorder)
                                SplitRow(
                                    icon = Icons.Rounded.AccountBalance,
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                    title = "Tax Reserve (${plan.taxReservePct.toInt()}%)",
                                    subtitle = "Ring-fenced before personal split",
                                    amount = split.taxReserve,
                                )
                            }
                            Spacer(Modifier.height(14.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                for (acc in CORE_ACCOUNTS) {
                                    FilterChip(
                                        selected = routeAccount == acc,
                                        onClick = { routeAccount = acc },
                                        label = { Text(accountLabel(acc)) },
                                    )
                                }
                            }
                            Spacer(Modifier.height(10.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                                FilledTonalButton(
                                    onClick = {
                                        if (split.giving <= 0) return@FilledTonalButton
                                        scope.launch {
                                            runCatching {
                                                graph.wallet.addTransaction(
                                                    type = "out",
                                                    source = "Tithe & Firstfruits",
                                                    amount = split.giving,
                                                    account = routeAccount,
                                                    date = today,
                                                    kind = Kind.Expense,
                                                    category = "giving",
                                                    note = "Routed via Payday Plan (${split.givingPct}%)",
                                                )
                                            }.onSuccess {
                                                snackbar.showSnackbar("Logged ${cedi(split.giving)} giving from ${accountLabel(routeAccount)}")
                                            }.onFailure {
                                                snackbar.showSnackbar(it.message ?: "Could not log giving")
                                            }
                                        }
                                    },
                                    enabled = split.giving > 0,
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("Log Giving")
                                }
                                Button(
                                    onClick = {
                                        if (split.granaryAndSeed <= 0) return@Button
                                        val targetPot = activePots.firstOrNull { it.role == PotRole.Granary }
                                            ?: activePots.firstOrNull { it.role == PotRole.Seed }
                                            ?: activePots.firstOrNull()
                                        if (targetPot == null) {
                                            scope.launch { snackbar.showSnackbar("Create a Granary pot in Wallet first.") }
                                            return@Button
                                        }
                                        scope.launch {
                                            runCatching {
                                                graph.wallet.moveSavings(targetPot, "in", routeAccount, split.granaryAndSeed, today)
                                            }.onSuccess {
                                                snackbar.showSnackbar("Moved ${cedi(split.granaryAndSeed)} to ${targetPot.label}")
                                            }.onFailure {
                                                snackbar.showSnackbar(it.message ?: "Could not route savings")
                                            }
                                        }
                                    },
                                    enabled = split.granaryAndSeed > 0,
                                    modifier = Modifier.weight(1f),
                                ) {
                                    Text("Fund Granary")
                                }
                            }
                        }
                    }
                }

                1 -> {
                    ladder.debtSprint?.let { sprint ->
                        if (sprint.recommendDebtFirst) {
                            item {
                                LifeCard(
                                    modifier = Modifier.fillMaxWidth(),
                                    borderColor = LifeTheme.colors.warning.copy(alpha = 0.5f),
                                    onClick = { nav.navigate(DebtsRoute) },
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        IconTile(Icons.Rounded.Bolt, LifeTheme.colors.warning, size = 40)
                                        Spacer(Modifier.width(12.dp))
                                        Column(Modifier.weight(1f)) {
                                            Text("High-Cost Debt Sprint Active", style = MaterialTheme.typography.titleMedium)
                                            Text(
                                                "Clear ${cedi(sprint.debtAmount)} in ~${sprint.sprintWeeks} weeks at ${cedi(sprint.sprintMonthly)}/mo before filling the full Granary.",
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                    items(ladder.rungs, key = { it.step }) { rung ->
                        val active = rung.status == RungStatus.Active
                        val done = rung.status == RungStatus.Done || rung.status == RungStatus.Skipped
                        val accent = when {
                            done -> LifeTheme.colors.positive
                            active -> MaterialTheme.colorScheme.primary
                            else -> MaterialTheme.colorScheme.onSurfaceVariant
                        }
                        LifeCard(
                            modifier = Modifier.fillMaxWidth(),
                            borderColor = if (active) MaterialTheme.colorScheme.primary.copy(alpha = 0.55f) else LifeTheme.colors.cardBorder,
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Box(
                                    Modifier
                                        .size(32.dp)
                                        .clip(CircleShape)
                                        .background(accent.copy(alpha = 0.14f)),
                                    contentAlignment = Alignment.Center,
                                ) {
                                    if (done) {
                                        Icon(Icons.Rounded.CheckCircle, null, tint = accent, modifier = Modifier.size(18.dp))
                                    } else {
                                        Text("${rung.step}", style = MaterialTheme.typography.labelLarge, color = accent)
                                    }
                                }
                                Spacer(Modifier.width(12.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(rung.title, style = MaterialTheme.typography.titleMedium)
                                    Text(rung.subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                StatusBadge(
                                    label = when (rung.status) {
                                        RungStatus.Done -> "Done"
                                        RungStatus.Skipped -> "Clear"
                                        RungStatus.Active -> "Active"
                                        RungStatus.Upcoming -> "Next"
                                    },
                                    tint = accent,
                                )
                            }
                            Spacer(Modifier.height(10.dp))
                            AnimatedBar(rung.progressPct / 100f, color = accent, modifier = Modifier.fillMaxWidth())
                            Spacer(Modifier.height(8.dp))
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(rung.summary, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                                Spacer(Modifier.width(8.dp))
                                Text(rung.scripture, style = MaterialTheme.typography.labelSmall, color = accent)
                            }
                        }
                    }
                }

                2 -> {
                    item {
                        val fixedTint = when (guardrail.fixedStatus) {
                            GuardrailHealth.Healthy -> LifeTheme.colors.positive
                            GuardrailHealth.Watch -> LifeTheme.colors.warning
                            GuardrailHealth.Over -> LifeTheme.colors.negative
                        }
                        val livingTint = when (guardrail.livingStatus) {
                            GuardrailHealth.Healthy -> LifeTheme.colors.positive
                            GuardrailHealth.Watch -> LifeTheme.colors.warning
                            GuardrailHealth.Over -> LifeTheme.colors.negative
                        }
                        LifeCard(Modifier.fillMaxWidth()) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconTile(Icons.Rounded.Shield, fixedTint, size = 40)
                                Spacer(Modifier.width(12.dp))
                                Column(Modifier.weight(1f)) {
                                    Text("50% Fixed-Cost Guardrail", style = MaterialTheme.typography.titleMedium)
                                    Text(
                                        "Measured against ${cedi(guardrail.referenceIncome)} monthly income",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                            Spacer(Modifier.height(14.dp))
                            GuardrailMeter(
                                label = "Fixed essentials (Cap ${plan.fixedCapPct}%)",
                                spent = guardrail.fixedSpent,
                                cap = guardrail.fixedCapAmount,
                                pct = guardrail.fixedPct,
                                tint = fixedTint,
                            )
                            Spacer(Modifier.height(14.dp))
                            GuardrailMeter(
                                label = "Total living costs (Cap ${plan.livingCeilingPct}%)",
                                spent = guardrail.totalLivingSpent,
                                cap = guardrail.livingCapAmount,
                                pct = guardrail.livingPct,
                                tint = livingTint,
                            )
                            Spacer(Modifier.height(12.dp))
                            Text(
                                "Giving logged this month: ${cedi(guardrail.givingSpent)} (${guardrail.givingPct}% of income)",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }

                    item {
                        val rentFund = calculateRentSinkingFund(
                            annualRent = plan.rentAnnual,
                            renewalYears = plan.rentRenewalYears,
                            monthsUntilDue = plan.rentMonthsUntilDue,
                            currentSaved = sinkingBalance,
                        )
                        LifeCard(Modifier.fillMaxWidth(), onClick = { nav.openTab(WalletRoute) }) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                IconTile(Icons.Rounded.Home, LifeTheme.colors.violet, size = 40)
                                Spacer(Modifier.width(12.dp))
                                Column(Modifier.weight(1f)) {
                                    Text("Rent Advance Sinking Fund", style = MaterialTheme.typography.titleMedium)
                                    Text(
                                        "${plan.rentRenewalYears}-year renewal · ${plan.rentMonthsUntilDue} months away",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                StatusBadge("${rentFund.pctFunded}%", LifeTheme.colors.violet)
                            }
                            Spacer(Modifier.height(12.dp))
                            AnimatedBar(rentFund.pctFunded / 100f, color = LifeTheme.colors.violet, modifier = Modifier.fillMaxWidth())
                            Spacer(Modifier.height(10.dp))
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("Target: ${cedi(rentFund.totalNeeded)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text(
                                    "Set aside ${cedi(rentFund.monthlySetAside)}/mo",
                                    style = MaterialTheme.typography.labelLarge,
                                    color = MaterialTheme.colorScheme.onSurface,
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (editingRules) {
        RulebookSheet(
            plan = plan,
            onDismiss = { editingRules = false },
            onSave = { updated ->
                scope.launch {
                    graph.stewardship.save(record.id, updated)
                    editingRules = false
                    snackbar.showSnackbar("Stewardship rulebook saved & synced")
                }
            },
        )
    }
}

@Composable
private fun HeroMiniMetric(label: String, value: String, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(14.dp),
        color = Color.White.copy(alpha = 0.12f),
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.16f)),
    ) {
        Column(Modifier.padding(horizontal = 10.dp, vertical = 9.dp)) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.72f))
            Spacer(Modifier.height(2.dp))
            Text(value, style = MaterialTheme.typography.titleSmall, color = Color.White, maxLines = 1)
        }
    }
}

@Composable
private fun SplitRow(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    tint: Color,
    title: String,
    subtitle: String,
    amount: Double,
) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        IconTile(icon, tint, size = 40)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleSmall)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.width(8.dp))
        Text(cedi(amount), style = MaterialTheme.typography.titleMedium, color = tint)
    }
}

@Composable
private fun GuardrailMeter(label: String, spent: Double, cap: Double, pct: Int, tint: Color) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.titleSmall)
        Text("$pct%", style = MaterialTheme.typography.labelLarge, color = tint)
    }
    Spacer(Modifier.height(6.dp))
    val ratio = if (cap > 0) (spent / cap).toFloat() else 0f
    AnimatedBar(ratio, color = tint, modifier = Modifier.fillMaxWidth())
    Spacer(Modifier.height(5.dp))
    val diff = cap - spent
    Text(
        if (diff >= 0) "${cedi(spent)} spent · ${cedi(diff)} headroom left"
        else "${cedi(spent)} spent · ${cedi(-diff)} above cap",
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun RulebookSheet(
    plan: StewardshipPlan,
    onDismiss: () -> Unit,
    onSave: (StewardshipPlan) -> Unit,
) {
    var baseline by remember { mutableStateOf(plan.baselineIncome.toInt().toString()) }
    var future by remember { mutableStateOf(plan.futureIncome.toInt().toString()) }
    var fixedCap by remember { mutableStateOf(plan.fixedCapPct.toString()) }
    var granaryMo by remember { mutableStateOf(plan.granaryMonths.toString()) }
    var rentAnnual by remember { mutableStateOf(plan.rentAnnual.toInt().toString()) }
    var debtFirst by remember { mutableStateOf(plan.highCostDebtFirst) }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        Column(
            Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Stewardship Rulebook", style = MaterialTheme.typography.titleLarge)
            Text(
                "Shared across mobile and web. Changes update your Payday split, 50% fixed ceiling, and Financial Ladder.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OutlinedTextField(
                value = baseline,
                onValueChange = { baseline = it.filter { ch -> ch.isDigit() } },
                label = { Text("Monthly baseline income (₵)") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = future,
                onValueChange = { future = it.filter { ch -> ch.isDigit() } },
                label = { Text("Next-stage / raise income (₵)") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    value = fixedCap,
                    onValueChange = { fixedCap = it.filter { ch -> ch.isDigit() } },
                    label = { Text("Fixed cap (%)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
                OutlinedTextField(
                    value = granaryMo,
                    onValueChange = { granaryMo = it.filter { ch -> ch.isDigit() } },
                    label = { Text("Granary months") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    singleLine = true,
                    modifier = Modifier.weight(1f),
                )
            }
            OutlinedTextField(
                value = rentAnnual,
                onValueChange = { rentAnnual = it.filter { ch -> ch.isDigit() } },
                label = { Text("Annual rent target (₵)") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Clear high-cost mobile debt first", style = MaterialTheme.typography.titleSmall)
                    Text(
                        "Prioritize small high-interest loans before completing Step 1.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Switch(checked = debtFirst, onCheckedChange = { debtFirst = it })
            }
            Spacer(Modifier.height(4.dp))
            Button(
                onClick = {
                    onSave(
                        plan.copy(
                            baselineIncome = baseline.toDoubleOrNull()?.coerceAtLeast(100.0) ?: plan.baselineIncome,
                            futureIncome = future.toDoubleOrNull()?.coerceAtLeast(100.0) ?: plan.futureIncome,
                            fixedCapPct = fixedCap.toIntOrNull()?.coerceIn(25, 70) ?: plan.fixedCapPct,
                            granaryMonths = granaryMo.toIntOrNull()?.coerceIn(3, 12) ?: plan.granaryMonths,
                            rentAnnual = rentAnnual.toDoubleOrNull()?.coerceAtLeast(0.0) ?: plan.rentAnnual,
                            highCostDebtFirst = debtFirst,
                        ),
                    )
                },
                modifier = Modifier.fillMaxWidth().height(50.dp),
            ) {
                Text("Save Rulebook", style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold))
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}
