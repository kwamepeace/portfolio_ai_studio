package com.elvisnkrumah.lifeos.feature.debts

import androidx.compose.ui.text.input.KeyboardCapitalization
import com.elvisnkrumah.lifeos.core.ui.PlaceholderRows
import com.elvisnkrumah.lifeos.ui.backUnlessTab
import androidx.compose.foundation.layout.Box
import com.elvisnkrumah.lifeos.core.ui.AnimatedBar
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CreditCard
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.shape.RoundedCornerShape
import com.elvisnkrumah.lifeos.core.ui.EmptyState
import com.elvisnkrumah.lifeos.core.ui.HeroCard
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.SectionHeader
import com.elvisnkrumah.lifeos.core.ui.StatusBadge
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.domain.money.CORE_ACCOUNTS
import com.elvisnkrumah.lifeos.domain.money.Debt
import com.elvisnkrumah.lifeos.domain.money.accountLabel
import com.elvisnkrumah.lifeos.domain.money.cedi
import com.elvisnkrumah.lifeos.domain.money.signedCedi
import com.elvisnkrumah.lifeos.feature.wallet.AccountChips
import com.elvisnkrumah.lifeos.feature.wallet.DateField
import com.elvisnkrumah.lifeos.feature.wallet.parseAmount
import com.elvisnkrumah.lifeos.ui.LocalGraph
import kotlinx.coroutines.launch

@Composable
fun DebtsScreen(nav: NavController) {
    val graph = LocalGraph.current
    val debtsLoaded by graph.debts.debts.collectAsState(initial = null)
    val debts = debtsLoaded ?: emptyList()
    var adding by rememberSaveable { mutableStateOf(false) }
    var openId by rememberSaveable { mutableStateOf<String?>(null) }
    val open = debts.filterNot { it.closed }
    val owed = open.filter { it.iOwe }.sumOf { it.remaining }
    val lent = open.filterNot { it.iOwe }.sumOf { it.remaining }

    LifeScreen(
        title = "Debts",
        onBack = backUnlessTab(nav, "debts"),
        floatingActionButton = { ExtendedFloatingActionButton(onClick = { adding = true }, icon = { Icon(Icons.Rounded.Add, null) }, text = { Text("Debt") }) },
    ) { padding ->
        LazyColumn(Modifier.padding(padding), contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item {
                HeroCard(
                    modifier = Modifier.fillMaxWidth(),
                    brush = LifeTheme.colors.heroWarm,
                    glowColor = Color(0xFFF472B6),
                ) {
                    Text("NET DEBT POSITION", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.72f))
                    Spacer(Modifier.height(4.dp))
                    Text(signedCedi(lent - owed), style = MaterialTheme.typography.displaySmall, color = Color.White)
                    Spacer(Modifier.height(14.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                        Surface(
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(14.dp),
                            color = Color.White.copy(alpha = 0.12f),
                            border = BorderStroke(1.dp, Color.White.copy(alpha = 0.16f)),
                        ) {
                            Column(Modifier.padding(horizontal = 12.dp, vertical = 9.dp)) {
                                Text("I owe", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.74f))
                                Text(cedi(owed), style = MaterialTheme.typography.titleMedium, color = Color.White)
                            }
                        }
                        Surface(
                            modifier = Modifier.weight(1f),
                            shape = RoundedCornerShape(14.dp),
                            color = Color.White.copy(alpha = 0.12f),
                            border = BorderStroke(1.dp, Color.White.copy(alpha = 0.16f)),
                        ) {
                            Column(Modifier.padding(horizontal = 12.dp, vertical = 9.dp)) {
                                Text("Lent out", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.74f))
                                Text(cedi(lent), style = MaterialTheme.typography.titleMedium, color = Color.White)
                            }
                        }
                    }
                }
            }
            if (debtsLoaded == null) item { PlaceholderRows(4, Modifier.padding(top = 8.dp)) } else if (debts.isEmpty()) item { EmptyState(Icons.Rounded.CreditCard, "No debts", "Track money you owe and money you've lent. Payments update your balances too.") }
            if (open.isNotEmpty()) item { SectionHeader("Open") }
            items(open, key = { it.id }) { d -> Box(Modifier.animateItem()) { DebtCard(d) { openId = d.id } } }
            val closed = debts.filter { it.closed }
            if (closed.isNotEmpty()) item { SectionHeader("Settled") }
            items(closed, key = { it.id }) { d -> DebtCard(d) { openId = d.id } }
        }
    }
    if (adding) AddDebtSheet { adding = false }
    openId?.let { id -> debts.firstOrNull { it.id == id }?.let { DebtSheet(it) { openId = null } } }
}

