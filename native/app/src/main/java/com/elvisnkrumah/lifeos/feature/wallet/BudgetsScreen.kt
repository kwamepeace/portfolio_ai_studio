package com.elvisnkrumah.lifeos.feature.wallet

import com.elvisnkrumah.lifeos.core.ui.LocalUndo
import com.elvisnkrumah.lifeos.core.ui.PlaceholderRows
import androidx.compose.foundation.layout.Box
import com.elvisnkrumah.lifeos.core.ui.AnimatedBar
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.DonutLarge
import androidx.compose.material.icons.rounded.Functions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.ui.EmptyState
import com.elvisnkrumah.lifeos.core.ui.IconTile
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.domain.money.Budget
import com.elvisnkrumah.lifeos.domain.money.BudgetPeriod
import com.elvisnkrumah.lifeos.domain.money.BudgetState
import com.elvisnkrumah.lifeos.domain.money.BudgetStatus
import com.elvisnkrumah.lifeos.domain.money.CATEGORIES
import com.elvisnkrumah.lifeos.domain.money.TOTAL_BUDGET
import com.elvisnkrumah.lifeos.domain.money.budgetStatuses
import com.elvisnkrumah.lifeos.domain.money.category
import com.elvisnkrumah.lifeos.domain.money.cedi
import com.elvisnkrumah.lifeos.ui.LocalGraph
import kotlinx.coroutines.launch

/**
 * One colour does the work: the bar is the app's accent while a budget is
 * fine or merely tight, amber when it's on pace to overspend, red only once
 * it's over. Text stays neutral unless something is actually wrong.
 */
@Composable
fun stateColor(s: BudgetState): Color = when (s) {
    BudgetState.Over -> LifeTheme.colors.negative
    BudgetState.Pace -> LifeTheme.colors.warning
    else -> MaterialTheme.colorScheme.primary
}

@Composable
fun BudgetRow(s: BudgetStatus, onClick: (() -> Unit)? = null) {
    val c = category(s.budget.category)
    val alert = s.state == BudgetState.Over || s.state == BudgetState.Pace
    LifeCard(Modifier.fillMaxWidth(), onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(c?.icon ?: Icons.Rounded.Functions, MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(if (s.isTotal) "All spending" else (c?.label ?: s.budget.label), style = MaterialTheme.typography.titleSmall)
                Text("${cedi(s.spent)} of ${cedi(s.budget.limit)} · ${s.budget.period.label}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text("${s.usedPct}%", style = MaterialTheme.typography.titleSmall,
                color = if (s.state == BudgetState.Over) LifeTheme.colors.negative else MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.height(10.dp))
        AnimatedBar(s.usedPct / 100f, stateColor(s.state), Modifier.fillMaxWidth())
        Spacer(Modifier.height(6.dp))
        Text(s.message(), style = MaterialTheme.typography.bodySmall,
            color = if (alert) stateColor(s.state) else MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
fun BudgetsScreen(nav: NavController) {
    val graph = LocalGraph.current
    val budgetsLoaded by graph.budgets.budgets.collectAsState(initial = null)
    val budgets = budgetsLoaded ?: emptyList()
    val wallet by graph.wallet.wallet.collectAsState(initial = null)
    var editing by remember { mutableStateOf<Budget?>(null) }
    var adding by remember { mutableStateOf(false) }
    val statuses = remember(budgets, wallet) { budgetStatuses(budgets, wallet?.txns ?: emptyList()) }

    LifeScreen(
        title = "Budgets",
        onBack = { nav.popBackStack() },
        floatingActionButton = { ExtendedFloatingActionButton(onClick = { adding = true }, icon = { Icon(Icons.Rounded.Add, null) }, text = { Text("Budget") }) },
    ) { padding ->
        LazyColumn(Modifier.padding(padding), contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (budgetsLoaded == null) item { PlaceholderRows(3, Modifier.padding(top = 8.dp)) } else if (statuses.isEmpty()) item {
                EmptyState(Icons.Rounded.DonutLarge, "No budgets yet", "Set a cap on a category, or on all spending, for a day, a week or a month. Only spending counts: savings never do.")
            }
            items(statuses, key = { it.budget.id }) { s -> Box(Modifier.animateItem()) { BudgetRow(s) { editing = s.budget } } }
        }
    }
    if (adding) BudgetDialog(null) { adding = false }
    editing?.let { b -> BudgetDialog(b) { editing = null } }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun BudgetDialog(existing: Budget?, onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val undo = LocalUndo.current
    val scope = rememberCoroutineScope()
    var cat by remember { mutableStateOf(existing?.category ?: "food") }
    var period by remember { mutableStateOf(existing?.period ?: BudgetPeriod.Monthly) }
    var limit by remember { mutableStateOf(existing?.limit?.let { "%.2f".format(it) } ?: "") }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (existing == null) "New budget" else "Edit budget") },
        text = {
            Column(Modifier.heightIn(max = 460.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(limit, { limit = it }, label = { Text("Limit") }, prefix = { Text("₵") }, singleLine = true,
                    isError = error != null, supportingText = error?.let { e -> { Text(e) } },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                Text("Per", style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (p in BudgetPeriod.entries) FilterChip(period == p, { period = p }, label = { Text(p.label) })
                }
                Text("On", style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(cat == TOTAL_BUDGET, { cat = TOTAL_BUDGET }, label = { Text("All spending") })
                    for (c in CATEGORIES) FilterChip(cat == c.id, { cat = c.id },
                        leadingIcon = { Icon(c.icon, null, Modifier.size(18.dp), tint = c.color) }, label = { Text(c.label) })
                }
                if (existing != null) TextButton(onClick = { scope.launch { val restore = graph.budgets.delete(existing); onDismiss(); undo.offer("Budget deleted", restore) } }) {
                    Text("Delete budget", color = MaterialTheme.colorScheme.error)
                }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val v = parseAmount(limit) ?: run { error = "Enter a limit above zero."; return@TextButton }
                scope.launch { graph.budgets.save(existing, cat, v, period); onDismiss() }
            }) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
