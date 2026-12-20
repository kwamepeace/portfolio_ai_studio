package com.elvisnkrumah.lifeos.feature.investments

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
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
import androidx.compose.material.icons.automirrored.rounded.ShowChart
import androidx.compose.material.icons.automirrored.rounded.Sort
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.prefs.Privacy
import androidx.compose.foundation.BorderStroke
import com.elvisnkrumah.lifeos.core.ui.AnimatedAmount
import com.elvisnkrumah.lifeos.core.ui.AnimatedBar
import com.elvisnkrumah.lifeos.core.ui.EmptyState
import com.elvisnkrumah.lifeos.core.ui.HeroCard
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.LocalUndo
import com.elvisnkrumah.lifeos.core.ui.PlaceholderCards
import com.elvisnkrumah.lifeos.core.ui.PlaceholderRows
import com.elvisnkrumah.lifeos.core.ui.SectionHeader
import com.elvisnkrumah.lifeos.core.ui.enter
import com.elvisnkrumah.lifeos.core.ui.seriesColors
import com.elvisnkrumah.lifeos.core.ui.sharedCard
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.domain.money.AssetClass
import com.elvisnkrumah.lifeos.domain.money.CORE_ACCOUNTS
import com.elvisnkrumah.lifeos.domain.money.Holding
import com.elvisnkrumah.lifeos.domain.money.cashOf
import com.elvisnkrumah.lifeos.domain.money.cedi
import com.elvisnkrumah.lifeos.domain.money.masked
import com.elvisnkrumah.lifeos.domain.money.toGhs
import com.elvisnkrumah.lifeos.feature.wallet.AccountChips
import com.elvisnkrumah.lifeos.feature.wallet.DateField
import com.elvisnkrumah.lifeos.feature.wallet.parseAmount
import com.elvisnkrumah.lifeos.ui.HoldingRoute
import com.elvisnkrumah.lifeos.ui.LocalGraph
import com.elvisnkrumah.lifeos.ui.backUnlessTab
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import kotlin.math.abs

/** "12.50 USD", or "₵12.50" for cedis; asterisks per digit in privacy mode. */
private fun money(n: Double, currency: String) = when {
    currency == "GHS" -> cedi(n)
    Privacy.hidden -> masked(n).removePrefix("₵") + " $currency"
    else -> "%,.2f %s".format(abs(n), currency)
}

private fun signedMoney(n: Double, currency: String) = (if (n < 0) "−" else "+") + money(abs(n), currency)

/** 12, 0.5, 1,250.0001 — no trailing zeros. */
private fun units(u: Double) = "%,.4f".format(u).trimEnd('0').trimEnd('.')

private val tradeDay = DateTimeFormatter.ofPattern("d MMM yyyy")

private enum class HoldingSort(val label: String) { Value("Value"), Return("Return"), Name("Name") }

/** The holding's mark: up to four letters of its ticker on its class's colour. */
@Composable
private fun TickerBadge(h: Holding, size: Dp = 44.dp) {
    val color = seriesColors().of(h.assetClass)
    Box(
        Modifier.size(size).clip(RoundedCornerShape(size / 3.5f)).background(color.copy(alpha = 0.18f)),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            h.ticker.ifBlank { h.name }.filter { it.isLetterOrDigit() }.take(4).uppercase(),
            style = if (size > 48.dp) MaterialTheme.typography.titleMedium else MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSurface, maxLines = 1,
        )
    }
}

