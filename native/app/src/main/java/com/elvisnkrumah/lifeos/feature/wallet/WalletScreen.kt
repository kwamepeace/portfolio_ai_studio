package com.elvisnkrumah.lifeos.feature.wallet

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.CallReceived
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.DonutLarge
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.EventRepeat
import androidx.compose.material.icons.rounded.MoreVert
import androidx.compose.material.icons.rounded.Savings
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.SwapHoriz
import androidx.compose.material.icons.rounded.SyncAlt
import androidx.compose.material.icons.rounded.Wallet
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Surface
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.material.icons.rounded.Shield
import com.elvisnkrumah.lifeos.core.ui.AnimatedAmount
import com.elvisnkrumah.lifeos.core.ui.EmptyState
import com.elvisnkrumah.lifeos.core.ui.HeroCard
import com.elvisnkrumah.lifeos.core.ui.IconTile
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.LocalUndo
import com.elvisnkrumah.lifeos.core.ui.PlaceholderCards
import com.elvisnkrumah.lifeos.core.ui.PlaceholderRows
import com.elvisnkrumah.lifeos.core.ui.RowDivider
import com.elvisnkrumah.lifeos.core.ui.SectionHeader
import com.elvisnkrumah.lifeos.core.ui.SegmentedSwitch
import com.elvisnkrumah.lifeos.core.ui.enter
import com.elvisnkrumah.lifeos.core.ui.sharedCard
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.domain.money.BudgetState
import com.elvisnkrumah.lifeos.domain.money.CORE_ACCOUNTS
import com.elvisnkrumah.lifeos.domain.money.Kind
import com.elvisnkrumah.lifeos.domain.money.Txn
import com.elvisnkrumah.lifeos.domain.money.TxnFilter
import com.elvisnkrumah.lifeos.domain.money.Wallet
import com.elvisnkrumah.lifeos.domain.money.accountLabel
import com.elvisnkrumah.lifeos.domain.money.budgetStatuses
import com.elvisnkrumah.lifeos.domain.money.cashFlow
import com.elvisnkrumah.lifeos.domain.money.category
import com.elvisnkrumah.lifeos.domain.money.cedi
import com.elvisnkrumah.lifeos.domain.money.dueItems
import com.elvisnkrumah.lifeos.domain.money.signedCedi
import com.elvisnkrumah.lifeos.ui.BudgetsRoute
import com.elvisnkrumah.lifeos.ui.LocalGraph
import com.elvisnkrumah.lifeos.ui.PlanRoute
import com.elvisnkrumah.lifeos.ui.PotRoute
import com.elvisnkrumah.lifeos.ui.RecurringRoute
import com.elvisnkrumah.lifeos.ui.TxnRoute
import com.elvisnkrumah.lifeos.ui.backUnlessTab
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter

private val dayHeader = DateTimeFormatter.ofPattern("EEEE, d MMMM")

/** Set from elsewhere (Home's "See all") to open the Wallet on its Activity page. */
object WalletLaunch {
    val activity = MutableStateFlow(false)
}

@Composable
fun TxnIcon(t: Txn) {
    val (icon, tint) = when {
        t.transfer != null -> Icons.Rounded.SyncAlt to MaterialTheme.colorScheme.onSurfaceVariant
        t.isIn -> Icons.AutoMirrored.Rounded.CallReceived to LifeTheme.colors.positive
        t.effectiveKind == Kind.Saving -> Icons.Rounded.Savings to LifeTheme.colors.positive
        else -> (category(t.category)?.icon ?: Icons.Rounded.Wallet) to (category(t.category)?.color ?: MaterialTheme.colorScheme.primary)
    }
    IconTile(icon, tint)
}

