package com.elvisnkrumah.lifeos.feature.wallet

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.Savings
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Spa
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.ui.AnimatedAmount
import com.elvisnkrumah.lifeos.core.ui.AnimatedBar
import com.elvisnkrumah.lifeos.core.ui.IconTile
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.PlaceholderCards
import com.elvisnkrumah.lifeos.core.ui.RowDivider
import com.elvisnkrumah.lifeos.core.ui.SectionHeader
import com.elvisnkrumah.lifeos.core.ui.StatusBadge
import com.elvisnkrumah.lifeos.core.ui.enter
import com.elvisnkrumah.lifeos.core.ui.sharedCard
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.domain.money.CORE_ACCOUNTS
import com.elvisnkrumah.lifeos.domain.money.Pot
import com.elvisnkrumah.lifeos.domain.money.PotRole
import com.elvisnkrumah.lifeos.domain.money.Wallet
import com.elvisnkrumah.lifeos.domain.money.accountLabel
import com.elvisnkrumah.lifeos.domain.money.cedi
import com.elvisnkrumah.lifeos.domain.money.inferPotRole
import com.elvisnkrumah.lifeos.ui.LocalGraph
import com.elvisnkrumah.lifeos.ui.TxnRoute
import kotlinx.coroutines.launch
import java.time.LocalDate

@Composable
private fun roleStyle(role: PotRole): Pair<ImageVector, Color> = when (role) {
    PotRole.Granary -> Icons.Rounded.Shield to LifeTheme.colors.positive
    PotRole.Sinking -> Icons.Rounded.Savings to MaterialTheme.colorScheme.primary
    PotRole.Seed -> Icons.Rounded.Spa to LifeTheme.colors.violet
}

/** Savings on the Wallet screen: Granary / Sinking / Seed walls, each pot with its role & progress. */
@Composable
fun PotsSection(w: Wallet, onOpen: (Pot) -> Unit, onNew: () -> Unit) {
    SectionHeader("Savings Pots", "New pot", onNew)
    val pots = w.pots.filterNot { it.archived }
    if (pots.isEmpty()) {
        LifeCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp), onClick = onNew) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                IconTile(Icons.Rounded.Shield, LifeTheme.colors.positive)
                Spacer(Modifier.width(14.dp))
                Text(
                    "Build your Granary, Sinking Funds, and Seed Reserve. Money set aside here stays protected from spending.",
                    style = MaterialTheme.typography.bodyMedium,
                )
            }
        }
        return
    }
    val granaryTotal = pots.filter { it.role == PotRole.Granary }.sumOf { it.balance }
    val sinkingTotal = pots.filter { it.role == PotRole.Sinking }.sumOf { it.balance }
    val seedTotal = pots.filter { it.role == PotRole.Seed }.sumOf { it.balance }

    Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            WallPill("Granary", granaryTotal, LifeTheme.colors.positive, Modifier.weight(1f))
            WallPill("Sinking", sinkingTotal, MaterialTheme.colorScheme.primary, Modifier.weight(1f))
            WallPill("Seed", seedTotal, LifeTheme.colors.violet, Modifier.weight(1f))
        }
        for (p in pots) {
            val (icon, tint) = roleStyle(p.role)
            LifeCard(Modifier.sharedCard("pot-${p.id}").fillMaxWidth(), onClick = { onOpen(p) }) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    IconTile(icon, tint)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(p.label, style = MaterialTheme.typography.titleSmall)
                            StatusBadge(p.role.shortLabel, tint)
                        }
                        Text(
                            p.target?.let { "${cedi(p.balance)} of ${cedi(it)}" } ?: (p.note ?: p.role.label),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 2.dp),
                        )
                    }
                    Text(cedi(p.balance), style = MaterialTheme.typography.titleMedium, color = tint)
                }
                p.target?.let { t ->
                    Spacer(Modifier.height(10.dp))
                    AnimatedBar((p.balance / t).toFloat(), tint, Modifier.fillMaxWidth())
                }
            }
        }
    }
}

@Composable
private fun WallPill(label: String, amount: Double, tint: Color, modifier: Modifier) {
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(14.dp),
        color = tint.copy(alpha = if (LifeTheme.colors.isDark) 0.14f else 0.08f),
        border = BorderStroke(1.dp, tint.copy(alpha = 0.22f)),
    ) {
        Column(Modifier.padding(horizontal = 10.dp, vertical = 8.dp)) {
            Text(label, style = MaterialTheme.typography.labelSmall, color = tint)
            Text(cedi(amount), style = MaterialTheme.typography.labelLarge, maxLines = 1)
        }
    }
}

