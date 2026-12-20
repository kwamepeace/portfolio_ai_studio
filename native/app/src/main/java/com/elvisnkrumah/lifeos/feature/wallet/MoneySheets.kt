package com.elvisnkrumah.lifeos.feature.wallet

import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material3.Button
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.elvisnkrumah.lifeos.domain.money.CATEGORIES
import com.elvisnkrumah.lifeos.domain.money.CORE_ACCOUNTS
import com.elvisnkrumah.lifeos.domain.money.Kind
import com.elvisnkrumah.lifeos.domain.money.Txn
import com.elvisnkrumah.lifeos.domain.money.accountLabel
import com.elvisnkrumah.lifeos.domain.money.guessCategory
import com.elvisnkrumah.lifeos.ui.LocalGraph
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

private val dayLabel = DateTimeFormatter.ofPattern("EEE d MMM yyyy")

/** Parse "12.5" or "12,50" as money; null when it isn't a positive number. */
fun parseAmount(s: String): Double? = s.replace(",", ".").trim().toDoubleOrNull()?.takeIf { it > 0 }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateField(date: String, label: String = "Date", modifier: Modifier = Modifier.fillMaxWidth(), onChange: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    OutlinedTextField(
        value = LocalDate.parse(date).format(dayLabel), onValueChange = {}, readOnly = true,
        label = { Text(label) },
        trailingIcon = { TextButton(onClick = { open = true }) { Icon(Icons.Rounded.CalendarMonth, "Pick date") } },
        modifier = modifier,
    )
    if (open) {
        val state = rememberDatePickerState(
            initialSelectedDateMillis = LocalDate.parse(date).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli(),
        )
        DatePickerDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(onClick = {
                    state.selectedDateMillis?.let { onChange(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString()) }
                    open = false
                }) { Text("OK") }
            },
            dismissButton = { TextButton(onClick = { open = false }) { Text("Cancel") } },
        ) { DatePicker(state) }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun AccountChips(selected: String, accounts: List<String>, names: Map<String, String> = emptyMap(), onSelect: (String) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (a in accounts) FilterChip(selected = selected == a, onClick = { onSelect(a) }, label = { Text(accountLabel(a, names)) })
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun AddTransactionSheet(existing: Txn? = null, onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    var type by rememberSaveable { mutableStateOf(existing?.type ?: "out") }
    var amount by rememberSaveable { mutableStateOf(existing?.amount?.let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() } ?: "") }
    var source by rememberSaveable { mutableStateOf(existing?.source ?: "") }
    var account by rememberSaveable { mutableStateOf(existing?.account ?: graph.profile.current().defaultAccount) }
    var kind by rememberSaveable { mutableStateOf(existing?.effectiveKind?.id ?: Kind.Expense.id) }
    var inflowKind by rememberSaveable { mutableStateOf(existing?.inflowKind?.id ?: "") }
    var category by rememberSaveable { mutableStateOf(existing?.category) }
    var date by rememberSaveable { mutableStateOf(existing?.date?.takeIf { it.isNotEmpty() } ?: LocalDate.now().toString()) }
    var note by rememberSaveable { mutableStateOf(existing?.note ?: "") }
    // A kind the add form doesn't offer (lending, a correction) is shown too, so editing keeps it.
    val kinds = Kind.everyday + listOfNotNull(existing?.effectiveKind?.takeIf { it !in Kind.everyday })
    val inflowKinds = listOf(
        "" to "Earned income",
        Kind.Adjustment.id to Kind.Adjustment.label,
        Kind.InvestmentReturn.id to Kind.InvestmentReturn.label,
        Kind.LoanReceived.id to Kind.LoanReceived.label,
        Kind.DebtPayback.id to Kind.DebtPayback.label,
    )
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text(if (existing == null) "New transaction" else "Edit transaction", style = MaterialTheme.typography.titleLarge)
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                SegmentedButton(type == "out", { type = "out" }, SegmentedButtonDefaults.itemShape(0, 2)) { Text("Money out") }
                SegmentedButton(type == "in", { type = "in" }, SegmentedButtonDefaults.itemShape(1, 2)) { Text("Money in") }
            }
            OutlinedTextField(
                value = source,
                onValueChange = { source = it; if (category == null) guessCategory(it)?.let { g -> category = g } },
                label = { Text(if (type == "out") "What was it for?" else "Where from?") },
                singleLine = true, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)
            )
            OutlinedTextField(
                value = amount, onValueChange = { amount = it }, label = { Text("Amount") }, prefix = { Text("₵") },
                singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                textStyle = MaterialTheme.typography.headlineSmall, modifier = Modifier.fillMaxWidth(),
            )
            Text("Account", style = MaterialTheme.typography.labelLarge)
            AccountChips(account, CORE_ACCOUNTS + listOfNotNull(existing?.account?.takeIf { it !in CORE_ACCOUNTS })) { account = it }
            if (type == "out") {
                Text("Kind", style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (k in kinds) FilterChip(kind == k.id, { kind = k.id }, label = { Text(k.label) })
                }
                Text("Category", style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    for (c in CATEGORIES) FilterChip(
                        selected = category == c.id, onClick = { category = c.id },
                        leadingIcon = { Icon(c.icon, null, Modifier.size(18.dp), tint = c.color) },
                        label = { Text(c.label) },
                    )
                }
            } else {
                Text("Inflow type", style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for ((id, label) in inflowKinds) FilterChip(inflowKind == id, { inflowKind = id }, label = { Text(label) })
                }
            }
            DateField(date) { date = it }
            OutlinedTextField(value = note, onValueChange = { note = it }, label = { Text("Note (optional)") }, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
            if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
            Button(
                enabled = !saving,
                onClick = {
                    val value = parseAmount(amount)
                    when {
                        value == null -> error = "Enter an amount above zero."
                        source.isBlank() -> error = "Say what it was."
                        else -> {
                            saving = true
                            val chosenKind = if (type == "out") Kind.of(kind) else Kind.of(inflowKind.ifEmpty { null })
                            scope.launch {
                                runCatching {
                                    if (existing == null) graph.wallet.addTransaction(type, source.trim(), value, account, date, chosenKind, category, note.trim())
                                    else graph.wallet.updateTransaction(existing, type, source.trim(), value, account, date, chosenKind, category, note.trim())
                                }.onSuccess {
                                    haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                                    sheet.hide(); onDismiss()
                                }.onFailure { error = it.message; saving = false }
                            }
                        }
                    }
                },
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text("Save") }
            Spacer(Modifier.height(12.dp))
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TransferSheet(onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var from by rememberSaveable { mutableStateOf(graph.profile.current().defaultAccount) }
    var to by rememberSaveable { mutableStateOf(if (graph.profile.current().defaultAccount == "cash") "momo" else "cash") }
    var amount by rememberSaveable { mutableStateOf("") }
    var fee by rememberSaveable { mutableStateOf("") }
    var date by rememberSaveable { mutableStateOf(LocalDate.now().toString()) }
    var note by rememberSaveable { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            Text("Move money", style = MaterialTheme.typography.titleLarge)
            Text("Between your own accounts. Not counted as income or spending.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text("From", style = MaterialTheme.typography.labelLarge)
            AccountChips(from, CORE_ACCOUNTS) { from = it }
            Text("To", style = MaterialTheme.typography.labelLarge)
            AccountChips(to, CORE_ACCOUNTS) { to = it }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(amount, { amount = it }, label = { Text("Amount") }, prefix = { Text("₵") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                OutlinedTextField(fee, { fee = it }, label = { Text("Fee") }, prefix = { Text("₵") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
            }
            DateField(date) { date = it }
            OutlinedTextField(note, { note = it }, label = { Text("Note (optional)") }, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
            if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
            Button(
                enabled = !saving,
                onClick = {
                    val value = parseAmount(amount)
                    val feeValue = fee.replace(",", ".").toDoubleOrNull() ?: 0.0
                    when {
                        value == null -> error = "Enter an amount above zero."
                        from == to -> error = "Pick two different accounts."
                        feeValue < 0 -> error = "The fee can't be negative."
                        else -> {
                            saving = true
                            scope.launch {
                                runCatching { graph.wallet.transfer(from, to, value, feeValue, date, note.trim()) }
                                    .onSuccess { haptics.performHapticFeedback(HapticFeedbackType.Confirm); sheet.hide(); onDismiss() }
                                    .onFailure { error = it.message; saving = false }
                            }
                        }
                    }
                },
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text("Move") }
            Spacer(Modifier.height(12.dp))
        }
    }
}
