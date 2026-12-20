package com.elvisnkrumah.lifeos.feature.wallet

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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Tune
import androidx.compose.material3.Badge
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.InputChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.elvisnkrumah.lifeos.core.data.LifeJson
import com.elvisnkrumah.lifeos.domain.money.CATEGORIES
import com.elvisnkrumah.lifeos.domain.money.CORE_ACCOUNTS
import com.elvisnkrumah.lifeos.domain.money.Txn
import com.elvisnkrumah.lifeos.domain.money.TxnFilter
import com.elvisnkrumah.lifeos.domain.money.TxnFlow
import com.elvisnkrumah.lifeos.domain.money.TxnPeriod
import com.elvisnkrumah.lifeos.domain.money.Wallet
import com.elvisnkrumah.lifeos.domain.money.accountLabel
import com.elvisnkrumah.lifeos.domain.money.category
import com.elvisnkrumah.lifeos.domain.money.cedi
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/** Keeps the filter through rotation and process death, as JSON. */
val TxnFilterSaver = Saver<TxnFilter, String>(
    save = { LifeJson.encodeToString(TxnFilter.serializer(), it) },
    restore = { runCatching { LifeJson.decodeFromString(TxnFilter.serializer(), it) }.getOrNull() },
)

private val shortDay = DateTimeFormatter.ofPattern("d MMM")

private fun money(n: Double) = if (n % 1.0 == 0.0) "₵${n.toLong()}" else "₵%.2f".format(n)

private fun periodLabel(f: TxnFilter): String = if (f.period != TxnPeriod.Custom) f.period.label else {
    fun d(s: String?) = s?.let { runCatching { LocalDate.parse(it).format(shortDay) }.getOrNull() }
    when {
        f.from != null && f.to != null -> "${d(f.from)} – ${d(f.to)}"
        f.from != null -> "From ${d(f.from)}"
        f.to != null -> "Until ${d(f.to)}"
        else -> TxnPeriod.All.label
    }
}

/** Accounts a transaction can sit in: the three core ones, then every pot, archived or not. */
private fun accountKeys(w: Wallet) = CORE_ACCOUNTS + w.pots.map { "pot:${it.id}" }

/** The Filters button, then money in / out / transfers, then one removable chip per active filter. */
@Composable
fun TxnFilterBar(filter: TxnFilter, names: Map<String, String>, onOpen: () -> Unit, onChange: (TxnFilter) -> Unit) {
    LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            FilterChip(
                selected = filter.extraCount > 0, onClick = onOpen,
                leadingIcon = { Icon(Icons.Rounded.Tune, null, Modifier.size(18.dp)) },
                label = { Text("Filters") },
                trailingIcon = if (filter.extraCount > 0) ({ Badge { Text("${filter.extraCount}") } }) else null,
            )
        }
        items(TxnFlow.entries) { f -> FilterChip(filter.flow == f, { onChange(filter.copy(flow = f)) }, label = { Text(f.label) }) }
    }
    if (filter.extraCount == 0) return
    val chips = buildList<Pair<String, TxnFilter>> {
        if (filter.period != TxnPeriod.All) add(periodLabel(filter) to filter.copy(period = TxnPeriod.All, from = null, to = null))
        for (a in filter.accounts) add(accountLabel(a, names) to filter.copy(accounts = filter.accounts - a))
        for (c in filter.categories) add((category(c)?.label ?: c) to filter.copy(categories = filter.categories - c))
        val lo = filter.minAmount
        val hi = filter.maxAmount
        val amount = when {
            lo != null && hi != null -> "${money(lo)} – ${money(hi)}"
            lo != null -> "${money(lo)} or more"
            hi != null -> "Up to ${money(hi)}"
            else -> null
        }
        if (amount != null) add(amount to filter.copy(minAmount = null, maxAmount = null))
    }
    LazyRow(contentPadding = PaddingValues(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        items(chips) { (label, without) ->
            InputChip(
                selected = true, onClick = { onChange(without) }, label = { Text(label) },
                trailingIcon = { Icon(Icons.Rounded.Close, "Remove $label", Modifier.size(18.dp)) },
            )
        }
        item {
            InputChip(selected = false, onClick = { onChange(TxnFilter(flow = filter.flow, query = filter.query)) }, label = { Text("Clear all") })
        }
    }
}

