package com.elvisnkrumah.lifeos.feature.goals

import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.foundation.text.KeyboardOptions
import com.elvisnkrumah.lifeos.core.ui.LocalUndo
import com.elvisnkrumah.lifeos.core.ui.PlaceholderRows
import com.elvisnkrumah.lifeos.ui.backUnlessTab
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.EmojiEvents
import androidx.compose.material.icons.rounded.Flag
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.payload
import com.elvisnkrumah.lifeos.core.data.str
import com.elvisnkrumah.lifeos.core.ui.EmptyState
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.SectionHeader
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.ui.LocalGraph
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters

/**
 * Goals and the one move each needs this week — a port of src/lib/goals.ts.
 * The weekly move is set here, ticked off in the Planner, and archived into
 * `weeklyHistory` when the week rolls over; momentum is read from that history.
 */

enum class GoalType(val id: String, val label: String) {
    Weekly("weekly", "This week"), Monthly("monthly", "This month"), Quarterly("quarterly", "This quarter"), Yearly("yearly", "This year");
    companion object { fun of(id: String?) = entries.firstOrNull { it.id == id } ?: Monthly }
}

data class Move(val week: String, val text: String, val done: Boolean)

data class Goal(
    val id: String, val title: String, val type: GoalType, val deadline: String?,
    val weekly: Move?, val history: List<Move>, val achievedAt: String?, val raw: JsonObject,
) { val achieved get() = achievedAt != null }

/** ISO date of the Monday that owns [d]. Weeks run Monday to Sunday. */
fun weekKey(d: LocalDate = LocalDate.now()): String = d.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY)).toString()

private fun JsonElement?.move(): Move? = (this as? JsonObject)?.let { o ->
    Move(o.str("week") ?: return null, o.str("text") ?: "", o.str("done") == "true")
}
private fun Move.json() = jsonOf("week" to week, "text" to text, "done" to done)

data class Momentum(val moved: Int, val window: Int, val weeksSinceMove: Int?, val hasMove: Boolean, val doneThisWeek: Boolean) {
    /** Short read on whether the goal is actually moving (momentumLabel on the web). */
    fun label(): Pair<String, String> = when {
        doneThisWeek -> "Moved this week · $moved/$window recent weeks" to "good"
        hasMove -> "Move set for this week · $moved/$window recent weeks" to "warn"
        weeksSinceMove == null -> "Never moved — no week has been finished yet" to "bad"
        weeksSinceMove >= 3 -> "Stalled $weeksSinceMove weeks" to "bad"
        else -> "No move set for this week · last moved ${weeksSinceMove}w ago" to "idle"
    }
}

fun momentum(g: Goal, current: String = weekKey(), window: Int = 4): Momentum {
    val all = (g.history + listOfNotNull(g.weekly)).sortedBy { it.week }
    val cur = LocalDate.parse(current)
    val recent = (window - 1 downTo 0).map { cur.minusWeeks(it.toLong()).toString() }
    val moved = recent.count { k -> all.any { it.week == k && it.done } }
    val lastDone = all.lastOrNull { it.done }
    val since = lastDone?.let { (ChronoUnit.DAYS.between(LocalDate.parse(it.week), cur) / 7).toInt() }
    val hasMove = g.weekly?.let { it.week == current && it.text.isNotBlank() } == true
    return Momentum(moved, window, since, hasMove, g.weekly?.let { it.week == current && it.done } == true)
}

class GoalStore(private val repo: Repo) {
    val goals: Flow<List<Goal>> = repo.observe("goals").map { rows ->
        rows.mapNotNull { r ->
            val p = r.payload() ?: return@mapNotNull null
            val history = runCatching { p["weeklyHistory"]?.jsonArray?.mapNotNull { it.move() } }.getOrNull() ?: emptyList()
            var weekly = p["weekly"].move()
            var hist = history
            // A move from a past week belongs in history (normalizeGoal); show it that way.
            if (weekly != null && weekly.week != weekKey()) {
                if (hist.none { it.week == weekly!!.week }) hist = hist + weekly
                weekly = null
            }
            Goal(r.str("id") ?: return@mapNotNull null, p.str("title") ?: "Goal", GoalType.of(p.str("type")), p.str("deadline"), weekly, hist, p.str("achievedAt"), p)
        }.sortedBy { it.title.lowercase() }
    }

