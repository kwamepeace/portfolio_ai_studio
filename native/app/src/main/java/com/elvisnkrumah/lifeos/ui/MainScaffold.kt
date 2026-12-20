package com.elvisnkrumah.lifeos.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedContentScope
import androidx.compose.animation.AnimatedContentTransitionScope
import androidx.compose.animation.AnimatedContentTransitionScope.SlideDirection
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ShowChart
import androidx.compose.material.icons.automirrored.rounded.ShowChart
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.Book
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material.icons.outlined.EventAvailable
import androidx.compose.material.icons.outlined.Flag
import androidx.compose.material.icons.outlined.GridView
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.ViewKanban
import androidx.compose.material.icons.rounded.AccountBalanceWallet
import androidx.compose.material.icons.rounded.AutoStories
import androidx.compose.material.icons.rounded.Book
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material.icons.rounded.EventAvailable
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.ViewKanban
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import androidx.navigation.NavDestination
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import com.elvisnkrumah.lifeos.PendingRoute
import com.elvisnkrumah.lifeos.ReturnHome
import com.elvisnkrumah.lifeos.core.ui.EmphasizedAccelerate
import com.elvisnkrumah.lifeos.core.ui.EmphasizedDecelerate
import com.elvisnkrumah.lifeos.core.ui.LocalNavScope
import com.elvisnkrumah.lifeos.core.ui.LocalSharedScope
import com.elvisnkrumah.lifeos.core.ui.LocalUndo
import com.elvisnkrumah.lifeos.core.ui.UndoController
import com.elvisnkrumah.lifeos.core.ui.popOn
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.feature.assistant.AssistantScreen
import com.elvisnkrumah.lifeos.feature.board.BoardScreen
import com.elvisnkrumah.lifeos.feature.debts.DebtsScreen
import com.elvisnkrumah.lifeos.feature.faith.BibleScreen
import com.elvisnkrumah.lifeos.feature.faith.FaithScreen
import com.elvisnkrumah.lifeos.feature.goals.GoalsScreen
import com.elvisnkrumah.lifeos.feature.home.HomeScreen
import com.elvisnkrumah.lifeos.feature.investments.HoldingScreen
import com.elvisnkrumah.lifeos.feature.investments.InvestmentsScreen
import com.elvisnkrumah.lifeos.feature.journal.JournalScreen
import com.elvisnkrumah.lifeos.feature.more.EarningsScreen
import com.elvisnkrumah.lifeos.feature.more.ModuleScreen
import com.elvisnkrumah.lifeos.feature.more.MoreScreen
import com.elvisnkrumah.lifeos.feature.more.ReviewScreen
import com.elvisnkrumah.lifeos.feature.more.SubscriptionsScreen
import com.elvisnkrumah.lifeos.feature.plan.PlanScreen
import com.elvisnkrumah.lifeos.feature.planner.PlannerScreen
import com.elvisnkrumah.lifeos.feature.settings.ProfileScreen
import com.elvisnkrumah.lifeos.feature.settings.SettingsScreen
import com.elvisnkrumah.lifeos.feature.vault.VaultScreen
import com.elvisnkrumah.lifeos.feature.wallet.AddTransactionSheet
import com.elvisnkrumah.lifeos.feature.wallet.BudgetsScreen
import com.elvisnkrumah.lifeos.feature.wallet.PotScreen
import com.elvisnkrumah.lifeos.feature.wallet.RecurringScreen
import com.elvisnkrumah.lifeos.feature.wallet.TransferSheet
import com.elvisnkrumah.lifeos.feature.wallet.TxnScreen
import com.elvisnkrumah.lifeos.feature.wallet.WalletScreen
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.plus
import kotlinx.serialization.Serializable

// Top-level destinations (bottom dock) and the screens pushed over them.
@Serializable object HomeRoute
@Serializable object WalletRoute
@Serializable object FaithRoute
@Serializable object PlannerRoute
@Serializable object MoreRoute
@Serializable object SettingsRoute
@Serializable data class ModuleRoute(val id: String)
@Serializable data class BibleRoute(val book: String, val chapter: Int)
@Serializable object BudgetsRoute
@Serializable object PlanRoute
@Serializable object RecurringRoute
@Serializable object JournalRoute
@Serializable object GoalsRoute
@Serializable object BoardRoute
@Serializable object DebtsRoute
@Serializable object InvestmentsRoute
@Serializable object EarningsRoute
@Serializable object SubscriptionsRoute
@Serializable object ReviewRoute
@Serializable object VaultRoute
@Serializable object AssistantRoute
@Serializable object ProfileRoute
/** A transaction's detail. [key] names the card it grew out of, so it shrinks back into the same one. */
@Serializable data class TxnRoute(val id: String, val key: String)
@Serializable data class PotRoute(val id: String)
@Serializable data class HoldingRoute(val id: String)

