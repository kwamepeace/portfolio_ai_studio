package com.elvisnkrumah.lifeos.feature.home

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ShowChart
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ArrowDownward
import androidx.compose.material.icons.rounded.ArrowUpward
import androidx.compose.material.icons.rounded.Book
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.EmojiEvents
import androidx.compose.material.icons.rounded.EventAvailable
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.Paid
import androidx.compose.material.icons.rounded.SwapVert
import androidx.compose.material.icons.rounded.VolunteerActivism
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.prefs.Privacy
import com.elvisnkrumah.lifeos.core.ui.AnimatedAmount
import com.elvisnkrumah.lifeos.core.ui.EmphasizedDecelerate
import com.elvisnkrumah.lifeos.core.ui.IconTile
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.seriesColors
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.domain.money.AssetClass
import com.elvisnkrumah.lifeos.domain.money.Holding
import com.elvisnkrumah.lifeos.domain.money.Txn
import com.elvisnkrumah.lifeos.domain.money.cashFlow
import com.elvisnkrumah.lifeos.domain.money.cedi
import com.elvisnkrumah.lifeos.domain.money.signedCedi
import com.elvisnkrumah.lifeos.domain.money.toGhs
import com.elvisnkrumah.lifeos.feature.more.Earning
import com.elvisnkrumah.lifeos.ui.DebtsRoute
import com.elvisnkrumah.lifeos.ui.EarningsRoute
import com.elvisnkrumah.lifeos.ui.FaithRoute
import com.elvisnkrumah.lifeos.ui.GoalsRoute
import com.elvisnkrumah.lifeos.ui.InvestmentsRoute
import com.elvisnkrumah.lifeos.ui.JournalRoute
import com.elvisnkrumah.lifeos.ui.LocalTabIds
import com.elvisnkrumah.lifeos.ui.PlannerRoute
import com.elvisnkrumah.lifeos.ui.openTab
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.log10
import kotlin.math.pow

enum class HomePeriod(val label: String) { Month("Month"), Year("Year"), All("All time") }

private fun HomePeriod.covers(date: String, today: LocalDate) = when (this) {
    HomePeriod.Month -> date.startsWith(today.toString().take(7))
    HomePeriod.Year -> date.startsWith(today.year.toString())
    HomePeriod.All -> true
}

private data class QuickAction(val label: String, val icon: ImageVector, val tint: Color, val onClick: () -> Unit)