    private suspend fun write(g: Goal, weekly: Move?, history: List<Move>, extra: Map<String, JsonElement> = emptyMap()) {
        val p = JsonObject(g.raw + mapOf(
            "weekly" to (weekly?.json() ?: JsonNull),
            "weeklyHistory" to JsonArray(history.takeLast(26).map { it.json() }),
        ) + extra)
        repo.update("goals", g.id, jsonOf("encrypted_data" to p.toString()))
    }

    suspend fun setMove(g: Goal, text: String) =
        write(g, if (text.isBlank()) null else Move(weekKey(), text.trim(), g.weekly?.done ?: false), g.history)

    suspend fun toggleMove(g: Goal) {
        val w = g.weekly ?: return
        write(g, w.copy(done = !w.done), g.history)
    }

    /** Mark met: the week's move goes into history first, so it still counts. */
    suspend fun achieve(g: Goal) {
        val hist = if (g.weekly != null && g.history.none { it.week == g.weekly.week }) g.history + g.weekly else g.history
        write(g, null, hist, mapOf("achievedAt" to JsonPrimitive(LocalDate.now().toString())))
    }

    suspend fun reopen(g: Goal) = write(g, g.weekly, g.history, mapOf("achievedAt" to JsonNull))

    suspend fun save(existing: Goal?, title: String, type: GoalType, deadline: String?) {
        if (existing == null) {
            val p = jsonOf("title" to title.trim(), "type" to type.id, "progress" to 0, "status" to "on_track", "deadline" to deadline?.ifBlank { null })
            repo.create("goals", jsonOf("encrypted_data" to p.toString()))
        } else {
            val p = JsonObject(existing.raw + jsonOf("title" to title.trim(), "type" to type.id, "deadline" to deadline?.ifBlank { null }))
            repo.update("goals", existing.id, jsonOf("encrypted_data" to p.toString()))
        }
    }

    suspend fun delete(g: Goal): suspend () -> Unit = repo.removeRestorable("goals", g.id)
}

@Composable
private fun toneColor(tone: String): Color = when (tone) {
    "good" -> LifeTheme.colors.positive
    "warn" -> LifeTheme.colors.warning
    "bad" -> LifeTheme.colors.negative
    else -> MaterialTheme.colorScheme.onSurfaceVariant
}