private data class Tab(val route: Any, val matches: (NavDestination) -> Boolean, val label: String, val icon: ImageVector, val selected: ImageVector)

private val HOME_TAB = Tab(HomeRoute, { it.hasRoute<HomeRoute>() }, "Home", Icons.Outlined.Home, Icons.Rounded.Home)
private val MORE_TAB = Tab(MoreRoute, { it.hasRoute<MoreRoute>() }, "More", Icons.Outlined.GridView, Icons.Rounded.GridView)

/** Every screen that can be a tab, by the id the profile stores. */
private val TAB_SPECS = mapOf(
    "wallet" to Tab(WalletRoute, { it.hasRoute<WalletRoute>() }, "Wallet", Icons.Outlined.AccountBalanceWallet, Icons.Rounded.AccountBalanceWallet),
    "plan" to Tab(PlanRoute, { it.hasRoute<PlanRoute>() }, "Plan", Icons.Outlined.Shield, Icons.Rounded.Shield),
    "investments" to Tab(InvestmentsRoute, { it.hasRoute<InvestmentsRoute>() }, "Invest", Icons.AutoMirrored.Outlined.ShowChart, Icons.AutoMirrored.Rounded.ShowChart),
    "faith" to Tab(FaithRoute, { it.hasRoute<FaithRoute>() }, "Faith", Icons.Outlined.AutoStories, Icons.Rounded.AutoStories),
    "planner" to Tab(PlannerRoute, { it.hasRoute<PlannerRoute>() }, "Planner", Icons.Outlined.EventAvailable, Icons.Rounded.EventAvailable),
    "board" to Tab(BoardRoute, { it.hasRoute<BoardRoute>() }, "Board", Icons.Outlined.ViewKanban, Icons.Rounded.ViewKanban),
    "goals" to Tab(GoalsRoute, { it.hasRoute<GoalsRoute>() }, "Goals", Icons.Outlined.Flag, Icons.Rounded.Flag),
    "journal" to Tab(JournalRoute, { it.hasRoute<JournalRoute>() }, "Journal", Icons.Outlined.Book, Icons.Rounded.Book),
    "debts" to Tab(DebtsRoute, { it.hasRoute<DebtsRoute>() }, "Debts", Icons.Outlined.CreditCard, Icons.Rounded.CreditCard),
)

/** Ids of the screens currently in the bottom bar; a tab screen shows no back arrow. */
val LocalTabIds = staticCompositionLocalOf { emptySet<String>() }

/** Back arrow for a screen that is pushed; none when it's one of your tabs. */
@Composable
fun backUnlessTab(nav: NavController, id: String): (() -> Unit)? =
    if (id in LocalTabIds.current) null else ({ nav.popBackStack() })

/** Switch tabs the Android way: one copy of each tab, its state kept, back goes Home. */
fun NavController.openTab(route: Any) = navigate(route) {
    popUpTo(graph.findStartDestination().id) { saveState = true }
    launchSingleTop = true
    restoreState = true
}