/** Eight domain-tinted shortcuts inside a crisp bordered surface card. */
@Composable
fun QuickActions(nav: NavController, onLog: () -> Unit, modifier: Modifier = Modifier) {
    val tabs = LocalTabIds.current
    val life = LifeTheme.colors
    fun go(id: String, route: Any) = if (id in tabs) nav.openTab(route) else nav.navigate(route)
    val actions = listOf(
        QuickAction("Log", Icons.Rounded.Add, MaterialTheme.colorScheme.primary, onLog),
        QuickAction("Earnings", Icons.Rounded.Paid, life.positive) { nav.navigate(EarningsRoute) },
        QuickAction("Invest", Icons.AutoMirrored.Rounded.ShowChart, life.violet) { go("investments", InvestmentsRoute) },
        QuickAction("Debts", Icons.Rounded.CreditCard, life.negative) { go("debts", DebtsRoute) },
        QuickAction("Journal", Icons.Rounded.Book, Color(0xFF6366F1)) { go("journal", JournalRoute) },
        QuickAction("Planner", Icons.Rounded.EventAvailable, MaterialTheme.colorScheme.tertiary) { nav.openTab(PlannerRoute) },
        QuickAction("Goals", Icons.Rounded.Flag, life.warning) { go("goals", GoalsRoute) },
        QuickAction("Pray", Icons.Rounded.VolunteerActivism, life.gold) { nav.openTab(FaithRoute) },
    )
    LifeCard(modifier.fillMaxWidth().padding(horizontal = 16.dp), contentPadding = 14.dp) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            for (row in actions.chunked(4)) Row(Modifier.fillMaxWidth()) {
                for (a in row) Column(
                    Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(14.dp))
                        .clickable(onClick = a.onClick)
                        .padding(vertical = 4.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    val tileShape = RoundedCornerShape(16.dp)
                    Box(
                        Modifier
                            .size(48.dp)
                            .clip(tileShape)
                            .background(a.tint.copy(alpha = if (life.isDark) 0.18f else 0.11f))
                            .border(1.dp, a.tint.copy(alpha = 0.22f), tileShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(a.icon, null, tint = a.tint, modifier = Modifier.size(22.dp))
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(a.label, style = MaterialTheme.typography.labelMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
    }
}

/** Period selector and reconciled 2x2 KPI figures. */
@Composable
fun PeriodSummary(txns: List<Txn>, earnings: List<Earning>, period: HomePeriod, today: LocalDate, onPeriod: (HomePeriod) -> Unit, modifier: Modifier = Modifier) {
    val flow = cashFlow(txns.filter { period.covers(it.date, today) })
    val earned = earnings.filter { period.covers(it.date, today) }.sumOf { it.amount }
    val surplus = flow.surplus
    val excludedNotes = buildList {
        if (flow.adjustments != 0.0) add("Adjustments ${(if (flow.adjustments > 0) "+" else "") + signedCedi(flow.adjustments)}")
        if (flow.loansReceived > 0) add("Loans in ${cedi(flow.loansReceived)}")
        if (flow.debtRepaid > 0) add("Debt paid ${cedi(flow.debtRepaid)}")
        if (flow.lentOut > 0) add("Lent ${cedi(flow.lentOut)}")
        if (flow.debtPaybacks > 0) add("Paybacks ${cedi(flow.debtPaybacks)}")
        if (flow.investmentReturns > 0) add("Returns ${cedi(flow.investmentReturns)}")
    }
    Column(modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                when (period) {
                    HomePeriod.Month -> today.month.getDisplayName(TextStyle.FULL, Locale.UK)
                    HomePeriod.Year -> today.year.toString()
                    HomePeriod.All -> "All time"
                },
                style = MaterialTheme.typography.titleLarge,
                maxLines = 1,
                softWrap = false,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(8.dp))
            PeriodSwitch(period, onPeriod)
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Figure(Icons.Rounded.ArrowDownward, "Income", flow.income, ::cedi, LifeTheme.colors.positive, Modifier.weight(1f))
            Figure(Icons.Rounded.ArrowUpward, "Spent", flow.spending, ::cedi, LifeTheme.colors.negative, Modifier.weight(1f))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Figure(
                Icons.Rounded.SwapVert,
                "Surplus",
                surplus,
                { (if (it >= 0) "+" else "") + signedCedi(it) },
                MaterialTheme.colorScheme.primary,
                Modifier.weight(1f),
                valueColor = if (surplus >= 0) LifeTheme.colors.positive else LifeTheme.colors.negative,
            )
            val fourthLabel = if (flow.totalSetAside > 0) "Set aside" else "Earnings"
            val fourthValue = if (flow.totalSetAside > 0) flow.totalSetAside else earned
            Figure(Icons.Rounded.EmojiEvents, fourthLabel, fourthValue, ::cedi, LifeTheme.colors.warning, Modifier.weight(1f))
        }
        if (excludedNotes.isNotEmpty() || abs(flow.netLiquidChange - surplus) > 0.009) {
            val netDelta = (if (flow.netLiquidChange >= 0) "+" else "") + signedCedi(flow.netLiquidChange)
            val detail = if (excludedNotes.isNotEmpty()) " · Excluded: ${excludedNotes.joinToString(" · ")}" else ""
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.surfaceContainerHigh,
                border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(
                    text = "Net cash Δ $netDelta$detail",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                )
            }
        }
    }
}

@Composable
private fun PeriodSwitch(period: HomePeriod, onPeriod: (HomePeriod) -> Unit) {
    Surface(
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
    ) {
        Row(Modifier.padding(3.dp), verticalAlignment = Alignment.CenterVertically) {
            for (p in HomePeriod.entries) {
                val on = p == period
                val bg by animateColorAsState(if (on) MaterialTheme.colorScheme.primary else Color.Transparent, tween(220), label = "period")
                val ink by animateColorAsState(if (on) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant, tween(220), label = "periodInk")
                Text(
                    p.label,
                    style = MaterialTheme.typography.labelMedium,
                    color = ink,
                    maxLines = 1,
                    modifier = Modifier.clip(CircleShape).background(bg).clickable { onPeriod(p) }.padding(horizontal = 12.dp, vertical = 6.dp),
                )
            }
        }
    }
}

@Composable
private fun Figure(
    icon: ImageVector,
    label: String,
    amount: Double,
    format: (Double) -> String,
    iconTint: Color,
    modifier: Modifier,
    valueColor: Color = MaterialTheme.colorScheme.onSurface,
) {
    LifeCard(modifier, contentPadding = 14.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(icon, iconTint, size = 30)
            Spacer(Modifier.width(8.dp))
            Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.height(10.dp))
        AnimatedAmount(amount, format, MaterialTheme.typography.titleLarge, valueColor)
    }
}