/** This week's goal moves, pinned above the day's tasks in the Planner. */
@Composable
fun WeeklyMoves(modifier: Modifier = Modifier) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val goals by graph.goals.goals.collectAsState(initial = emptyList())
    val moves = goals.filter { !it.achieved && it.weekly != null }
    if (moves.isEmpty()) return
    LifeCard(modifier.fillMaxWidth()) {
        Text("This week's moves", style = MaterialTheme.typography.titleSmall)
        for (g in moves) Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(g.weekly!!.done, { haptics.performHapticFeedback(HapticFeedbackType.ToggleOn); scope.launch { graph.goals.toggleMove(g) } })
            Column {
                Text(g.weekly.text, textDecoration = if (g.weekly.done) TextDecoration.LineThrough else null)
                Text(g.title, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
fun GoalsScreen(nav: NavController) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val goalsLoaded by graph.goals.goals.collectAsState(initial = null)
    val goals = goalsLoaded ?: emptyList()
    var editing by remember { mutableStateOf<Goal?>(null) }
    var adding by remember { mutableStateOf(false) }
    var moveFor by remember { mutableStateOf<Goal?>(null) }
    val active = goals.filterNot { it.achieved }
    val met = goals.filter { it.achieved }

    LifeScreen(
        title = "Goals",
        onBack = backUnlessTab(nav, "goals"),
        floatingActionButton = { ExtendedFloatingActionButton(onClick = { adding = true }, icon = { Icon(Icons.Rounded.Add, null) }, text = { Text("Goal") }) },
    ) { padding ->
        LazyColumn(Modifier.padding(padding), contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (goalsLoaded == null) item { PlaceholderRows(4, Modifier.padding(top = 8.dp)) } else if (goals.isEmpty()) item { EmptyState(Icons.Rounded.Flag, "No goals yet", "Name what you're building toward, then the one move that gets it closer this week.") }
            for (type in GoalType.entries) {
                val list = active.filter { it.type == type }
                if (list.isEmpty()) continue
                item(key = "h-${type.id}") { SectionHeader(type.label) }
                items(list, key = { it.id }) { g ->
                    val (text, tone) = momentum(g).label()
                    LifeCard(Modifier.animateItem().fillMaxWidth(), onClick = { editing = g }) {
                        Text(g.title, style = MaterialTheme.typography.titleMedium)
                        Text(text, style = MaterialTheme.typography.labelMedium, color = toneColor(tone))
                        g.deadline?.let { Text("By $it", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        Spacer(Modifier.height(8.dp))
                        if (g.weekly != null) Row(verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(g.weekly.done, { scope.launch { graph.goals.toggleMove(g) } })
                            Text(g.weekly.text, modifier = Modifier.weight(1f), textDecoration = if (g.weekly.done) TextDecoration.LineThrough else null)
                            TextButton(onClick = { moveFor = g }) { Text("Change") }
                        } else TextButton(onClick = { moveFor = g }) { Text("Set this week's move") }
                    }
                }
            }
            if (met.isNotEmpty()) {
                item { SectionHeader("Met") }
                items(met, key = { it.id }) { g ->
                    LifeCard(Modifier.fillMaxWidth(), onClick = { editing = g }) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Rounded.EmojiEvents, null, tint = LifeTheme.colors.gold); Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(g.title, style = MaterialTheme.typography.titleSmall)
                                Text("Met ${g.achievedAt}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
        }
    }

    moveFor?.let { g ->
        var text by remember(g.id) { mutableStateOf(g.weekly?.text ?: "") }
        AlertDialog(
            onDismissRequest = { moveFor = null },
            title = { Text("This week's move") },
            text = { OutlinedTextField(text, { text = it }, label = { Text("One thing that moves \"${g.title}\"") }, minLines = 2, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)) },
            confirmButton = { TextButton(onClick = { scope.launch { graph.goals.setMove(g, text) }; moveFor = null }) { Text("Save") } },
            dismissButton = { TextButton(onClick = { moveFor = null }) { Text("Cancel") } },
        )
    }
    if (adding) GoalDialog(null) { adding = false }
    editing?.let { g -> GoalDialog(g) { editing = null } }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun GoalDialog(existing: Goal?, onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    var title by remember { mutableStateOf(existing?.title ?: "") }
    var type by remember { mutableStateOf(existing?.type ?: GoalType.Monthly) }
    var deadline by remember { mutableStateOf(existing?.deadline ?: "") }
    val undo = LocalUndo.current
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (existing == null) "New goal" else "Edit goal") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(title, { title = it }, label = { Text("Goal") }, singleLine = true, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (t in GoalType.entries) FilterChip(type == t, { type = t }, label = { Text(t.label) })
                }
                OutlinedTextField(deadline, { deadline = it.take(10) }, label = { Text("Deadline (YYYY-MM-DD, optional)") }, singleLine = true)
                if (existing != null) Row {
                    if (existing.achieved) TextButton(onClick = { scope.launch { graph.goals.reopen(existing); onDismiss() } }) { Text("Reopen") }
                    else TextButton(onClick = { scope.launch { graph.goals.achieve(existing); onDismiss() } }) { Text("Mark as met") }
                    TextButton(onClick = { scope.launch { val restore = graph.goals.delete(existing); onDismiss(); undo.offer("Goal deleted", restore) } }) { Text("Delete", color = MaterialTheme.colorScheme.error) }
                }
            }
        },
        confirmButton = {
            TextButton(enabled = title.isNotBlank(), onClick = {
                val d = deadline.trim().takeIf { Regex("""\d{4}-\d{2}-\d{2}""").matches(it) }
                scope.launch { graph.goals.save(existing, title, type, d); onDismiss() }
            }) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