@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun MainScaffold() {
    val nav = rememberNavController()
    val entry by nav.currentBackStackEntryAsState()
    val dest = entry?.destination
    val graph = LocalGraph.current
    val profile by graph.profile.profile.collectAsState(initial = graph.profile.current())
    val tabs = remember(profile.tabs) { listOf(HOME_TAB) + profile.tabs.mapNotNull { TAB_SPECS[it] } + MORE_TAB }
    val onTab = tabs.any { t -> dest?.hierarchy?.any(t.matches) == true }
    val haptics = LocalHapticFeedback.current

    // Back after a while away: start on Home. A tapped reminder then names a tab to open.
    val returnHome by ReturnHome.due.collectAsState()
    val pending by PendingRoute.route.collectAsState()
    var quickAdd by rememberSaveable { mutableStateOf(false) }
    var quickMove by rememberSaveable { mutableStateOf(false) }
    val ready = entry != null
    LaunchedEffect(returnHome, pending, ready) {
        if (!ready) return@LaunchedEffect
        if (returnHome) {
            nav.popBackStack<HomeRoute>(inclusive = false)
            for (route in TAB_SPECS.values.map { it.route } + MoreRoute) nav.clearBackStack(route)
            ReturnHome.due.value = false
        }
        when (pending) {
            "faith" -> nav.openTab(FaithRoute)
            "planner" -> nav.openTab(PlannerRoute)
            "wallet" -> nav.openTab(WalletRoute)
            "plan" -> nav.navigate(PlanRoute)
            "add" -> { nav.openTab(WalletRoute); quickAdd = true }
            "move" -> { nav.openTab(WalletRoute); quickMove = true }
        }
        PendingRoute.route.value = null
    }
    if (quickAdd) AddTransactionSheet { quickAdd = false }
    if (quickMove) TransferSheet { quickMove = false }

    val askNotify = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    val context = LocalContext.current
    LaunchedEffect(Unit) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) askNotify.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    val undo = remember { UndoController(graph.scope + Dispatchers.Main) }
    val density = LocalDensity.current
    var bannerHeight by remember { mutableStateOf(0.dp) }
    val navInset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val bottomSpace = if (onTab) NavigationBarHeight + navInset + bannerHeight else maxOf(navInset, bannerHeight)

    CompositionLocalProvider(LocalTabIds provides profile.tabs.toSet(), LocalUndo provides undo) {
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background)) {
            SharedTransitionLayout(Modifier.fillMaxSize()) {
                CompositionLocalProvider(LocalSharedScope provides this) {
                    NavHost(
                        navController = nav,
                        startDestination = HomeRoute,
                        modifier = Modifier.padding(bottom = bottomSpace).consumeWindowInsets(PaddingValues(bottom = bottomSpace)).imePadding(),
                        enterTransition = { if (isTabSwitch(tabs)) TabEnter else if (isDetail(targetState)) DetailEnter else slideIntoContainer(SlideDirection.Start, tween(350, easing = EmphasizedDecelerate)) + fadeIn(tween(250)) },
                        exitTransition = { if (isTabSwitch(tabs)) TabExit else if (isDetail(targetState)) DetailBehindExit else slideOutOfContainer(SlideDirection.Start, tween(350, easing = EmphasizedDecelerate), targetOffset = { it / 4 }) + fadeOut(tween(200)) },
                        popEnterTransition = { if (isTabSwitch(tabs)) TabEnter else if (isDetail(initialState)) DetailBehindEnter else slideIntoContainer(SlideDirection.End, tween(350, easing = EmphasizedDecelerate), initialOffset = { it / 4 }) + fadeIn(tween(250)) },
                        popExitTransition = { if (isTabSwitch(tabs)) TabExit else if (isDetail(initialState)) DetailExit else slideOutOfContainer(SlideDirection.End, tween(300, easing = EmphasizedAccelerate)) + fadeOut(tween(200)) },
                    ) {
                        val tabEnter: AnimatedContentTransitionScope<NavBackStackEntry>.() -> EnterTransition = { if (isDetail(initialState)) DetailBehindEnter else TabEnter }
                        val tabExit: AnimatedContentTransitionScope<NavBackStackEntry>.() -> ExitTransition = { if (isDetail(targetState)) DetailBehindExit else TabExit }
                        composable<HomeRoute>(enterTransition = tabEnter, exitTransition = tabExit, popEnterTransition = tabEnter, popExitTransition = tabExit) {
                            Shared { HomeScreen(nav) }
                        }
                        composable<WalletRoute>(enterTransition = tabEnter, exitTransition = tabExit, popEnterTransition = tabEnter, popExitTransition = tabExit) {
                            Shared { WalletScreen(nav) }
                        }
                        composable<FaithRoute>(enterTransition = tabEnter, exitTransition = tabExit, popEnterTransition = tabEnter, popExitTransition = tabExit) {
                            FaithScreen(nav)
                        }
                        composable<PlannerRoute>(enterTransition = tabEnter, exitTransition = tabExit, popEnterTransition = tabEnter, popExitTransition = tabExit) {
                            PlannerScreen(nav)
                        }
                        composable<MoreRoute>(enterTransition = tabEnter, exitTransition = tabExit, popEnterTransition = tabEnter, popExitTransition = tabExit) {
                            MoreScreen(nav)
                        }
                        composable<TxnRoute> { val r = it.toRoute<TxnRoute>(); Shared { TxnScreen(nav, r.id, r.key) } }
                        composable<PotRoute> { val r = it.toRoute<PotRoute>(); Shared { PotScreen(nav, r.id) } }
                        composable<HoldingRoute> { val r = it.toRoute<HoldingRoute>(); Shared { HoldingScreen(nav, r.id) } }
                        composable<SettingsRoute> { SettingsScreen(nav) }
                        composable<BudgetsRoute> { BudgetsScreen(nav) }
                        composable<PlanRoute> { PlanScreen(nav) }
                        composable<RecurringRoute> { RecurringScreen(nav) }
                        composable<JournalRoute> { JournalScreen(nav) }
                        composable<GoalsRoute> { GoalsScreen(nav) }
                        composable<BoardRoute> { BoardScreen(nav) }
                        composable<DebtsRoute> { DebtsScreen(nav) }
                        composable<InvestmentsRoute> { Shared { InvestmentsScreen(nav) } }
                        composable<EarningsRoute> { EarningsScreen(nav) }
                        composable<SubscriptionsRoute> { SubscriptionsScreen(nav) }
                        composable<ReviewRoute> { ReviewScreen(nav) }
                        composable<VaultRoute> { VaultScreen(nav) }
                        composable<AssistantRoute> { AssistantScreen(nav) }
                        composable<ProfileRoute> { ProfileScreen(nav) }
                        composable<ModuleRoute> { ModuleScreen(nav, it.toRoute<ModuleRoute>().id) }
                        composable<BibleRoute> { val r = it.toRoute<BibleRoute>(); BibleScreen(nav, r.book, r.chapter) }
                    }
                }
            }

            // Floating bottom chrome: Undo snackbar, offline pill, and capsule navigation dock.
            Column(Modifier.align(Alignment.BottomCenter).fillMaxWidth()) {
                SnackbarHost(undo.host, if (!onTab && bannerHeight == 0.dp) Modifier.navigationBarsPadding() else Modifier)
                Box(Modifier.onSizeChanged { bannerHeight = with(density) { it.height.toDp() } }) {
                    SyncBanner(if (onTab) Modifier else Modifier.navigationBarsPadding())
                }
                AnimatedVisibility(
                    onTab,
                    enter = slideInVertically(tween(320, easing = EmphasizedDecelerate)) { it } + fadeIn(tween(200)),
                    exit = slideOutVertically(tween(220, easing = EmphasizedAccelerate)) { it } + fadeOut(tween(160)),
                ) {
                    FloatingBottomDock(
                        tabs = tabs,
                        dest = dest,
                        onSelect = { tab, alreadySelected ->
                            if (!alreadySelected) haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                            nav.openTab(tab.route)
                        },
                    )
                }
            }
        }
    }
}