/** One transaction in a list. With a [sharedKey], tapping it grows the row into its detail screen. */
@Composable
fun TxnRow(t: Txn, names: Map<String, String>, sharedKey: String? = null, onClick: () -> Unit) {
    Row(
        Modifier.then(if (sharedKey != null) Modifier.sharedCard(sharedKey) else Modifier)
            .fillMaxWidth().background(MaterialTheme.colorScheme.surfaceContainer).clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        TxnIcon(t)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(t.source, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            val detail = when {
                t.transfer != null -> "Transfer · ${accountLabel(t.account, names)}"
                t.isIn -> listOfNotNull(t.inflowKind?.label, accountLabel(t.account, names)).joinToString(" · ")
                else -> listOfNotNull(category(t.category)?.label ?: t.effectiveKind?.label, accountLabel(t.account, names)).joinToString(" · ")
            }
            Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
        }
        Spacer(Modifier.width(8.dp))
        Text(
            (if (t.isIn) "+" else "−") + cedi(t.amount),
            style = MaterialTheme.typography.titleSmall,
            color = when {
                t.transfer != null -> MaterialTheme.colorScheme.onSurfaceVariant
                t.isIn -> LifeTheme.colors.positive
                else -> MaterialTheme.colorScheme.onSurface
            },
        )
    }
}

