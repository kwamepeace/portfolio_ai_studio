package com.elvisnkrumah.lifeos.feature.wallet

import androidx.compose.ui.text.input.KeyboardCapitalization
import com.elvisnkrumah.lifeos.core.ui.LocalUndo
import com.elvisnkrumah.lifeos.core.ui.PlaceholderRows
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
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
import androidx.compose.material.icons.rounded.EventRepeat
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.ui.EmptyState
import com.elvisnkrumah.lifeos.core.ui.IconTile
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.SectionHeader
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.domain.money.CATEGORIES
import com.elvisnkrumah.lifeos.domain.money.CORE_ACCOUNTS
import com.elvisnkrumah.lifeos.domain.money.Cadence
import com.elvisnkrumah.lifeos.domain.money.DueItem
import com.elvisnkrumah.lifeos.domain.money.Kind
import com.elvisnkrumah.lifeos.domain.money.RecurringRule
import com.elvisnkrumah.lifeos.domain.money.accountLabel
import com.elvisnkrumah.lifeos.domain.money.category
import com.elvisnkrumah.lifeos.domain.money.cedi
import com.elvisnkrumah.lifeos.domain.money.dueItems
import com.elvisnkrumah.lifeos.domain.money.nextDue
import com.elvisnkrumah.lifeos.domain.money.scheduleLabel
import com.elvisnkrumah.lifeos.ui.LocalGraph
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter

private val short = DateTimeFormatter.ofPattern("EEE d MMM")