@Composable
private fun ChartCard(
    title: String,
    subtitle: String,
    modifier: Modifier = Modifier,
    headline: String? = null,
    deltaPct: Double? = null,
    risingIsBad: Boolean = false,
    content: @Composable ColumnScope.() -> Unit,
) {
    LifeCard(modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f)) {
                Text(title, style = MaterialTheme.typography.titleMedium)
                Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (deltaPct != null && deltaPct.isFinite()) {
                val up = deltaPct >= 0
                val good = up != risingIsBad
                val tint = if (good) LifeTheme.colors.positive else LifeTheme.colors.negative
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = tint.copy(alpha = if (LifeTheme.colors.isDark) 0.18f else 0.11f),
                    border = BorderStroke(1.dp, tint.copy(alpha = 0.25f)),
                ) {
                    Row(Modifier.padding(horizontal = 8.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(if (up) Icons.Rounded.ArrowUpward else Icons.Rounded.ArrowDownward, null, tint = tint, modifier = Modifier.size(13.dp))
                        Spacer(Modifier.width(2.dp))
                        Text("%.1f%%".format(abs(deltaPct)), style = MaterialTheme.typography.labelSmall, color = tint)
                    }
                }
            }
        }
        if (headline != null) {
            Spacer(Modifier.height(6.dp))
            Text(headline, style = MaterialTheme.typography.headlineSmall)
        }
        Spacer(Modifier.height(12.dp))
        content()
    }
}