/**
 * A card row you can swipe: left deletes (with Undo), right edits. A transfer only
 * deletes, since both of its legs must agree.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SwipeTxnRow(t: Txn, names: Map<String, String>, sharedKey: String, onOpen: () -> Unit, onEdit: () -> Unit, onDelete: () -> Unit) {
    val haptics = LocalHapticFeedback.current
    val edit by rememberUpdatedState(onEdit)
    val delete by rememberUpdatedState(onDelete)
    val state = rememberSwipeToDismissBoxState(confirmValueChange = { v ->
        when (v) {
            SwipeToDismissBoxValue.EndToStart -> { haptics.performHapticFeedback(HapticFeedbackType.GestureThresholdActivate); delete(); true }
            SwipeToDismissBoxValue.StartToEnd -> { haptics.performHapticFeedback(HapticFeedbackType.GestureThresholdActivate); edit(); false }
            SwipeToDismissBoxValue.Settled -> false
        }
    })
    val shape = RoundedCornerShape(18.dp)
    Surface(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        shape = shape,
        color = MaterialTheme.colorScheme.surfaceContainer,
        border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
        shadowElevation = if (LifeTheme.colors.isDark) 0.dp else 1.dp,
    ) {
        SwipeToDismissBox(
            state = state,
            enableDismissFromStartToEnd = t.transfer == null,
            backgroundContent = {
                val toDelete = state.dismissDirection == SwipeToDismissBoxValue.EndToStart
                val bg by animateColorAsState(
                    when (state.dismissDirection) {
                        SwipeToDismissBoxValue.EndToStart -> MaterialTheme.colorScheme.errorContainer
                        SwipeToDismissBoxValue.StartToEnd -> MaterialTheme.colorScheme.secondaryContainer
                        SwipeToDismissBoxValue.Settled -> Color.Transparent
                    },
                    label = "swipe",
                )
                Row(
                    Modifier.fillMaxSize().background(bg).padding(horizontal = 24.dp),
                    horizontalArrangement = if (toDelete) Arrangement.End else Arrangement.Start,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (state.dismissDirection != SwipeToDismissBoxValue.Settled) Icon(
                        if (toDelete) Icons.Rounded.Delete else Icons.Rounded.Edit, if (toDelete) "Delete" else "Edit",
                        tint = if (toDelete) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onSecondaryContainer,
                    )
                }
            },
        ) { TxnRow(t, names, sharedKey, onOpen) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WalletScreen(nav: NavController) {
    val graph = LocalGraph.current
    val undo = LocalUndo.current
    val wallet by graph.wallet.wallet.collectAsState(initial = null)
    val syncState by graph.sync.state.collectAsState()
    val scope = rememberCoroutineScope()

    var adding by rememberSaveable { mutableStateOf(false) }
    var moving by rememberSaveable { mutableStateOf(false) }
    var filter by rememberSaveable(stateSaver = TxnFilterSaver) { mutableStateOf(TxnFilter()) }
    var filtering by rememberSaveable { mutableStateOf(false) }
    var searching by rememberSaveable { mutableStateOf(false) }
    var editing by remember { mutableStateOf<Txn?>(null) }
    var editBalance by remember { mutableStateOf<String?>(null) }
    var menu by remember { mutableStateOf(false) }
    var newPot by rememberSaveable { mutableStateOf(false) }

    // Two pages: what you have (Overview) and what happened (Activity).
    val pager = rememberPagerState { 2 }
    val overview = rememberLazyListState()
    val activity = rememberLazyListState()
    val launchActivity by WalletLaunch.activity.collectAsState()
    LaunchedEffect(launchActivity) { if (launchActivity) { pager.scrollToPage(1); WalletLaunch.activity.value = false } }
    // The Add button tucks down to just its icon once you scroll into either page.
    val fabExpanded by remember { derivedStateOf { (if (pager.currentPage == 0) overview else activity).firstVisibleItemIndex == 0 } }

    fun deleteTxn(t: Txn) {
        val w = wallet ?: return
        scope.launch {
            val restore = graph.wallet.delete(t, w.txns)
            undo.offer(if (t.transfer != null) "Transfer deleted" else "Transaction deleted", restore)
        }
    }

    LifeScreen(
        title = "Wallet",
        onBack = backUnlessTab(nav, "wallet"),
        actions = {
            IconButton(onClick = {
                searching = !searching
                if (searching) scope.launch { pager.animateScrollToPage(1); activity.animateScrollToItem(0) } else filter = filter.copy(query = "")
            }) { Icon(Icons.Rounded.Search, "Search") }
            IconButton(onClick = { moving = true }) { Icon(Icons.Rounded.SwapHoriz, "Move money") }
            Box {
                IconButton(onClick = { menu = true }) { Icon(Icons.Rounded.MoreVert, "More options") }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    DropdownMenuItem(text = { Text("Stewardship Plan") }, leadingIcon = { Icon(Icons.Rounded.Shield, null) }, onClick = { menu = false; nav.navigate(PlanRoute) })
                    DropdownMenuItem(text = { Text("Budgets") }, leadingIcon = { Icon(Icons.Rounded.DonutLarge, null) }, onClick = { menu = false; nav.navigate(BudgetsRoute) })
                    DropdownMenuItem(text = { Text("Recurring") }, leadingIcon = { Icon(Icons.Rounded.EventRepeat, null) }, onClick = { menu = false; nav.navigate(RecurringRoute) })
                }
            }
        },
        floatingActionButton = {
            ExtendedFloatingActionButton(onClick = { adding = true }, icon = { Icon(Icons.Rounded.Add, null) }, text = { Text("Add") }, expanded = fabExpanded)
        },
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize()) {
            SegmentedSwitch(
                options = listOf("Overview", "Activity"),
                selectedIndex = pager.currentPage,
                onSelect = { scope.launch { pager.animateScrollToPage(it) } },
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
            )
            PullToRefreshBox(isRefreshing = syncState.running, onRefresh = { scope.launch { graph.sync.sync() } }, modifier = Modifier.weight(1f)) {
                HorizontalPager(pager, Modifier.fillMaxSize()) { page ->
                    val w = wallet
                    when {
                        // Loading: the outline of the page, not a blank or a misleading "nothing here".
                        w == null -> if (page == 0) PlaceholderCards() else PlaceholderRows(modifier = Modifier.padding(top = 16.dp))
                        page == 0 -> Overview(
                            w, budgets = graph.budgets.budgets, rules = graph.recurring.rules, list = overview,
                            onBalance = { editBalance = it }, onNewPot = { newPot = true },
                            onOpenPot = { nav.navigate(PotRoute(it)) },
                            onOpenTxn = { t -> nav.navigate(TxnRoute(t.id, "recent-${t.id}")) },
                            onSeeAll = { scope.launch { pager.animateScrollToPage(1) } },
                            onBudgets = { nav.navigate(BudgetsRoute) },
                        )
                        else -> Activity(
                            w, filter, searching, activity,
                            onFilter = { filter = it }, onOpenFilters = { filtering = true },
                            onOpenTxn = { t -> nav.navigate(TxnRoute(t.id, "txn-${t.id}")) },
                            onEdit = { editing = it }, onDelete = ::deleteTxn,
                        )
                    }
                }
            }
        }
    }

    if (adding) AddTransactionSheet { adding = false }
    if (moving) TransferSheet { moving = false }
    editing?.let { t -> AddTransactionSheet(t) { editing = null } }
    editBalance?.let { acc -> BalanceDialog(acc, wallet?.balances?.get(acc) ?: 0.0) { editBalance = null } }
    if (newPot) PotDialog(null) { newPot = false }
    val w = wallet
    if (filtering && w != null) TxnFilterSheet(filter, w, onApply = { filter = it }) { filtering = false }
}

/** What you have: balances, what's due, budgets that need a look, this month, pots, and the latest few. */
@Composable
private fun Overview(
    w: Wallet,
    budgets: kotlinx.coroutines.flow.Flow<List<com.elvisnkrumah.lifeos.domain.money.Budget>>,
    rules: kotlinx.coroutines.flow.Flow<List<com.elvisnkrumah.lifeos.domain.money.RecurringRule>>,
    list: LazyListState,
    onBalance: (String) -> Unit, onNewPot: () -> Unit, onOpenPot: (String) -> Unit,
    onOpenTxn: (Txn) -> Unit, onSeeAll: () -> Unit, onBudgets: () -> Unit,
) {
    val budgetList by budgets.collectAsState(initial = emptyList())
    val ruleList by rules.collectAsState(initial = emptyList())
    val month = LocalDate.now().toString().take(7)
    val flow = cashFlow(w.txns.filter { it.date.startsWith(month) })
    val due = dueItems(ruleList)
    val warnings = budgetStatuses(budgetList, w.txns).filter { it.state == BudgetState.Over || it.state == BudgetState.Pace }
    LazyColumn(state = list, contentPadding = PaddingValues(bottom = 96.dp), modifier = Modifier.fillMaxSize()) {
        item(key = "balances") { Box(Modifier.enter(0)) { Balances(w, onBalance) } }
        if (due.isNotEmpty()) item(key = "due") { DueStrip(due, Modifier.animateItem().enter(1).padding(horizontal = 16.dp, vertical = 4.dp)) }
        // One quiet line for budgets that need attention; the full list lives on Budgets.
        if (warnings.isNotEmpty()) item(key = "warnings") {
            LifeCard(Modifier.animateItem().enter(2).fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), onClick = onBudgets) {
                Text("${warnings.size} budget${if (warnings.size == 1) "" else "s"} need${if (warnings.size == 1) "s" else ""} attention", style = MaterialTheme.typography.titleSmall)
                Text(warnings.joinToString(" · ") { category(it.budget.category)?.label ?: "All spending" },
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        item(key = "stats") {
            Row(Modifier.enter(3).fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Stat("In this month", flow.income, LifeTheme.colors.positive, Modifier.weight(1f))
                Stat("Spent this month", flow.spending, LifeTheme.colors.negative, Modifier.weight(1f))
            }
        }
        item(key = "pots") { Column(Modifier.animateItem().enter(4)) { PotsSection(w, onOpen = { onOpenPot(it.id) }, onNew = onNewPot) } }
        item(key = "recent-head") { SectionHeader("Recent activity", if (w.txns.isNotEmpty()) "See all" else null, onSeeAll) }
        if (w.txns.isEmpty()) item(key = "recent-empty") {
            EmptyState(Icons.Rounded.Wallet, "Nothing here yet", "Tap Add to log money in or out.")
        } else {
            item(key = "recent-card") {
                val recent = w.txns.take(5)
                Surface(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                    shape = MaterialTheme.shapes.large,
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
                    shadowElevation = if (LifeTheme.colors.isDark) 0.dp else 2.dp,
                ) {
                    Column {
                        recent.forEachIndexed { idx, t ->
                            if (idx > 0) RowDivider()
                            TxnRow(t, w.potNames, "recent-${t.id}") { onOpenTxn(t) }
                        }
                    }
                }
            }
        }
    }
}

/** What happened: search, filters, a running total, and every transaction by day. */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Activity(
    w: Wallet, filter: TxnFilter, searching: Boolean, list: LazyListState,
    onFilter: (TxnFilter) -> Unit, onOpenFilters: () -> Unit,
    onOpenTxn: (Txn) -> Unit, onEdit: (Txn) -> Unit, onDelete: (Txn) -> Unit,
) {
    val today = LocalDate.now()
    val shown = w.txns.filter { filter.matches(it, today) }
    val names = w.potNames
    LazyColumn(state = list, contentPadding = PaddingValues(bottom = 96.dp), modifier = Modifier.fillMaxSize()) {
        if (searching) item(key = "search") {
            OutlinedTextField(
                filter.query, { onFilter(filter.copy(query = it)) }, placeholder = { Text("Search transactions") }, singleLine = true,
                leadingIcon = { Icon(Icons.Rounded.Search, null) },
                modifier = Modifier.animateItem().fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            )
        }
        item(key = "filters") {
            Column(Modifier.animateItem().animateContentSize().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                TxnFilterBar(filter, names, onOpen = onOpenFilters, onChange = onFilter)
                if (filter.isActive && shown.isNotEmpty()) TxnFilterSummary(shown, Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
                // Said once, quietly, so the swipe is discoverable.
                if (!filter.isActive && shown.isNotEmpty()) Text("Swipe left to delete, right to edit",
                    style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 20.dp, vertical = 4.dp))
            }
            Spacer(Modifier.height(4.dp))
        }
        if (shown.isEmpty()) item(key = "empty") {
            if (w.txns.isEmpty()) EmptyState(Icons.Rounded.Wallet, "Nothing here yet", "Tap Add to log money in or out.")
            else EmptyState(Icons.Rounded.Wallet, "No matches", if (filter.extraCount > 0) "Loosen a filter or tap Clear all." else "Try another word.")
        }
        shown.groupBy { it.date }.forEach { (date, day) ->
            stickyHeader(key = "h-$date") {
                Surface(color = MaterialTheme.colorScheme.background, modifier = Modifier.fillMaxWidth()) {
                    Text(
                        runCatching { LocalDate.parse(date).format(dayHeader) }.getOrDefault(date),
                        style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
                    )
                }
            }
            items(day, key = { it.id }) { t ->
                Box(Modifier.animateItem()) {
                    SwipeTxnRow(t, names, "txn-${t.id}", onOpen = { onOpenTxn(t) }, onEdit = { onEdit(t) }, onDelete = { onDelete(t) })
                }
            }
        }
    }
}

/**
 * One transaction, grown out of the row you tapped. Edit opens the same form
 * as Add; Delete closes the screen at once and offers Undo.
 */
@Composable
fun TxnScreen(nav: NavController, id: String, key: String) {
    val graph = LocalGraph.current
    val undo = LocalUndo.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val wallet by graph.wallet.wallet.collectAsState(initial = null)
    var editing by rememberSaveable { mutableStateOf(false) }
    val w = wallet
    var leaving by remember { mutableStateOf(false) }
    // Kept after a delete, so the screen still shows it while it closes.
    val last = remember { arrayOfNulls<Txn>(1) }
    val found = w?.txns?.firstOrNull { it.id == id }
    if (found != null) last[0] = found
    val t = found ?: last[0]
    // Gone because another device deleted it: nothing to show here.
    LaunchedEffect(w != null, found == null) { if (w != null && found == null && !leaving) { leaving = true; nav.popBackStack() } }
    val names = w?.potNames ?: emptyMap()

    LifeScreen(
        title = if (t?.transfer != null) "Transfer" else "Transaction",
        onBack = { nav.popBackStack() },
    ) { padding ->
        if (t == null) { PlaceholderCards(Modifier.padding(padding)); return@LifeScreen }
        Column(
            Modifier.padding(padding).fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Surface(
                shape = MaterialTheme.shapes.extraLarge,
                color = MaterialTheme.colorScheme.surfaceContainer,
                border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
                shadowElevation = if (LifeTheme.colors.isDark) 0.dp else 2.dp,
                modifier = Modifier.padding(horizontal = 16.dp).sharedCard(key).fillMaxWidth(),
            ) {
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        TxnIcon(t); Spacer(Modifier.width(14.dp))
                        Text(t.source, style = MaterialTheme.typography.titleLarge, modifier = Modifier.weight(1f))
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(
                        (if (t.isIn) "+" else "−") + cedi(t.amount), style = MaterialTheme.typography.displaySmall,
                        color = if (t.isIn && t.transfer == null) LifeTheme.colors.positive else MaterialTheme.colorScheme.onSurface,
                    )
                    Text(runCatching { LocalDate.parse(t.date).format(dayHeader) }.getOrDefault(t.date),
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            LifeCard(Modifier.enter(1).padding(horizontal = 16.dp).fillMaxWidth()) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Detail("Account", accountLabel(t.account, names))
                    if (t.transfer != null) Detail("Transfer", "${if (t.transfer.role == "from") "To" else "From"} ${accountLabel(t.transfer.counter, names)}")
                    else if (t.isIn) {
                        Detail("Kind", t.inflowKind?.label ?: "Earned income")
                    } else {
                        Detail("Kind", t.effectiveKind?.label ?: "Expense")
                        category(t.category)?.let { Detail("Category", it.label) }
                    }
                    t.note?.let { Detail("Note", it) }
                }
            }
            Row(Modifier.enter(2).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                // Both legs of a transfer must agree, so a transfer is deleted and moved again instead.
                if (t.transfer == null) FilledTonalButton(onClick = { editing = true }, modifier = Modifier.weight(1f).height(52.dp)) {
                    Icon(Icons.Rounded.Edit, null); Spacer(Modifier.width(8.dp)); Text("Edit")
                }
                OutlinedButton(enabled = !leaving, onClick = {
                    val all = w?.txns ?: emptyList()
                    leaving = true
                    scope.launch {
                        val restore = graph.wallet.delete(t, all)
                        haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                        nav.popBackStack()
                        undo.offer(if (t.transfer != null) "Transfer deleted" else "Transaction deleted", restore)
                    }
                }, modifier = Modifier.weight(1f).height(52.dp)) {
                    Icon(Icons.Rounded.Delete, null); Spacer(Modifier.width(8.dp)); Text("Delete")
                }
            }
        }
    }
    if (editing && t != null) AddTransactionSheet(t) { editing = false }
}

@Composable
private fun Balances(w: Wallet, onEdit: (String) -> Unit) {
    Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
        HeroCard(Modifier.fillMaxWidth()) {
            Text("TOTAL LIQUID BALANCE", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.72f))
            Spacer(Modifier.height(4.dp))
            AnimatedAmount(w.spendable + w.saved, ::signedCedi, MaterialTheme.typography.displaySmall, Color.White)
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Text("Spendable ${signedCedi(w.spendable)}", style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.82f))
                if (w.saved > 0) Text("Pots ${cedi(w.saved)}", style = MaterialTheme.typography.bodySmall, color = Color(0xFFFDE68A))
            }
        }
        Spacer(Modifier.height(12.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (a in CORE_ACCOUNTS) {
                val accent = when (a) {
                    "momo" -> LifeTheme.colors.momo
                    "bank" -> LifeTheme.colors.bank
                    else -> LifeTheme.colors.cash
                }
                LifeCard(
                    modifier = Modifier.weight(1f),
                    contentPadding = 12.dp,
                    onClick = { onEdit(a) },
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.width(7.dp).height(7.dp).clip(CircleShape).background(accent))
                        Spacer(Modifier.width(6.dp))
                        Text(accountLabel(a), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(
                        signedCedi(w.balances[a] ?: 0.0),
                        style = MaterialTheme.typography.titleSmall,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text("Tap to sync", style = MaterialTheme.typography.labelSmall, color = accent.copy(alpha = 0.85f))
                }
            }
        }
    }
}