@Composable
private fun DebtCard(d: Debt, onClick: () -> Unit) {
    val tone = if (d.iOwe) LifeTheme.colors.negative else LifeTheme.colors.positive
    LifeCard(Modifier.fillMaxWidth(), onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(d.label, style = MaterialTheme.typography.titleSmall)
                    if (d.overdue) StatusBadge("Overdue", LifeTheme.colors.negative)
                }
                Text((if (d.iOwe) "I owe " else "Lent to ") + d.counterparty + (d.due?.let { " · due $it" } ?: ""),
                    style = MaterialTheme.typography.bodySmall,
                    color = if (d.overdue) LifeTheme.colors.negative else MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(if (d.closed) "Settled" else cedi(d.remaining), style = MaterialTheme.typography.titleMedium, color = if (d.closed) MaterialTheme.colorScheme.onSurfaceVariant else tone)
        }
        Spacer(Modifier.height(8.dp))
        AnimatedBar(d.pct.toFloat(), tone, Modifier.fillMaxWidth())
        Text("${cedi(d.paid)} of ${cedi(d.total)} ${if (d.iOwe) "paid back" else "returned"}", style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddDebtSheet(onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var direction by rememberSaveable { mutableStateOf("owe") }
    var label by rememberSaveable { mutableStateOf("") }
    var who by rememberSaveable { mutableStateOf("") }
    var amount by rememberSaveable { mutableStateOf("") }
    var account by rememberSaveable { mutableStateOf("momo") }
    var due by rememberSaveable { mutableStateOf<String?>(null) }
    var notes by rememberSaveable { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("New debt", style = MaterialTheme.typography.titleLarge)
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                SegmentedButton(direction == "owe", { direction = "owe" }, SegmentedButtonDefaults.itemShape(0, 2)) { Text("I owe") }
                SegmentedButton(direction == "lent", { direction = "lent" }, SegmentedButtonDefaults.itemShape(1, 2)) { Text("I lent") }
            }
            OutlinedTextField(label, { label = it }, label = { Text("Label, e.g. School fees loan") }, singleLine = true, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
            OutlinedTextField(who, { who = it }, label = { Text(if (direction == "owe") "Who lent it to you?" else "Who did you lend to?") }, singleLine = true, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
            OutlinedTextField(amount, { amount = it }, label = { Text("Amount") }, prefix = { Text("₵") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
            Text(if (direction == "owe") "Received into" else "Paid out from", style = MaterialTheme.typography.labelLarge)
            AccountChips(account, CORE_ACCOUNTS) { account = it }
            if (due == null) OutlinedButton(onClick = { due = java.time.LocalDate.now().plusMonths(1).toString() }) { Text("Add a due date") }
            else Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { DateField(due!!) { due = it } }
                TextButton(onClick = { due = null }) { Text("Clear") }
            }
            OutlinedTextField(notes, { notes = it }, label = { Text("Notes (optional)") }, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
            Text(
                if (direction == "owe") "This also logs the loan coming into ${accountLabel(account)}." else "This also logs the money leaving ${accountLabel(account)}. Lending isn't counted as spending.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
            Button(onClick = {
                val v = parseAmount(amount) ?: run { error = "Enter an amount above zero."; return@Button }
                scope.launch {
                    runCatching { graph.debts.add(label, who, direction, v, account, due, notes) }
                        .onSuccess { sheet.hide(); onDismiss() }.onFailure { error = it.message }
                }
            }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("Save") }
            Spacer(Modifier.height(12.dp))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DebtSheet(d: Debt, onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var mode by rememberSaveable { mutableStateOf("pay") }
    var amount by rememberSaveable { mutableStateOf("") }
    var account by rememberSaveable { mutableStateOf(d.account?.takeIf { it in CORE_ACCOUNTS } ?: "momo") }
    var note by rememberSaveable { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet) {
        Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(horizontal = 20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(d.label, style = MaterialTheme.typography.titleLarge)
            Text((if (d.iOwe) "You owe ${d.counterparty} " else "${d.counterparty} owes you ") + cedi(d.remaining),
                style = MaterialTheme.typography.bodyLarge)
            d.notes?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            if (!d.closed) {
                SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                    SegmentedButton(mode == "pay", { mode = "pay" }, SegmentedButtonDefaults.itemShape(0, 2)) { Text(if (d.iOwe) "Pay back" else "Got paid") }
                    SegmentedButton(mode == "add", { mode = "add" }, SegmentedButtonDefaults.itemShape(1, 2)) { Text(if (d.iOwe) "Borrow more" else "Lend more") }
                }
                OutlinedTextField(amount, { amount = it }, label = { Text("Amount") }, prefix = { Text("₵") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth())
                AccountChips(account, CORE_ACCOUNTS) { account = it }
                OutlinedTextField(note, { note = it }, label = { Text("Note (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
                Button(onClick = {
                    val v = parseAmount(amount) ?: run { error = "Enter an amount above zero."; return@Button }
                    if (mode == "pay" && v > d.remaining + 1e-9) { error = "That's more than the ${cedi(d.remaining)} left."; return@Button }
                    scope.launch {
                        runCatching { if (mode == "pay") graph.debts.pay(d, v, account, note) else graph.debts.topUp(d, v, account, note) }
                            .onSuccess { haptics.performHapticFeedback(HapticFeedbackType.Confirm); amount = ""; note = "" }
                            .onFailure { error = it.message }
                    }
                }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("Save") }
            }
            val history = (d.payments.map { it to true } + d.advances.map { it to false }).sortedByDescending { it.first.date }
            if (history.isNotEmpty()) {
                SectionHeader("History")
                for ((e, isPayment) in history) Row(Modifier.fillMaxWidth()) {
                    Column(Modifier.weight(1f)) {
                        Text(if (isPayment) (if (d.iOwe) "Paid back" else "Received") else (if (d.iOwe) "Borrowed more" else "Lent more"), style = MaterialTheme.typography.bodyMedium)
                        Text(listOfNotNull(e.date, e.account?.let { accountLabel(it) }, e.note?.ifBlank { null }).joinToString(" · "),
                            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Text(cedi(e.amount), style = MaterialTheme.typography.titleSmall)
                }
            }
            if (d.closed) OutlinedButton(onClick = { scope.launch { graph.debts.reopen(d) } }, modifier = Modifier.fillMaxWidth()) { Text("Reopen") }
            else TextButton(onClick = { scope.launch { graph.debts.close(d); sheet.hide(); onDismiss() } }) { Text("Mark settled without a payment") }
            Spacer(Modifier.height(12.dp))
        }
    }
}