@Composable
fun SpentThisWeek(txns: List<Txn>, today: LocalDate, modifier: Modifier = Modifier) {
    val colors = seriesColors()
    val byDay = remember(txns) { txns.filter { it.isSpending }.groupBy { it.date }.mapValues { (_, v) -> v.sumOf { it.amount } } }
    val days = (6 downTo 0).map { today.minusDays(it.toLong()) }
    val values = days.map { byDay[it.toString()] ?: 0.0 }
    val before = (13 downTo 7).sumOf { byDay[today.minusDays(it.toLong()).toString()] ?: 0.0 }
    val total = values.sum()
    val max = values.maxOrNull()?.takeIf { it > 0 } ?: 1.0
    var picked by remember { mutableStateOf<Int?>(null) }

    ChartCard(
        "Spent this week",
        "Last 7 days vs. previous 7",
        modifier,
        headline = cedi(total),
        deltaPct = if (before > 0) (total - before) / before * 100 else null,
        risingIsBad = true,
    ) {
        Text(
            picked?.let { "${days[it].dayOfWeek.getDisplayName(TextStyle.FULL, Locale.UK)}: ${cedi(values[it])}" } ?: "Tap any day bar for its exact total",
            style = MaterialTheme.typography.labelMedium,
            color = if (picked != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(10.dp))
        Row(Modifier.fillMaxWidth().height(148.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            values.forEachIndexed { i, v ->
                val target = if (v > 0) (v / max).toFloat().coerceAtLeast(0.07f) else 0f
                val fill by animateFloatAsState(target, tween(700, delayMillis = i * 40, easing = EmphasizedDecelerate), label = "bar$i")
                val active = picked == null || picked == i
                Column(
                    Modifier.weight(1f).fillMaxHeight().clip(MaterialTheme.shapes.small).clickable { picked = if (picked == i) null else i },
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(
                        Modifier.width(26.dp).weight(1f).clip(RoundedCornerShape(13.dp)).background(MaterialTheme.colorScheme.surfaceContainerHighest),
                        contentAlignment = Alignment.BottomCenter,
                    ) {
                        Box(
                            Modifier.fillMaxWidth().fillMaxHeight(fill).clip(RoundedCornerShape(13.dp))
                                .background(if (active) colors.blue else colors.blue.copy(alpha = 0.35f)),
                        )
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(
                        days[i].dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.UK),
                        style = MaterialTheme.typography.labelSmall,
                        color = if (i == 6 || picked == i) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

@Composable
fun CashFlowChart(txns: List<Txn>, today: LocalDate, modifier: Modifier = Modifier) {
    val colors = seriesColors()
    val months = (5 downTo 0).map { YearMonth.from(today).minusMonths(it.toLong()) }
    val flows = remember(txns, today) { months.map { m -> cashFlow(txns.filter { it.date.startsWith(m.toString()) }) } }
    val income = flows.map { it.income }
    val spending = flows.map { it.spending }
    val net = income.last() - spending.last()
    val prevNet = income[4] - spending[4]
    val labels = months.map { it.month.getDisplayName(TextStyle.SHORT, Locale.UK) }
    var picked by remember { mutableStateOf<Int?>(null) }

    ChartCard(
        "Cash flow",
        "Net surplus in ${labels.last()}",
        modifier,
        headline = (if (net >= 0) "+" else "") + signedCedi(net),
        deltaPct = if (prevNet != 0.0) (net - prevNet) / abs(prevNet) * 100 else null,
    ) {
        Text(
            picked?.let { "${months[it].month.getDisplayName(TextStyle.FULL, Locale.UK)}: ${cedi(income[it])} in · ${cedi(spending[it])} spent" }
                ?: "Tap or drag across months to inspect",
            style = MaterialTheme.typography.labelMedium,
            color = if (picked != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(8.dp))
        AreaChart(labels, income, spending, colors.aqua, colors.blue, picked) { picked = it }
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            LegendKey(colors.aqua, "Income")
            LegendKey(colors.blue, "Spending")
        }
    }
}

@Composable
private fun LegendKey(color: Color, label: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(9.dp).clip(CircleShape).background(color))
        Spacer(Modifier.width(6.dp))
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

private fun niceTop(max: Double): Double {
    if (max <= 0) return 1.0
    val mag = 10.0.pow(floor(log10(max)))
    return listOf(1.0, 2.0, 2.5, 5.0, 10.0).map { it * mag }.first { it >= max }
}

private fun compact(v: Double): String = when {
    v >= 1_000_000 -> "₵" + "%.1f".format(v / 1_000_000).removeSuffix(".0") + "m"
    v >= 1_000 -> "₵" + "%.1f".format(v / 1_000).removeSuffix(".0") + "k"
    else -> "₵" + v.toLong()
}

@Composable
private fun AreaChart(labels: List<String>, a: List<Double>, b: List<Double>, colorA: Color, colorB: Color, picked: Int?, onPick: (Int?) -> Unit) {
    val measurer = rememberTextMeasurer()
    val axis = MaterialTheme.typography.labelSmall.copy(color = MaterialTheme.colorScheme.onSurfaceVariant)
    val grid = LifeTheme.colors.cardBorder
    val ring = MaterialTheme.colorScheme.surfaceContainer
    val cross = MaterialTheme.colorScheme.onSurfaceVariant
    val hidden = Privacy.hidden
    val top = niceTop(maxOf(a.maxOrNull() ?: 0.0, b.maxOrNull() ?: 0.0))
    val reveal = remember { Animatable(0f) }
    LaunchedEffect(Unit) { reveal.animateTo(1f, tween(900, easing = EmphasizedDecelerate)) }
    val n = labels.size
    var plotLeft by remember { mutableStateOf(0f) }
    var plotRight by remember { mutableStateOf(1f) }
    fun indexAt(x: Float) = if (n < 2) 0 else (((x - plotLeft) / (plotRight - plotLeft)) * (n - 1)).let { kotlin.math.round(it).toInt() }.coerceIn(0, n - 1)

    Canvas(
        Modifier.fillMaxWidth().height(180.dp)
            .pointerInput(n) { detectTapGestures { onPick(indexAt(it.x).takeIf { i -> i != picked }) } }
            .pointerInput(n) { detectHorizontalDragGestures { change, _ -> onPick(indexAt(change.position.x)) } },
    ) {
        val left = if (hidden) 4.dp.toPx() else 42.dp.toPx()
        val right = size.width - 8.dp.toPx()
        val topY = 8.dp.toPx()
        val bottom = size.height - 22.dp.toPx()
        plotLeft = left; plotRight = right
        fun x(i: Int) = if (n < 2) left else left + (right - left) * i / (n - 1)
        fun y(v: Double) = bottom - (bottom - topY) * (v / top).toFloat()

        for (k in 0..4) {
            val v = top * k / 4
            val yy = y(v)
            drawLine(grid, Offset(left, yy), Offset(right, yy), 1.dp.toPx())
            if (!hidden) {
                val t = measurer.measure(compact(v), axis)
                drawText(t, topLeft = Offset(0f, yy - t.size.height / 2f))
            }
        }
        labels.forEachIndexed { i, l ->
            val t = measurer.measure(l, axis)
            drawText(t, topLeft = Offset(x(i) - t.size.width / 2f, bottom + 6.dp.toPx()))
        }

        clipRect(right = left + (right - left) * reveal.value + 2.dp.toPx()) {
            for ((values, color) in listOf(a to colorA, b to colorB)) {
                val points = values.mapIndexed { i, v -> Offset(x(i), y(v)) }
                val line = Path().apply {
                    moveTo(points[0].x, points[0].y)
                    for (i in 1 until points.size) {
                        val p0 = points[i - 1]; val p1 = points[i]
                        val mid = (p0.x + p1.x) / 2
                        cubicTo(mid, p0.y, mid, p1.y, p1.x, p1.y)
                    }
                }
                val area = Path().apply {
                    addPath(line)
                    lineTo(points.last().x, bottom)
                    lineTo(points.first().x, bottom)
                    close()
                }
                drawPath(area, Brush.verticalGradient(listOf(color.copy(alpha = 0.24f), color.copy(alpha = 0f)), startY = topY, endY = bottom))
                drawPath(line, color, style = Stroke(2.2.dp.toPx(), cap = StrokeCap.Round))
            }
        }

        picked?.let { i ->
            drawLine(cross.copy(alpha = 0.5f), Offset(x(i), topY), Offset(x(i), bottom), 1.dp.toPx())
            for ((values, color) in listOf(a to colorA, b to colorB)) {
                val c = Offset(x(i), y(values[i]))
                drawCircle(ring, 6.dp.toPx(), c)
                drawCircle(color, 4.dp.toPx(), c)
            }
        }
    }
}

@Composable
fun PortfolioAllocation(holdings: List<Holding>, rates: Map<String, Double>?, modifier: Modifier = Modifier) {
    val colors = seriesColors()
    val parts = AssetClass.entries.map { c -> c to holdings.filter { it.assetClass == c }.sumOf { toGhs(it.perf.marketValue, it.currency, rates) } }.filter { it.second > 0 }
    val total = parts.sumOf { it.second }
    val track = MaterialTheme.colorScheme.surfaceContainerHighest
    val sweep = remember { Animatable(0f) }
    LaunchedEffect(Unit) { sweep.animateTo(1f, tween(900, easing = EmphasizedDecelerate)) }

    ChartCard("Portfolio allocation", "Where your invested seed capital sits", modifier) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(136.dp), contentAlignment = Alignment.Center) {
                Canvas(Modifier.fillMaxSize()) {
                    val stroke = 16.dp.toPx()
                    val inset = stroke / 2
                    val arcSize = Size(size.width - stroke, size.height - stroke)
                    drawArc(track, 0f, 360f, false, Offset(inset, inset), arcSize, style = Stroke(stroke))
                    val gap = if (parts.size > 1) 2f else 0f
                    var start = -90f
                    for ((c, v) in parts) {
                        val full = (v / total * 360).toFloat()
                        drawArc(colors.of(c), start + gap / 2, ((full - gap) * sweep.value).coerceAtLeast(0f), false, Offset(inset, inset), arcSize, style = Stroke(stroke))
                        start += full
                    }
                }
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("Invested", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(if (Privacy.hidden) cedi(total) else compact(total), style = MaterialTheme.typography.titleMedium)
                }
            }
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                for ((c, v) in parts) Column {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(10.dp).clip(CircleShape).background(colors.of(c)))
                        Spacer(Modifier.width(6.dp))
                        Text(c.label, style = MaterialTheme.typography.labelMedium, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text("${(v / total * 100).toInt()}%", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Text(cedi(v), style = MaterialTheme.typography.titleSmall, modifier = Modifier.padding(start = 16.dp))
                }
            }
        }
    }
}