@Composable
fun Stat(label: String, value: String, color: Color, modifier: Modifier = Modifier) {
    LifeCard(modifier) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.titleLarge, color = color)
    }
}

/** A stat whose amount counts up to its value. */
@Composable
fun Stat(label: String, amount: Double, color: Color, modifier: Modifier = Modifier) {
    LifeCard(modifier) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        AnimatedAmount(amount, ::cedi, MaterialTheme.typography.titleLarge, color)
    }
}

@Composable
private fun Detail(label: String, value: String) {
    Row {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.width(96.dp))
        Text(value, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun BalanceDialog(account: String, current: Double, onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    var text by remember { mutableStateOf(if (current == 0.0) "" else "%.2f".format(current)) }
    var recordAdjustment by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("${accountLabel(account)} balance") },
        text = {
            Column {
                Text("Enter what the account actually holds right now.", style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(text, { text = it }, prefix = { Text("₵") }, singleLine = true, isError = error != null,
                    supportingText = error?.let { e -> { Text(e) } },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                Spacer(Modifier.height(10.dp))
                Row(
                    Modifier.fillMaxWidth().clickable { recordAdjustment = !recordAdjustment }.padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Checkbox(checked = recordAdjustment, onCheckedChange = { recordAdjustment = it })
                    Spacer(Modifier.width(8.dp))
                    Text(
                        "Record difference as Adjustment entry (keeps balances reconciled without affecting Income/Spent)",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val v = text.replace(",", ".").toDoubleOrNull()
                if (v == null || v < 0) { error = "Enter zero or more."; return@TextButton }
                scope.launch { graph.wallet.setBalance(account, v, recordAdjustment); onDismiss() }
            }) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