/** Occurrences waiting to be logged; each one confirmed (amount editable) or skipped. */
@Composable
fun DueStrip(items: List<DueItem>, modifier: Modifier = Modifier) {
    if (items.isEmpty()) return
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    LifeCard(modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Schedule, null, tint = LifeTheme.colors.warning)
            Spacer(Modifier.width(8.dp))
            Text("${items.size} recurring ${if (items.size == 1) "item" else "items"} to log", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
            Text(cedi(items.sumOf { it.rule.amount }), style = MaterialTheme.typography.titleSmall)
        }
        for (item in items) key(item.rule.id, item.date) {
            var amount by remember(item.rule.id, item.date) { mutableStateOf("%.2f".format(item.rule.amount)) }
            var busy by remember(item.rule.id, item.date) { mutableStateOf(false) }
            Spacer(Modifier.height(12.dp))
            Text(item.rule.label, style = MaterialTheme.typography.titleSmall)
            Text(
                LocalDate.parse(item.date).format(short) + when (item.overdueDays) { 0 -> " · today"; 1 -> " · yesterday"; else -> " · ${item.overdueDays} days ago" } +
                    " · ${accountLabel(item.rule.account)}",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(6.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(amount, { amount = it }, prefix = { Text("₵") }, singleLine = true, modifier = Modifier.weight(1f),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                FilledTonalButton(enabled = !busy, onClick = {
                    val v = parseAmount(amount) ?: return@FilledTonalButton
                    busy = true
                    scope.launch { graph.recurring.confirm(item, v); haptics.performHapticFeedback(HapticFeedbackType.Confirm) }
                }) { Text("Log") }
                TextButton(enabled = !busy, onClick = { busy = true; scope.launch { graph.recurring.skip(item) } }) { Text("Skip") }
            }
        }
    }
}

@Composable
fun RecurringScreen(nav: NavController) {
    val graph = LocalGraph.current
    val rulesLoaded by graph.recurring.rules.collectAsState(initial = null)
    val rules = rulesLoaded ?: emptyList()
    var editing by remember { mutableStateOf<RecurringRule?>(null) }
    var adding by remember { mutableStateOf(false) }
    val due = remember(rules) { dueItems(rules) }

    LifeScreen(
        title = "Recurring",
        onBack = { nav.popBackStack() },
        floatingActionButton = { ExtendedFloatingActionButton(onClick = { adding = true }, icon = { Icon(Icons.Rounded.Add, null) }, text = { Text("Rule") }) },
    ) { padding ->
        LazyColumn(Modifier.padding(padding), contentPadding = PaddingValues(bottom = 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item { DueStrip(due, Modifier.padding(horizontal = 16.dp)) }
            if (rulesLoaded == null) item { PlaceholderRows(3, Modifier.padding(top = 8.dp)) } else if (rules.isEmpty()) item {
                EmptyState(Icons.Rounded.EventRepeat, "No recurring money yet", "Rent, data bundles, allowance: add what repeats, and it waits here for you to log when it's due. Nothing posts by itself.")
            } else item { SectionHeader("Rules") }
            items(rules, key = { it.id }) { r ->
                val c = category(r.category)
                LifeCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp), onClick = { editing = r }) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        IconTile(c?.icon ?: Icons.Rounded.EventRepeat, if (r.type == "in") LifeTheme.colors.positive else (c?.color ?: MaterialTheme.colorScheme.primary))
                        Spacer(Modifier.width(14.dp))
                        Column(Modifier.weight(1f)) {
                            Text(r.label, style = MaterialTheme.typography.titleSmall)
                            Text(
                                if (!r.active) "Paused" else "${scheduleLabel(r)} · next ${nextDue(r).format(short)}",
                                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Text((if (r.type == "in") "+" else "−") + cedi(r.amount), style = MaterialTheme.typography.titleSmall)
                    }
                }
            }
        }
    }
    if (adding) RuleSheet(null) { adding = false }
    editing?.let { r -> RuleSheet(r) { editing = null } }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun RuleSheet(existing: RecurringRule?, onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val undo = LocalUndo.current
    val scope = rememberCoroutineScope()
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var label by remember { mutableStateOf(existing?.label ?: "") }
    var type by remember { mutableStateOf(existing?.type ?: "out") }
    var amount by remember { mutableStateOf(existing?.amount?.let { "%.2f".format(it) } ?: "") }
    var account by remember { mutableStateOf(existing?.account?.takeIf { it in CORE_ACCOUNTS } ?: "momo") }
    var kind by remember { mutableStateOf(existing?.kind ?: Kind.Expense) }
    var cat by remember { mutableStateOf(existing?.category ?: "other") }
    var cadence by remember { mutableStateOf(existing?.cadence ?: Cadence.Monthly) }
    var dayOfMonth by remember { mutableStateOf((existing?.dayOfMonth ?: LocalDate.now().dayOfMonth).toString()) }
    var weekday by remember { mutableStateOf(existing?.weekday ?: 1) }
    var monthDay by remember { mutableStateOf(existing?.monthDay ?: LocalDate.now().toString().substring(5)) }
    var active by remember { mutableStateOf(existing?.active ?: true) }
    var error by remember { mutableStateOf<String?>(null) }
    val days = listOf("Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat")

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(if (existing == null) "New recurring rule" else "Edit rule", style = MaterialTheme.typography.titleLarge)
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                SegmentedButton(type == "out", { type = "out" }, SegmentedButtonDefaults.itemShape(0, 2)) { Text("Money out") }
                SegmentedButton(type == "in", { type = "in" }, SegmentedButtonDefaults.itemShape(1, 2)) { Text("Money in") }
            }
            OutlinedTextField(label, { label = it }, label = { Text("Name, e.g. Rent") }, singleLine = true, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
            OutlinedTextField(amount, { amount = it }, label = { Text("Usual amount") }, prefix = { Text("₵") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
            Text("Account", style = MaterialTheme.typography.labelLarge)
            AccountChips(account, CORE_ACCOUNTS) { account = it }
            Text("Repeats", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (c in Cadence.entries) FilterChip(cadence == c, { cadence = c }, label = { Text(c.label) })
            }
            when (cadence) {
                Cadence.Weekly -> FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    days.forEachIndexed { i, d -> FilterChip(weekday == i, { weekday = i }, label = { Text(d) }) }
                }
                Cadence.Monthly -> OutlinedTextField(dayOfMonth, { dayOfMonth = it.filter(Char::isDigit).take(2) }, label = { Text("Day of the month") },
                    singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
                Cadence.Yearly -> OutlinedTextField(monthDay, { monthDay = it.take(5) }, label = { Text("Date (MM-DD)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            }
            if (type == "out") {
                Text("Kind", style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (k in Kind.everyday) FilterChip(kind == k, { kind = k }, label = { Text(k.label) })
                }
                Text("Category", style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (c in CATEGORIES) FilterChip(cat == c.id, { cat = c.id }, leadingIcon = { Icon(c.icon, null, Modifier.size(18.dp), tint = c.color) }, label = { Text(c.label) })
                }
            }
            if (existing != null) Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Active", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                Switch(active, { active = it })
            }
            if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
            Button(onClick = {
                val v = parseAmount(amount) ?: run { error = "Enter an amount above zero."; return@Button }
                val dom = dayOfMonth.toIntOrNull()?.coerceIn(1, 31) ?: 1
                if (cadence == Cadence.Yearly && !Regex("""\d{2}-\d{2}""").matches(monthDay)) { error = "Write the date as MM-DD, e.g. 09-01."; return@Button }
                scope.launch {
                    runCatching {
                        graph.recurring.save(existing, label, type, v, kind, cat, account, cadence, dom, weekday, monthDay,
                            autoPost = existing?.autoPost ?: false, active = active)
                    }.onSuccess { sheet.hide(); onDismiss() }.onFailure { error = it.message }
                }
            }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("Save") }
            if (existing != null) OutlinedButton(onClick = { scope.launch { val restore = graph.recurring.delete(existing); sheet.hide(); onDismiss(); undo.offer("Rule deleted", restore) } }, modifier = Modifier.fillMaxWidth()) {
                Text("Delete rule", color = MaterialTheme.colorScheme.error)
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}
