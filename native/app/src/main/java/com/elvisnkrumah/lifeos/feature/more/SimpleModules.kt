package com.elvisnkrumah.lifeos.feature.more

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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Paid
import androidx.compose.material.icons.rounded.Subscriptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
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
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.core.data.payload
import com.elvisnkrumah.lifeos.core.data.str
import com.elvisnkrumah.lifeos.core.ui.EmptyState
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.SectionHeader
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.domain.money.cedi
import com.elvisnkrumah.lifeos.domain.money.round2
import com.elvisnkrumah.lifeos.feature.goals.weekKey
import com.elvisnkrumah.lifeos.feature.journal.moodLabel
import com.elvisnkrumah.lifeos.feature.wallet.DateField
import com.elvisnkrumah.lifeos.feature.wallet.Stat
import com.elvisnkrumah.lifeos.feature.wallet.parseAmount
import com.elvisnkrumah.lifeos.ui.LocalGraph
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.JsonObject
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter

// ─────────────────────────── Earnings ───────────────────────────
// Income by source, kept apart from the ledger as EarningsClient does: { title, amount, category, date, note }.

val EARNING_CATEGORIES = listOf("Freelance", "Side Hustle", "Investment Return", "Selling", "Reward", "Other")

data class Earning(val id: String, val title: String, val amount: Double, val category: String, val date: String, val note: String?)