/**
 * Elevated floating capsule dock with crisp hairline border and smooth active pill indicator.
 */
@Composable
private fun FloatingBottomDock(
    tabs: List<Tab>,
    dest: NavDestination?,
    onSelect: (Tab, Boolean) -> Unit,
) {
    val isDark = LifeTheme.colors.isDark
    Box(
        Modifier
            .fillMaxWidth()
            .navigationBarsPadding()
            .padding(horizontal = 14.dp, vertical = 10.dp),
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(28.dp),
            color = if (isDark) Color(0xFF10192E).copy(alpha = 0.97f) else Color.White.copy(alpha = 0.98f),
            border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
            shadowElevation = if (isDark) 12.dp else 10.dp,
        ) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                for (tab in tabs) {
                    val selected = dest?.hierarchy?.any(tab.matches) == true
                    val pillColor by animateColorAsState(
                        if (selected) MaterialTheme.colorScheme.primary.copy(alpha = if (isDark) 0.22f else 0.12f)
                        else Color.Transparent,
                        label = "dockPill",
                    )
                    val contentColor by animateColorAsState(
                        if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                        label = "dockFg",
                    )
                    val interaction = remember { MutableInteractionSource() }
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .heightIn(min = 52.dp)
                            .clip(RoundedCornerShape(22.dp))
                            .background(pillColor)
                            .clickable(interactionSource = interaction, indication = null) {
                                onSelect(tab, selected)
                            }
                            .padding(vertical = 6.dp, horizontal = 4.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        Icon(
                            if (selected) tab.selected else tab.icon,
                            contentDescription = tab.label,
                            tint = contentColor,
                            modifier = Modifier.size(22.dp).popOn(selected),
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            tab.label,
                            style = MaterialTheme.typography.labelSmall.copy(
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                            ),
                            color = contentColor,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

/** Floating dock height + outer margin above the system navigation inset. */
private val NavigationBarHeight = 86.dp

/** Lets a screen's cards grow into the screens they open (see sharedCard). */
@Composable
private fun AnimatedContentScope.Shared(content: @Composable () -> Unit) =
    CompositionLocalProvider(LocalNavScope provides this, content = content)

private fun isDetail(e: NavBackStackEntry) =
    e.destination.hasRoute<TxnRoute>() || e.destination.hasRoute<PotRoute>() || e.destination.hasRoute<HoldingRoute>()

private val DetailEnter = fadeIn(tween(300, delayMillis = 50))
private val DetailExit = fadeOut(tween(250))
private val DetailBehindExit = fadeOut(tween(300))
private val DetailBehindEnter = fadeIn(tween(300))

private val TabEnter = fadeIn(tween(220, delayMillis = 70)) + scaleIn(tween(260, delayMillis = 70, easing = EmphasizedDecelerate), initialScale = 0.96f)
private val TabExit = fadeOut(tween(90))

private fun AnimatedContentTransitionScope<NavBackStackEntry>.isTabSwitch(tabs: List<Tab>): Boolean {
    fun isTab(e: NavBackStackEntry) = tabs.any { t -> e.destination.hierarchy.any(t.matches) }
    return isTab(initialState) && isTab(targetState)
}