/**
 * One pot, grown out of its card: role wall, balance, putting money in or taking it
 * out (with Hard Wall confirmation for Granary withdrawals), and history.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PotScreen(nav: NavController, id: String) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val wallet by graph.wallet.wallet.collectAsState(initial = null)
    var direction by rememberSaveable { mutableStateOf("in") }
    var account by rememberSaveable { mutableStateOf(graph.profile.current().defaultAccount) }
    var amount by rememberSaveable { mutableStateOf("") }
    var date by rememberSaveable { mutableStateOf(LocalDate.now().toString()) }
    var emergencyConfirmed by rememberSaveable { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var saving by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf(false) }
    val w = wallet
    val pot = w?.pots?.firstOrNull { it.id == id }

    LifeScreen(
        title = pot?.label ?: "Savings",
        subtitle = pot?.role?.label,
        onBack = { nav.popBackStack() },
        actions = { if (pot != null) IconButton(onClick = { editing = true }) { Icon(Icons.Rounded.Edit, "Edit pot") } },
    ) { padding ->
        if (w == null || pot == null) { PlaceholderCards(Modifier.padding(padding)); return@LifeScreen }
        val (icon, tint) = roleStyle(pot.role)
        val history = w.txns.filter { it.account == "pot:${pot.id}" }
        val needsHardWall = pot.role == PotRole.Granary && direction == "out"

        LazyColumn(Modifier.padding(padding).fillMaxSize(), contentPadding = PaddingValues(bottom = 28.dp)) {
            item(key = "hero") {
                Surface(
                    shape = MaterialTheme.shapes.extraLarge,
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
                    shadowElevation = if (LifeTheme.colors.isDark) 0.dp else 2.dp,
                    modifier = Modifier.padding(horizontal = 16.dp).sharedCard("pot-${pot.id}").fillMaxWidth(),
                ) {
                    Column(Modifier.padding(20.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconTile(icon, tint)
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                StatusBadge(pot.role.label, tint)
                                Text(
                                    pot.note ?: pot.role.note,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(top = 4.dp),
                                )
                            }
                        }
                        Spacer(Modifier.height(14.dp))
                        AnimatedAmount(pot.balance, ::cedi, MaterialTheme.typography.displaySmall, tint)
                        pot.target?.let { t ->
                            Text(
                                "of ${cedi(t)} · ${((pot.balance / t) * 100).toInt().coerceIn(0, 999)}%",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Spacer(Modifier.height(10.dp))
                            AnimatedBar((pot.balance / t).toFloat(), tint, Modifier.fillMaxWidth())
                        }
                    }
                }
            }
            item(key = "move") {
                LifeCard(Modifier.enter(1).fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp)) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                            SegmentedButton(direction == "in", { direction = "in"; emergencyConfirmed = false }, SegmentedButtonDefaults.itemShape(0, 2)) { Text("Put in") }
                            SegmentedButton(direction == "out", { direction = "out" }, SegmentedButtonDefaults.itemShape(1, 2)) { Text("Take out") }
                        }
                        if (needsHardWall) {
                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = LifeTheme.colors.warning.copy(alpha = if (LifeTheme.colors.isDark) 0.16f else 0.10f),
                                border = BorderStroke(1.dp, LifeTheme.colors.warning.copy(alpha = 0.35f)),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Icon(Icons.Rounded.Lock, null, tint = LifeTheme.colors.warning, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(6.dp))
                                        Text("Granary Hard Wall", style = MaterialTheme.typography.labelLarge, color = LifeTheme.colors.warning)
                                    }
                                    Text(
                                        "Emergency rations are protected from lifestyle or routine spending. Withdraw only for a genuine emergency.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                    Row(
                                        Modifier.fillMaxWidth().clickable { emergencyConfirmed = !emergencyConfirmed },
                                        verticalAlignment = Alignment.CenterVertically,
                                    ) {
                                        Checkbox(checked = emergencyConfirmed, onCheckedChange = { emergencyConfirmed = it })
                                        Spacer(Modifier.width(6.dp))
                                        Text("I confirm this is a true emergency", style = MaterialTheme.typography.labelMedium)
                                    }
                                }
                            }
                        }
                        Text(if (direction == "in") "From" else "To", style = MaterialTheme.typography.labelLarge)
                        AccountChips(account, CORE_ACCOUNTS) { account = it }
                        Text("${accountLabel(account)} has ${cedi(w.balances[account] ?: 0.0)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        OutlinedTextField(
                            amount, { amount = it }, label = { Text("Amount") }, prefix = { Text("₵") }, singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), modifier = Modifier.fillMaxWidth(),
                        )
                        DateField(date) { date = it }
                        if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
                        Button(
                            enabled = !saving && (!needsHardWall || emergencyConfirmed),
                            onClick = {
                                val v = parseAmount(amount)
                                if (v == null) { error = "Enter an amount above zero."; return@Button }
                                saving = true; error = null
                                scope.launch {
                                    runCatching { graph.wallet.moveSavings(pot, direction, account, v, date) }
                                        .onSuccess { haptics.performHapticFeedback(HapticFeedbackType.Confirm); amount = ""; emergencyConfirmed = false }
                                        .onFailure { error = it.message ?: "Couldn't move the money." }
                                    saving = false
                                }
                            },
                            modifier = Modifier.fillMaxWidth().height(52.dp),
                        ) { Text(if (direction == "in") "Put in" else "Take out") }
                    }
                }
            }
            item(key = "history-head") { SectionHeader("History") }
            if (history.isEmpty()) {
                item(key = "history-empty") {
                    Text(
                        "Nothing moved yet.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp),
                    )
                }
            } else {
                item(key = "history-card") {
                    Surface(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                        shape = MaterialTheme.shapes.large,
                        color = MaterialTheme.colorScheme.surfaceContainer,
                        border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
                    ) {
                        Column {
                            history.forEachIndexed { idx, t ->
                                if (idx > 0) RowDivider()
                                TxnRow(t, w.potNames, "pot-txn-${t.id}") { nav.navigate(TxnRoute(t.id, "pot-txn-${t.id}")) }
                            }
                        }
                    }
                }
            }
        }
    }
    if (editing && pot != null) PotDialog(pot, onDismiss = { editing = false })
}

/** Create a pot (pot == null) or rename / retarget / re-classify / archive one. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun PotDialog(pot: Pot?, onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    var label by remember { mutableStateOf(pot?.label ?: "") }
    var target by remember { mutableStateOf(pot?.target?.let { "%.2f".format(it) } ?: "") }
    var note by remember { mutableStateOf(pot?.note ?: "") }
    var role by remember { mutableStateOf(pot?.role ?: PotRole.Sinking) }
    var roleTouched by remember { mutableStateOf(pot != null) }
    var error by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        icon = { Icon(if (pot == null) Icons.Rounded.Add else Icons.Rounded.Edit, null) },
        title = { Text(if (pot == null) "New savings pot" else "Edit pot") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(
                    label,
                    {
                        label = it
                        if (!roleTouched) role = inferPotRole(it)
                    },
                    label = { Text("Name") },
                    singleLine = true,
                    isError = error != null,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                )
                Text("Stewardship wall", style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (r in PotRole.entries) {
                        FilterChip(
                            selected = role == r,
                            onClick = { role = r; roleTouched = true },
                            label = { Text(r.shortLabel) },
                        )
                    }
                }
                Text(role.note, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                OutlinedTextField(
                    target, { target = it }, label = { Text("Target (optional)") }, prefix = { Text("₵") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
                OutlinedTextField(
                    note, { note = it }, label = { Text("What it's for (optional)") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                )
                if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
                if (pot != null && pot.balance <= 0.0) TextButton(onClick = {
                    scope.launch { graph.wallet.updatePot(pot, pot.label, pot.target, pot.note, archived = true, role = role); onDismiss() }
                }) { Text("Archive this pot", color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            TextButton(onClick = {
                if (label.isBlank()) { error = "Give it a name."; return@TextButton }
                val t = target.replace(",", ".").toDoubleOrNull()?.takeIf { it > 0 }
                scope.launch {
                    if (pot == null) graph.wallet.createPot(label, t, note, role)
                    else graph.wallet.updatePot(pot, label, t, note, role = role)
                    onDismiss()
                }
            }) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