/** What the filtered list adds up to, so a filter answers "how much on food last month?" by itself. */
@Composable
fun TxnFilterSummary(shown: List<Txn>, modifier: Modifier = Modifier) {
    val moneyIn = shown.filter { it.isIn && it.transfer == null }.sumOf { it.amount }
    val moneyOut = shown.filter { !it.isIn && it.transfer == null }.sumOf { it.amount }
    val parts = listOfNotNull(
        "${shown.size} transaction${if (shown.size == 1) "" else "s"}",
        if (moneyIn > 0) "${cedi(moneyIn)} in" else null,
        if (moneyOut > 0) "${cedi(moneyOut)} out" else null,
    )
    Text(parts.joinToString(" · "), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = modifier)
}

/** Period, accounts, categories and amount, edited together and applied with one tap. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun TxnFilterSheet(start: TxnFilter, wallet: Wallet, onApply: (TxnFilter) -> Unit, onDismiss: () -> Unit) {
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var f by remember { mutableStateOf(start) }
    var min by remember { mutableStateOf(start.minAmount?.let(::plain) ?: "") }
    var max by remember { mutableStateOf(start.maxAmount?.let(::plain) ?: "") }
    val today = remember { LocalDate.now() }
    val result = f.copy(
        minAmount = min.replace(",", ".").toDoubleOrNull()?.takeIf { it > 0 },
        maxAmount = max.replace(",", ".").toDoubleOrNull()?.takeIf { it > 0 },
    )
    val count = wallet.txns.count { result.matches(it, today) }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Filter transactions", style = MaterialTheme.typography.titleLarge)

            Text("When", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (p in TxnPeriod.entries) FilterChip(f.period == p, {
                    f = if (p == TxnPeriod.Custom) f.copy(period = p, from = f.from ?: today.withDayOfMonth(1).toString(), to = f.to ?: today.toString())
                    else f.copy(period = p, from = null, to = null)
                }, label = { Text(p.label) })
            }
            if (f.period == TxnPeriod.Custom) Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                DateField(f.from ?: today.toString(), "From", Modifier.weight(1f)) { d -> f = f.copy(from = d, to = f.to?.takeIf { it >= d } ?: d) }
                DateField(f.to ?: today.toString(), "To", Modifier.weight(1f)) { d -> f = f.copy(to = d, from = f.from?.takeIf { it <= d } ?: d) }
            }

            Text("Accounts", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (a in accountKeys(wallet)) FilterChip(a in f.accounts, {
                    f = f.copy(accounts = if (a in f.accounts) f.accounts - a else f.accounts + a)
                }, label = { Text(accountLabel(a, wallet.potNames)) })
            }

            Text("Categories", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                for (c in CATEGORIES) FilterChip(
                    selected = c.id in f.categories,
                    onClick = { f = f.copy(categories = if (c.id in f.categories) f.categories - c.id else f.categories + c.id) },
                    leadingIcon = { Icon(c.icon, null, Modifier.size(18.dp), tint = c.color) },
                    label = { Text(c.label) },
                )
            }
            if (f.categories.isNotEmpty()) Text("Categories cover money out, so income and transfers are hidden.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)

            Text("Amount", style = MaterialTheme.typography.labelLarge)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(min, { min = it }, label = { Text("At least") }, prefix = { Text("₵") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
                OutlinedTextField(max, { max = it }, label = { Text("At most") }, prefix = { Text("₵") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.weight(1f))
            }

            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedButton(onClick = { f = TxnFilter(flow = f.flow, query = f.query); min = ""; max = "" }, modifier = Modifier.weight(1f).height(52.dp)) { Text("Reset") }
                Button(onClick = { onApply(result); onDismiss() }, modifier = Modifier.weight(2f).height(52.dp)) {
                    Text(if (count == 1) "Show 1 transaction" else "Show $count transactions")
                }
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}

private fun plain(n: Double) = if (n % 1.0 == 0.0) n.toLong().toString() else n.toString()