/** A return as a small pill: arrow, sign and percent, so the direction never rests on colour alone. */
@Composable
private fun ReturnPill(pct: Double?, onHero: Boolean = false) {
    if (pct == null) return
    val up = pct >= 0
    val tone = if (up) LifeTheme.colors.positive else LifeTheme.colors.negative
    val ink = if (onHero) LifeTheme.colors.onHero else tone
    Row(
        Modifier.clip(CircleShape).background(if (onHero) LifeTheme.colors.onHero.copy(alpha = 0.16f) else tone.copy(alpha = 0.14f))
            .padding(horizontal = 8.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(if (up) Icons.Rounded.ArrowUpward else Icons.Rounded.ArrowDownward, null, tint = ink, modifier = Modifier.size(12.dp))
        Spacer(Modifier.width(2.dp))
        Text("${if (up) "+" else "−"}${"%.1f".format(abs(pct))}%", style = MaterialTheme.typography.labelMedium, color = ink)
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun InvestmentsScreen(nav: NavController) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val colors = seriesColors()
    val holdingsLoaded by graph.investments.holdings.collectAsState(initial = null)
    val holdings = holdingsLoaded ?: emptyList()
    var rates by remember { mutableStateOf<Map<String, Double>?>(null) }
    var refreshing by remember { mutableStateOf(false) }
    var adding by rememberSaveable { mutableStateOf(false) }
    var classFilter by rememberSaveable { mutableStateOf<String?>(null) }
    var sort by rememberSaveable { mutableStateOf(HoldingSort.Value) }
    var sortMenu by remember { mutableStateOf(false) }
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(Unit) { rates = graph.investments.fxRates() }

    fun ghs(n: Double, h: Holding) = toGhs(n, h.currency, rates)
    val total = holdings.sumOf { ghs(it.perf.marketValue, it) }
    val invested = holdings.sumOf { ghs(it.perf.costBasis, it) }
    val unrealised = holdings.sumOf { ghs(it.perf.unrealised, it) }
    val realised = holdings.sumOf { ghs(it.perf.realised, it) }
    val gain = unrealised + realised
    val foreign = holdings.any { it.currency != "GHS" }
    val byClass = AssetClass.entries.map { c -> c to holdings.filter { it.assetClass == c }.sumOf { ghs(it.perf.marketValue, it) } }.filter { it.second > 0 }
    val shown = holdings.filter { classFilter == null || it.assetClass.id == classFilter }.let { list ->
        when (sort) {
            HoldingSort.Value -> list.sortedByDescending { ghs(it.perf.marketValue, it) }
            HoldingSort.Return -> list.sortedByDescending { it.perf.returnPct ?: Double.NEGATIVE_INFINITY }
            HoldingSort.Name -> list.sortedBy { it.ticker.ifBlank { it.name }.lowercase() }
        }
    }

    LifeScreen(
        title = "Investments",
        onBack = backUnlessTab(nav, "investments"),
        snackbar = snackbar,
        actions = {
            Box {
                IconButton(onClick = { sortMenu = true }) { Icon(Icons.AutoMirrored.Rounded.Sort, "Sort") }
                DropdownMenu(expanded = sortMenu, onDismissRequest = { sortMenu = false }) {
                    for (s in HoldingSort.entries) DropdownMenuItem(
                        text = { Text(if (s == sort) "${s.label}  ✓" else s.label) },
                        onClick = { sort = s; sortMenu = false },
                    )
                }
            }
            IconButton(enabled = !refreshing, onClick = {
                if (!graph.sync.isOnline()) { scope.launch { snackbar.showSnackbar("Live prices need a connection. You can still set prices by hand.") }; return@IconButton }
                refreshing = true
                scope.launch {
                    val n = graph.investments.refreshPrices(holdings)
                    rates = graph.investments.fxRates() ?: rates
                    refreshing = false
                    snackbar.showSnackbar(if (n > 0) "Updated $n price${if (n == 1) "" else "s"}" else "No live prices found. You can still set prices by hand.")
                }
            }) { Icon(Icons.Rounded.Refresh, "Refresh prices") }
        },
        floatingActionButton = { ExtendedFloatingActionButton(onClick = { adding = true }, icon = { Icon(Icons.Rounded.Add, null) }, text = { Text("Holding") }) },
    ) { padding ->
        LazyColumn(Modifier.padding(padding), contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item(key = "hero") {
                HeroCard(
                    modifier = Modifier.enter(0).fillMaxWidth(),
                    brush = LifeTheme.colors.heroEmerald,
                    glowColor = Color(0xFF34D399),
                ) {
                    Text("PORTFOLIO VALUE", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.72f))
                    Spacer(Modifier.height(4.dp))
                    AnimatedAmount(total, ::cedi, MaterialTheme.typography.displaySmall, Color.White)
                    Spacer(Modifier.height(4.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("${if (gain >= 0) "+" else "−"}${cedi(gain)} all time", style = MaterialTheme.typography.bodyMedium, color = Color.White.copy(alpha = 0.9f))
                        Spacer(Modifier.width(8.dp))
                        ReturnPill(if (invested > 0) gain / invested * 100 else null, onHero = true)
                    }
                    Spacer(Modifier.height(16.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        HeroStat("Invested", cedi(invested), Modifier.weight(1f))
                        HeroStat("Unrealised", (if (unrealised >= 0) "+" else "−") + cedi(unrealised), Modifier.weight(1f))
                        HeroStat("Realised", (if (realised >= 0) "+" else "−") + cedi(realised), Modifier.weight(1f))
                    }
                    if (foreign && rates == null) Text(
                        "Foreign holdings shown at face value: exchange rates couldn't be loaded.",
                        style = MaterialTheme.typography.bodySmall,
                        color = Color.White.copy(alpha = 0.78f),
                        modifier = Modifier.padding(top = 10.dp),
                    )
                }
            }
            if (byClass.isNotEmpty()) item(key = "allocation") {
                LifeCard(Modifier.enter(1).fillMaxWidth()) {
                    Text("Allocation", style = MaterialTheme.typography.titleSmall)
                    Spacer(Modifier.height(10.dp))
                    // One bar split by class, a 2dp gap between pieces so neighbours stay distinct.
                    Row(Modifier.fillMaxWidth().height(10.dp).clip(CircleShape), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                        for ((c, v) in byClass) Box(Modifier.weight(v.toFloat()).height(10.dp).background(colors.of(c)))
                    }
                    Spacer(Modifier.height(10.dp))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        for ((c, v) in byClass) Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(10.dp).clip(CircleShape).background(colors.of(c)))
                            Spacer(Modifier.width(6.dp))
                            Text("${c.label} ${(v / total * 100).toInt()}%", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
            if (byClass.size > 1) item(key = "filters") {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    item { FilterChip(classFilter == null, { classFilter = null }, label = { Text("All") }) }
                    items(byClass.map { it.first }) { c ->
                        FilterChip(classFilter == c.id, { classFilter = if (classFilter == c.id) null else c.id }, label = { Text(c.label) },
                            leadingIcon = { Box(Modifier.size(8.dp).clip(CircleShape).background(colors.of(c))) })
                    }
                }
            }
            if (holdingsLoaded == null) item { PlaceholderRows(4, Modifier.padding(top = 8.dp)) }
            else if (holdings.isEmpty()) item { EmptyState(Icons.AutoMirrored.Rounded.ShowChart, "No holdings yet", "Add a stock, fund or coin, then log each buy and sell. Units and average cost are worked out from the log.") }
            items(shown, key = { it.id }) { h ->
                val share = if (total > 0) (ghs(h.perf.marketValue, h) / total).toFloat() else 0f
                HoldingCard(h, share, Modifier.animateItem()) { nav.navigate(HoldingRoute(h.id)) }
            }
        }
    }
    if (adding) HoldingDialog(null) { adding = false }
}

@Composable
private fun HeroStat(label: String, value: String, modifier: Modifier) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(14.dp),
        color = Color.White.copy(alpha = 0.12f),
        border = BorderStroke(1.dp, Color.White.copy(alpha = 0.16f)),
    ) {
        Column(Modifier.padding(horizontal = 10.dp, vertical = 8.dp)) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.72f))
            Spacer(Modifier.height(2.dp))
            Text(value, style = MaterialTheme.typography.titleSmall, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** One holding: its mark and name, what it's worth and how it's done, and its weight in the portfolio. */
@Composable
private fun HoldingCard(h: Holding, share: Float, modifier: Modifier, onClick: () -> Unit) {
    val color = seriesColors().of(h.assetClass)
    LifeCard(modifier.sharedCard("holding-${h.id}").fillMaxWidth(), onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            TickerBadge(h)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(h.ticker.ifBlank { h.name }, style = MaterialTheme.typography.titleSmall, maxLines = 1)
                Text(h.name.takeIf { it.isNotBlank() && it != h.ticker } ?: h.assetClass.label,
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(money(h.perf.marketValue, h.currency), style = MaterialTheme.typography.titleSmall)
                Spacer(Modifier.height(3.dp))
                ReturnPill(h.perf.returnPct)
            }
        }
        Spacer(Modifier.height(12.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("${units(h.perf.units)} units · ${money(h.price, h.currency)}", style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
            Text("${(share * 100).toInt()}% of portfolio", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.height(6.dp))
        AnimatedBar(share, color, Modifier.fillMaxWidth())
    }
}

/**
 * One holding, grown out of its card: what it's worth, the position in
 * figures, cost against value, every trade on a chart against today's price
 * and your average, logging a trade, and the trade log.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HoldingScreen(nav: NavController, id: String) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val undo = LocalUndo.current
    val haptics = LocalHapticFeedback.current
    val colors = seriesColors()
    val holdingsLoaded by graph.investments.holdings.collectAsState(initial = null)
    var rates by remember { mutableStateOf<Map<String, Double>?>(null) }
    LaunchedEffect(Unit) { rates = graph.investments.fxRates() }
    var editing by remember { mutableStateOf(false) }
    var leaving by remember { mutableStateOf(false) }
    // Kept after a delete, so the screen still shows it while it closes.
    val last = remember { arrayOfNulls<Holding>(1) }
    val found = holdingsLoaded?.firstOrNull { it.id == id }
    if (found != null) last[0] = found
    val h = found ?: last[0]
    LaunchedEffect(holdingsLoaded != null, found == null) { if (holdingsLoaded != null && found == null && !leaving) { leaving = true; nav.popBackStack() } }

    var side by rememberSaveable { mutableStateOf("buy") }
    var unitsText by rememberSaveable { mutableStateOf("") }
    var price by rememberSaveable(h?.price) { mutableStateOf(h?.price?.let { "%.2f".format(it) } ?: "") }
    var fee by rememberSaveable { mutableStateOf("") }
    var date by rememberSaveable { mutableStateOf(LocalDate.now().toString()) }
    var note by rememberSaveable { mutableStateOf("") }
    var recordCash by rememberSaveable { mutableStateOf(h?.currency == "GHS") }
    var account by rememberSaveable { mutableStateOf(graph.profile.current().defaultAccount) }
    var error by remember { mutableStateOf<String?>(null) }

    LifeScreen(
        title = h?.let { it.ticker.ifBlank { it.name } } ?: "Holding",
        onBack = { nav.popBackStack() },
        actions = { if (h != null) IconButton(onClick = { editing = true }) { Icon(Icons.Rounded.Edit, "Edit holding") } },
    ) { padding ->
        if (h == null) { PlaceholderCards(Modifier.padding(padding)); return@LifeScreen }
        val p = h.perf
        LazyColumn(Modifier.padding(padding).fillMaxSize(), contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 32.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            item(key = "hero") {
                Surface(
                    shape = MaterialTheme.shapes.extraLarge,
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
                    shadowElevation = if (LifeTheme.colors.isDark) 0.dp else 2.dp,
                    modifier = Modifier.sharedCard("holding-${h.id}").fillMaxWidth(),
                ) {
                    Column(Modifier.padding(20.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            TickerBadge(h, 56.dp)
                            Spacer(Modifier.width(14.dp))
                            Column(Modifier.weight(1f)) {
                                Text(h.name.ifBlank { h.ticker }, style = MaterialTheme.typography.titleMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Box(Modifier.size(8.dp).clip(CircleShape).background(colors.of(h.assetClass)))
                                    Spacer(Modifier.width(6.dp))
                                    Text("${h.assetClass.label} · ${h.currency}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                        Spacer(Modifier.height(16.dp))
                        Text("Your position", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        AnimatedAmount(p.marketValue, { money(it, h.currency) }, MaterialTheme.typography.displaySmall)
                        if (h.currency != "GHS") Text("≈ ${cedi(toGhs(p.marketValue, h.currency, rates))}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(Modifier.height(6.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("${signedMoney(p.totalReturn, h.currency)} all time", style = MaterialTheme.typography.bodyMedium)
                            Spacer(Modifier.width(8.dp))
                            ReturnPill(p.returnPct)
                        }
                    }
                }
            }
            item(key = "stats") {
                Column(Modifier.enter(1), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        StatTile("Units", units(p.units), Modifier.weight(1f))
                        StatTile("Price", money(h.price, h.currency), Modifier.weight(1f))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        StatTile("Average cost", money(p.avgCost, h.currency), Modifier.weight(1f))
                        StatTile("Cost basis", money(p.costBasis, h.currency), Modifier.weight(1f))
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        StatTile("Unrealised", signedMoney(p.unrealised, h.currency), Modifier.weight(1f), p.unrealised)
                        StatTile("Realised", signedMoney(p.realised, h.currency), Modifier.weight(1f), p.realised)
                    }
                }
            }
            if (p.costBasis > 0 || p.marketValue > 0) item(key = "cost-value") { CostAgainstValue(h, colors.of(h.assetClass), Modifier.enter(2)) }
            if (h.trades.isNotEmpty()) item(key = "trades-chart") { TradesChart(h, Modifier.enter(3)) }
            item(key = "log") {
                LifeCard(Modifier.enter(4).fillMaxWidth()) {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Log a trade", style = MaterialTheme.typography.titleSmall)
                        if (!p.fromTrades) Text("Units and cost are typed in. Logging a trade switches this holding to the trade log.",
                            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                            SegmentedButton(side == "buy", { side = "buy" }, SegmentedButtonDefaults.itemShape(0, 2)) { Text("Buy") }
                            SegmentedButton(side == "sell", { side = "sell" }, SegmentedButtonDefaults.itemShape(1, 2)) { Text("Sell") }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            OutlinedTextField(unitsText, { unitsText = it }, label = { Text("Units") }, singleLine = true, modifier = Modifier.weight(1f),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                            OutlinedTextField(price, { price = it }, label = { Text("Price") }, singleLine = true, modifier = Modifier.weight(1f),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                        }
                        OutlinedTextField(fee, { fee = it }, label = { Text("Fee (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                        DateField(date) { date = it }
                        if (h.currency == "GHS") {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(recordCash, { recordCash = it })
                                Text("Also record the cash ${if (side == "buy") "leaving" else "arriving in"} an account")
                            }
                            if (recordCash) AccountChips(account, CORE_ACCOUNTS) { account = it }
                        }
                        OutlinedTextField(note, { note = it }, label = { Text("Note (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                        val u = parseAmount(unitsText); val pr = parseAmount(price)
                        if (u != null && pr != null) Text("${if (side == "buy") "Costs" else "Brings in"} ${money(cashOf(side, u, pr, fee.toDoubleOrNull() ?: 0.0), h.currency)}",
                            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
                        Button(onClick = {
                            if (u == null || pr == null) { error = "Enter units and a price above zero."; return@Button }
                            scope.launch {
                                runCatching { graph.investments.addTrade(h, side, u, pr, fee.replace(",", ".").toDoubleOrNull() ?: 0.0, date, note, if (recordCash) account else null) }
                                    .onSuccess { haptics.performHapticFeedback(HapticFeedbackType.Confirm); unitsText = ""; fee = ""; note = ""; error = null }
                                    .onFailure { error = it.message }
                            }
                        }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text(if (side == "buy") "Log buy" else "Log sale") }
                    }
                }
            }
            if (h.trades.isNotEmpty()) {
                item(key = "trades-head") { SectionHeader("Trades") }
                items(h.trades.sortedByDescending { it.date }, key = { "t-${it.id}" }) { t ->
                    val buy = t.side == "buy"
                    Row(Modifier.animateItem().fillMaxWidth().padding(vertical = 2.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            Modifier.size(36.dp).clip(CircleShape).background((if (buy) colors.aqua else colors.orange).copy(alpha = 0.16f)),
                            contentAlignment = Alignment.Center,
                        ) { Icon(if (buy) Icons.Rounded.ArrowDownward else Icons.Rounded.ArrowUpward, null, tint = if (buy) colors.aqua else colors.orange, modifier = Modifier.size(18.dp)) }
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text("${if (buy) "Bought" else "Sold"} ${units(t.units)} @ ${money(t.price, h.currency)}", style = MaterialTheme.typography.bodyMedium)
                            Text(listOfNotNull(runCatching { LocalDate.parse(t.date).format(tradeDay) }.getOrDefault(t.date), t.note).joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        Text((if (buy) "−" else "+") + money(cashOf(t.side, t.units, t.price, t.fee), h.currency), style = MaterialTheme.typography.labelLarge)
                        IconButton(onClick = { scope.launch { undo.offer("Trade removed", graph.investments.removeTrade(h, t)) } }) {
                            Icon(Icons.Rounded.Delete, "Remove trade", tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }
    if (editing && h != null) HoldingDialog(h) { editing = false }
}

@Composable
private fun StatTile(label: String, value: String, modifier: Modifier, signed: Double? = null) {
    LifeCard(modifier) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(
            value, style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis,
            color = when {
                signed == null || signed == 0.0 -> MaterialTheme.colorScheme.onSurface
                signed > 0 -> LifeTheme.colors.positive
                else -> LifeTheme.colors.negative
            },
        )
    }
}

/** Two bars on one scale: what you put in, and what it's worth now. */
@Composable
private fun CostAgainstValue(h: Holding, color: Color, modifier: Modifier) {
    val p = h.perf
    val top = maxOf(p.costBasis, p.marketValue).takeIf { it > 0 } ?: 1.0
    LifeCard(modifier.fillMaxWidth()) {
        Text("Cost and value", style = MaterialTheme.typography.titleSmall)
        Text("What you've put in, against what it's worth now", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(12.dp))
        for ((label, v, c) in listOf(Triple("You put in", p.costBasis, MaterialTheme.colorScheme.outline), Triple("Worth now", p.marketValue, color))) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.weight(1f))
                Text(money(v, h.currency), style = MaterialTheme.typography.labelLarge)
            }
            Spacer(Modifier.height(4.dp))
            AnimatedBar((v / top).toFloat(), c, Modifier.fillMaxWidth())
            Spacer(Modifier.height(10.dp))
        }
    }
}

/**
 * Every trade as a dot at the price it was made (buys and sells in their own
 * colours), against two dashed lines: today's price and your average cost.
 * There's no price history to draw, so this answers the question that's
 * left: did you buy well?
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TradesChart(h: Holding, modifier: Modifier) {
    val colors = seriesColors()
    val measurer = rememberTextMeasurer()
    val axis = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
    val grid = MaterialTheme.colorScheme.outlineVariant
    val ring = MaterialTheme.colorScheme.surfaceContainer
    val now = MaterialTheme.colorScheme.onSurface
    val avgInk = MaterialTheme.colorScheme.onSurfaceVariant
    val trades = h.trades.sortedBy { it.date }
    val days = trades.map { runCatching { LocalDate.parse(it.date).toEpochDay() }.getOrDefault(0L) }
    val minDay = days.minOrNull() ?: 0L
    val maxDay = (days.maxOrNull() ?: 0L).coerceAtLeast(minDay + 1)
    val prices = trades.map { it.price } + listOf(h.price) + listOfNotNull(h.perf.avgCost.takeIf { it > 0 })
    val lo = prices.min(); val hi = prices.max()
    val pad = ((hi - lo).takeIf { it > 0 } ?: hi.coerceAtLeast(1.0)) * 0.15
    val yMin = (lo - pad).coerceAtLeast(0.0); val yMax = hi + pad
    val hidden = Privacy.hidden

    LifeCard(modifier.fillMaxWidth()) {
        Text("Your trades", style = MaterialTheme.typography.titleSmall)
        Text("Each buy and sell at its price, against today's price and your average", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.height(12.dp))
        Canvas(Modifier.fillMaxWidth().height(170.dp)) {
            val left = if (hidden) 4.dp.toPx() else 44.dp.toPx()
            val right = size.width - 12.dp.toPx()
            val top = 10.dp.toPx(); val bottom = size.height - 10.dp.toPx()
            fun y(v: Double) = bottom - (bottom - top) * ((v - yMin) / (yMax - yMin)).toFloat()
            fun x(d: Long) = left + (right - left) * ((d - minDay).toFloat() / (maxDay - minDay))
            for (k in 0..3) {
                val v = yMin + (yMax - yMin) * k / 3
                drawLine(grid, Offset(left, y(v)), Offset(right, y(v)), 1.dp.toPx())
                if (!hidden) {
                    val t = measurer.measure("%,.2f".format(v), axis)
                    drawText(t, topLeft = Offset(0f, y(v) - t.size.height / 2f))
                }
            }
            val dash = PathEffect.dashPathEffect(floatArrayOf(8.dp.toPx(), 6.dp.toPx()))
            drawLine(now, Offset(left, y(h.price)), Offset(right, y(h.price)), 1.5.dp.toPx(), pathEffect = dash)
            if (h.perf.avgCost > 0) drawLine(avgInk, Offset(left, y(h.perf.avgCost)), Offset(right, y(h.perf.avgCost)), 1.dp.toPx(),
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(2.dp.toPx(), 4.dp.toPx())))
            trades.forEachIndexed { i, t ->
                val c = Offset(if (trades.size == 1) (left + right) / 2 else x(days[i]), y(t.price))
                drawCircle(ring, 7.dp.toPx(), c)
                drawCircle(if (t.side == "buy") colors.aqua else colors.orange, 5.dp.toPx(), c)
            }
        }
        Spacer(Modifier.height(10.dp))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Legend(colors.aqua, "Buy", dot = true)
            Legend(colors.orange, "Sell", dot = true)
            Legend(now, "Now ${money(h.price, h.currency)}", dot = false)
            if (h.perf.avgCost > 0) Legend(avgInk, "Average ${money(h.perf.avgCost, h.currency)}", dot = false)
        }
    }
}

@Composable
private fun Legend(color: Color, label: String, dot: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        if (dot) Box(Modifier.size(10.dp).clip(CircleShape).background(color))
        else Box(Modifier.width(14.dp).height(2.dp).background(color))
        Spacer(Modifier.width(6.dp))
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HoldingDialog(existing: Holding?, onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    var cls by remember { mutableStateOf(existing?.assetClass ?: AssetClass.LocalStock) }
    var ticker by remember { mutableStateOf(existing?.ticker ?: "") }
    var name by remember { mutableStateOf(existing?.name ?: "") }
    var price by remember { mutableStateOf(existing?.price?.let { "%.2f".format(it) } ?: "") }
    var currency by remember { mutableStateOf(existing?.currency ?: "GHS") }
    var units by remember { mutableStateOf(existing?.takeIf { it.trades.isEmpty() }?.perf?.units?.toString() ?: "") }
    var avg by remember { mutableStateOf(existing?.takeIf { it.trades.isEmpty() }?.perf?.avgCost?.toString() ?: "") }
    val undo = LocalUndo.current
    var error by remember { mutableStateOf<String?>(null) }
    val typed = existing == null || existing.trades.isEmpty()

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (existing == null) "New holding" else "Edit holding") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (c in AssetClass.entries) FilterChip(cls == c, { cls = c; if (c == AssetClass.Crypto && currency == "GHS") currency = "USD" }, label = { Text(c.label) })
                }
                OutlinedTextField(ticker, { ticker = it }, label = { Text("Ticker, e.g. MTNGH or BTC") }, singleLine = true, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Characters))
                OutlinedTextField(name, { name = it }, label = { Text("Name (optional)") }, singleLine = true, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (c in listOf("GHS", "USD", "USDT")) FilterChip(currency == c, { currency = c }, label = { Text(c) })
                }
                OutlinedTextField(price, { price = it }, label = { Text("Current price") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                if (typed) {
                    OutlinedTextField(units, { units = it }, label = { Text("Units held (if you won't log trades)") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                    OutlinedTextField(avg, { avg = it }, label = { Text("Average cost") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                }
                if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
                if (existing != null) TextButton(onClick = { scope.launch { val restore = graph.investments.delete(existing); onDismiss(); undo.offer("${existing.ticker} deleted", restore) } }) { Text("Delete holding", color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val pr = price.replace(",", ".").toDoubleOrNull() ?: 0.0
                scope.launch {
                    runCatching {
                        graph.investments.save(existing, cls, ticker, name, pr, currency, existing?.target ?: 0.0,
                            units.replace(",", ".").toDoubleOrNull(), avg.replace(",", ".").toDoubleOrNull())
                    }.onSuccess { onDismiss() }.onFailure { error = it.message }
                }
            }) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