class EarningStore(private val repo: Repo) {
    val earnings: Flow<List<Earning>> = repo.observe("earnings").map { rows ->
        rows.mapNotNull { r ->
            val p = r.payload() ?: return@mapNotNull null
            Earning(r.str("id") ?: return@mapNotNull null, p.str("title") ?: "", p.num("amount"), p.str("category") ?: "Other", p.str("date") ?: "", p.str("note")?.ifBlank { null })
        }.sortedByDescending { it.date }
    }
    suspend fun add(title: String, amount: Double, category: String, date: String, note: String) =
        repo.create("earnings", jsonOf("encrypted_data" to jsonOf("title" to title.trim(), "amount" to amount, "category" to category, "date" to date, "note" to note.trim()).toString()))
    suspend fun delete(e: Earning): suspend () -> Unit = repo.removeRestorable("earnings", e.id)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EarningsScreen(nav: NavController) {
    val graph = LocalGraph.current
    val undo = LocalUndo.current
    val scope = rememberCoroutineScope()
    val listLoaded by graph.earnings.earnings.collectAsState(initial = null)
    val list = listLoaded ?: emptyList()
    var adding by rememberSaveable { mutableStateOf(false) }
    var deleting by remember { mutableStateOf<Earning?>(null) }
    val month = LocalDate.now().toString().take(7)
    val year = month.take(4)

    LifeScreen(title = "Earnings", onBack = { nav.popBackStack() },
        floatingActionButton = { ExtendedFloatingActionButton(onClick = { adding = true }, icon = { Icon(Icons.Rounded.Add, null) }, text = { Text("Earning") }) },
    ) { padding ->
        LazyColumn(Modifier.padding(padding), contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Stat("This month", cedi(list.filter { it.date.startsWith(month) }.sumOf { it.amount }), LifeTheme.colors.positive, Modifier.weight(1f))
                    Stat("This year", cedi(list.filter { it.date.startsWith(year) }.sumOf { it.amount }), LifeTheme.colors.positive, Modifier.weight(1f))
                }
            }
            if (listLoaded == null) item { PlaceholderRows(4, Modifier.padding(top = 8.dp)) } else if (list.isEmpty()) item { EmptyState(Icons.Rounded.Paid, "No earnings yet", "Log freelance work, side hustles and rewards to see where your income comes from.") }
            else item {
                LifeCard(Modifier.fillMaxWidth()) {
                    Text("By source, all time", style = MaterialTheme.typography.titleSmall)
                    for ((cat, items) in list.groupBy { it.category }.toList().sortedByDescending { (_, v) -> v.sumOf { it.amount } }) Row(Modifier.fillMaxWidth().padding(top = 6.dp)) {
                        Text(cat, modifier = Modifier.weight(1f)); Text(cedi(items.sumOf { it.amount }))
                    }
                }
            }
            items(list, key = { it.id }) { e ->
                LifeCard(Modifier.fillMaxWidth(), onClick = { deleting = e }) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(e.title, style = MaterialTheme.typography.titleSmall)
                            Text(listOfNotNull(e.category, e.date, e.note).joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Text("+" + cedi(e.amount), style = MaterialTheme.typography.titleSmall, color = LifeTheme.colors.positive)
                    }
                }
            }
        }
    }
    if (adding) {
        var title by remember { mutableStateOf("") }
        var amount by remember { mutableStateOf("") }
        var cat by remember { mutableStateOf("Side Hustle") }
        var date by remember { mutableStateOf(LocalDate.now().toString()) }
        var note by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { adding = false },
            title = { Text("New earning") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(title, { title = it }, label = { Text("What for?") }, singleLine = true, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                    OutlinedTextField(amount, { amount = it }, label = { Text("Amount") }, prefix = { Text("₵") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) { for (c in EARNING_CATEGORIES) FilterChip(cat == c, { cat = c }, label = { Text(c) }) }
                    DateField(date) { date = it }
                    OutlinedTextField(note, { note = it }, label = { Text("Note (optional)") }, singleLine = true, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                    Text("This records income for your earnings history; it doesn't change account balances. Log the money arriving in Wallet too.",
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            },
            confirmButton = {
                TextButton(enabled = title.isNotBlank() && parseAmount(amount) != null, onClick = {
                    scope.launch { graph.earnings.add(title, parseAmount(amount)!!, cat, date, note); adding = false }
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { adding = false }) { Text("Cancel") } },
        )
    }
    deleting?.let { e ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text(e.title) },
            text = { Text("${cedi(e.amount)} · ${e.category} · ${e.date}") },
            confirmButton = { TextButton(onClick = { scope.launch { undo.offer("Earning deleted", graph.earnings.delete(e)) }; deleting = null }) { Text("Delete", color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text("Close") } },
        )
    }
}

// ───────────────────────── Subscriptions ─────────────────────────
// { name, amount, frequency, nextBillingDate, category }, as SubscriptionsClient stores them.

data class Subscription(val id: String, val name: String, val amount: Double, val frequency: String, val next: String) {
    val monthly get() = if (frequency == "yearly") amount / 12 else amount
}

class SubscriptionStore(private val repo: Repo) {
    val subs: Flow<List<Subscription>> = repo.observe("subscriptions").map { rows ->
        rows.mapNotNull { r ->
            val p = r.payload() ?: return@mapNotNull null
            Subscription(r.str("id") ?: return@mapNotNull null, p.str("name") ?: "", p.num("amount"), p.str("frequency") ?: "monthly", p.str("nextBillingDate") ?: "")
        }.sortedBy { it.next }
    }
    suspend fun add(name: String, amount: Double, frequency: String, next: String) =
        repo.create("subscriptions", jsonOf("encrypted_data" to jsonOf("name" to name.trim(), "amount" to amount, "frequency" to frequency, "nextBillingDate" to next, "category" to "other").toString()))
    suspend fun delete(s: Subscription): suspend () -> Unit = repo.removeRestorable("subscriptions", s.id)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SubscriptionsScreen(nav: NavController) {
    val graph = LocalGraph.current
    val undo = LocalUndo.current
    val scope = rememberCoroutineScope()
    val subsLoaded by graph.subscriptions.subs.collectAsState(initial = null)
    val subs = subsLoaded ?: emptyList()
    var adding by rememberSaveable { mutableStateOf(false) }
    var open by remember { mutableStateOf<Subscription?>(null) }
    val monthly = round2(subs.sumOf { it.monthly })
    val today = LocalDate.now().toString()

    LifeScreen(title = "Subscriptions", onBack = { nav.popBackStack() },
        floatingActionButton = { ExtendedFloatingActionButton(onClick = { adding = true }, icon = { Icon(Icons.Rounded.Add, null) }, text = { Text("Subscription") }) },
    ) { padding ->
        LazyColumn(Modifier.padding(padding), contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Stat("Per month", cedi(monthly), LifeTheme.colors.negative, Modifier.weight(1f))
                    Stat("Per year", cedi(monthly * 12), LifeTheme.colors.negative, Modifier.weight(1f))
                }
            }
            if (subsLoaded == null) item { PlaceholderRows(4, Modifier.padding(top = 8.dp)) } else if (subs.isEmpty()) item { EmptyState(Icons.Rounded.Subscriptions, "No subscriptions", "Add what renews by itself, to see what it costs you over a year.") }
            items(subs, key = { it.id }) { s ->
                LifeCard(Modifier.fillMaxWidth(), onClick = { open = s }) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(s.name, style = MaterialTheme.typography.titleSmall)
                            Text("${if (s.frequency == "yearly") "Yearly" else "Monthly"} · next ${s.next}", style = MaterialTheme.typography.bodySmall,
                                color = if (s.next.isNotEmpty() && s.next < today) LifeTheme.colors.warning else MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Text(cedi(s.amount), style = MaterialTheme.typography.titleSmall)
                    }
                }
            }
        }
    }
    if (adding) {
        var name by remember { mutableStateOf("") }
        var amount by remember { mutableStateOf("") }
        var freq by remember { mutableStateOf("monthly") }
        var next by remember { mutableStateOf(LocalDate.now().plusMonths(1).toString()) }
        AlertDialog(
            onDismissRequest = { adding = false },
            title = { Text("New subscription") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(name, { name = it }, label = { Text("Name") }, singleLine = true, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                    OutlinedTextField(amount, { amount = it }, label = { Text("Amount") }, prefix = { Text("₵") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        FilterChip(freq == "monthly", { freq = "monthly" }, label = { Text("Monthly") })
                        FilterChip(freq == "yearly", { freq = "yearly" }, label = { Text("Yearly") })
                    }
                    Text("Next billing", style = MaterialTheme.typography.labelLarge)
                    DateField(next) { next = it }
                }
            },
            confirmButton = {
                TextButton(enabled = name.isNotBlank() && parseAmount(amount) != null, onClick = {
                    scope.launch { graph.subscriptions.add(name, parseAmount(amount)!!, freq, next); adding = false }
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { adding = false }) { Text("Cancel") } },
        )
    }
    open?.let { s ->
        AlertDialog(
            onDismissRequest = { open = null },
            title = { Text(s.name) },
            text = { Text("${cedi(s.amount)} ${if (s.frequency == "yearly") "a year" else "a month"}, next on ${s.next}. That's ${cedi(s.monthly * 12)} a year.") },
            confirmButton = { TextButton(onClick = { scope.launch { undo.offer("Subscription deleted", graph.subscriptions.delete(s)) }; open = null }) { Text("Delete", color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton(onClick = { open = null }) { Text("Close") } },
        )
    }
}

// ───────────────────────── Weekly review ─────────────────────────
// The week's real numbers against last week's (lib/review.ts statsFor). The AI
// coach stays on the website until its API accepts the app's sign-in.

data class WeekStats(val from: String, val to: String, val spent: Double, val setAside: Double, val earned: Double, val top: List<Pair<String, Double>>,
                     val tasksPlanned: Int, val tasksDone: Int, val journal: Int, val moods: List<String>)

private val shortDay = DateTimeFormatter.ofPattern("d MMM")

@Composable
fun ReviewScreen(nav: NavController) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val wallet by graph.wallet.wallet.collectAsState(initial = null)
    val taskRows by graph.repo.observe("tasks").collectAsState(initial = emptyList())
    val entries by graph.journal.entries.collectAsState(initial = emptyList())
    val thisFrom = LocalDate.parse(weekKey())
    val lastFrom = thisFrom.minusWeeks(1)

    fun stats(from: LocalDate): WeekStats {
        val f = from.toString(); val t = from.plusDays(6).toString()
        val txns = (wallet?.txns ?: emptyList()).filter { it.date in f..t && it.transfer == null && it.amount > 0 }
        val spending = txns.filter { it.isSpending }
        val tasks = taskRows.filter { (it.str("date") ?: "") in f..t }.mapNotNull { r ->
            runCatching { r.payload()?.get("tasks") as? kotlinx.serialization.json.JsonArray }.getOrNull()
        }.filter { it.isNotEmpty() }
        val week = entries.filter { it.date in f..t }
        return WeekStats(
            f, t, round2(spending.sumOf { it.amount }),
            round2(txns.filter { !it.isIn && (it.effectiveKind?.id == "saving" || it.effectiveKind?.id == "investment") }.sumOf { it.amount }),
            round2(txns.filter { it.isIn && it.kind?.id != "investment_return" }.sumOf { it.amount }),
            spending.groupBy { it.source.trim().ifEmpty { "Unlabelled" } }.mapValues { (_, v) -> round2(v.sumOf { it.amount }) }.toList().sortedByDescending { it.second }.take(5),
            tasks.sumOf { it.size },
            tasks.sumOf { arr -> arr.count { (it as? kotlinx.serialization.json.JsonObject)?.str("done") == "true" } },
            week.size, week.mapNotNull { it.mood },
        )
    }
    val now = stats(thisFrom)
    val before = stats(lastFrom)
    val reviewTitle = "Weekly review — ${thisFrom.format(shortDay)}"
    val saved = entries.firstOrNull { it.title == reviewTitle }
    var reflection by rememberSaveable(saved?.id) { mutableStateOf(saved?.body ?: "") }
    var coach by remember { mutableStateOf<JsonObject?>(null) }
    var coaching by remember { mutableStateOf(false) }
    var coachError by remember { mutableStateOf<String?>(null) }

    fun statsJson(w: WeekStats) = jsonOf(
        "window" to mapOf("from" to w.from, "to" to w.to), "spent" to w.spent, "setAside" to w.setAside, "earned" to w.earned,
        "net" to round2(w.earned - w.spent), "topExpenses" to w.top.map { mapOf("label" to it.first, "total" to it.second) },
        "tasksPlanned" to w.tasksPlanned, "tasksDone" to w.tasksDone, "journalEntries" to w.journal, "moods" to w.moods,
    )

    /** The same WeeklyReview shape lib/review.ts builds, for /api/insights/review. */
    suspend fun askCoach() {
        coaching = true; coachError = null
        val w = wallet
        val debts = graph.debts.debts.first().filterNot { it.closed }
        val portfolio = graph.investments.holdings.first().sumOf { it.perf.marketValue }
        val goals = graph.goals.goals.first().filterNot { it.achieved }
        val elapsed = (java.time.temporal.ChronoUnit.DAYS.between(thisFrom, LocalDate.now()).toInt() + 1).coerceIn(1, 7)
        val lastReflection = entries.firstOrNull { it.title == "Weekly review — ${lastFrom.format(shortDay)}" }
        val payload = jsonOf("review" to jsonOf(
            "thisWeek" to statsJson(now), "lastWeek" to statsJson(before), "daysElapsed" to elapsed, "weekComplete" to (elapsed >= 7),
            "deltas" to mapOf("spent" to round2(now.spent - before.spent), "earned" to round2(now.earned - before.earned),
                "journalEntries" to (now.journal - before.journal)),
            "balances" to (w?.balances ?: emptyMap<String, Double>()), "liquidTotal" to round2((w?.spendable ?: 0.0) + (w?.saved ?: 0.0)),
            "portfolioValue" to round2(portfolio),
            "debts" to mapOf("owed" to round2(debts.filter { it.iOwe }.sumOf { it.remaining }), "lent" to round2(debts.filterNot { it.iOwe }.sumOf { it.remaining })),
            "goals" to goals.map { mapOf("title" to it.title, "deadline" to it.deadline, "selfReportedProgressPct" to 0) },
            "goalsMet" to emptyList<String>(),
            "previousReflection" to lastReflection?.let { mapOf("date" to it.date, "body" to it.body) },
        ))
        runCatching { graph.ai.post("/api/insights/review", payload)["review"] as? JsonObject }
            .onSuccess { coach = it ?: run { coachError = "The coach returned nothing. Try again."; null } }
            .onFailure { coachError = it.message }
        coaching = false
    }

    LifeScreen(title = "Weekly review", onBack = { nav.popBackStack() }) { padding ->
        LazyColumn(Modifier.padding(padding), contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 32.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item { Text("${thisFrom.format(shortDay)} – ${thisFrom.plusDays(6).format(shortDay)}, against the week before", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            item {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Stat("Spent", cedi(now.spent), LifeTheme.colors.negative, Modifier.weight(1f))
                    Stat("Earned", cedi(now.earned), LifeTheme.colors.positive, Modifier.weight(1f))
                }
            }
            item {
                LifeCard(Modifier.fillMaxWidth()) {
                    Compare("Spending", cedi(now.spent), cedi(before.spent), now.spent <= before.spent)
                    Compare("Set aside", cedi(now.setAside), cedi(before.setAside), now.setAside >= before.setAside)
                    Compare("Earned", cedi(now.earned), cedi(before.earned), now.earned >= before.earned)
                    Compare("Tasks done", "${now.tasksDone}/${now.tasksPlanned}", "${before.tasksDone}/${before.tasksPlanned}", now.tasksDone >= before.tasksDone)
                    Compare("Journal entries", "${now.journal}", "${before.journal}", now.journal >= before.journal)
                }
            }
            if (now.top.isNotEmpty()) item {
                LifeCard(Modifier.fillMaxWidth()) {
                    Text("Where the money went", style = MaterialTheme.typography.titleSmall)
                    for ((label, total) in now.top) Row(Modifier.fillMaxWidth().padding(top = 6.dp)) { Text(label, modifier = Modifier.weight(1f)); Text(cedi(total)) }
                }
            }
            if (now.moods.isNotEmpty()) item {
                Text("Moods: " + now.moods.mapNotNull { moodLabel(it)?.take(2) }.joinToString(" "), style = MaterialTheme.typography.bodyLarge)
            }
            item { SectionHeader("Coach") }
            item {
                LifeCard(Modifier.fillMaxWidth()) {
                    val c = coach
                    if (c == null) {
                        Text("Let the AI read this week's numbers and point out what's working, what's dragging, and one thing to focus on.",
                            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        if (coachError != null) Text(coachError!!, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 6.dp))
                        Spacer(Modifier.height(8.dp))
                        Button(enabled = !coaching, onClick = { scope.launch { askCoach() } }) { Text(if (coaching) "Reading your week…" else "Ask the coach") }
                    } else {
                        c.str("headline")?.let { Text(it, style = MaterialTheme.typography.titleMedium) }
                        fun list(key: String, a: String, b: String) = (c[key] as? kotlinx.serialization.json.JsonArray)?.mapNotNull { it as? JsonObject }?.map { (it.str(a) ?: "") to (it.str(b) ?: "") } ?: emptyList()
                        for ((label, key, a, b) in listOf(listOf("Wins", "wins", "title", "evidence"), listOf("Dragging", "drags", "title", "evidence"), listOf("Focus next week", "focus", "commitment", "why"))) {
                            val items = list(key, a, b)
                            if (items.isEmpty()) continue
                            Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 10.dp))
                            for ((t, e) in items) {
                                Text("• $t", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 4.dp))
                                if (e.isNotBlank()) Text(e, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        c.str("question")?.let { q ->
                            Text(q, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(top = 12.dp))
                            TextButton(onClick = { if (reflection.isBlank()) reflection = q + "\n\n" }) { Text("Answer it in your reflection") }
                        }
                    }
                }
            }
            item { SectionHeader("Your reflection") }
            item {
                OutlinedTextField(reflection, { reflection = it }, placeholder = { Text("What went well, what dragged, and the one thing you'll do differently next week.") },
                    minLines = 4, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                Spacer(Modifier.height(8.dp))
                Button(enabled = reflection.isNotBlank() && reflection.trim() != saved?.body, onClick = {
                    scope.launch { graph.journal.save(saved, saved?.date ?: LocalDate.now().toString(), reviewTitle, reflection, saved?.mood ?: "neutral") }
                }, modifier = Modifier.fillMaxWidth()) { Text(if (saved == null) "Save to journal" else "Update") }
            }
        }
    }
}

@Composable
private fun Compare(label: String, now: String, before: String, better: Boolean) {
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(label, modifier = Modifier.weight(1f))
        Text(before, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text("  →  ", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(now, style = MaterialTheme.typography.titleSmall, color = if (better) LifeTheme.colors.positive else LifeTheme.colors.warning)
    }
}
