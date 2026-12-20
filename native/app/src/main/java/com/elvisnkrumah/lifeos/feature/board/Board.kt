package com.elvisnkrumah.lifeos.feature.board

import androidx.compose.ui.text.input.KeyboardCapitalization
import com.elvisnkrumah.lifeos.core.ui.LocalUndo
import com.elvisnkrumah.lifeos.core.ui.PlaceholderRows
import com.elvisnkrumah.lifeos.ui.backUnlessTab
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.CalendarToday
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.ViewKanban
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.PrimaryScrollableTabRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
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
import com.elvisnkrumah.lifeos.feature.wallet.DateField
import com.elvisnkrumah.lifeos.ui.LocalGraph
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.LocalDate

/**
 * The board (`board_cards`): status and position in their own columns, the
 * rest in the JSON payload, as lib/board/api.ts writes them. On a phone each
 * column is a page you swipe between; a card moves column from its sheet.
 */

enum class Column(val id: String, val title: String, val color: Color) {
    Backlog("backlog", "Backlog", Color(0xFF8E8E93)), Todo("todo", "To Do", Color(0xFFFF9500)),
    InProgress("in_progress", "In Progress", Color(0xFF0A84FF)), Done("done", "Done", Color(0xFF34C759));
    companion object { fun of(id: String?) = entries.firstOrNull { it.id == id } ?: Backlog }
}

enum class Priority(val id: String, val label: String, val color: Color) {
    Low("low", "Low", Color(0xFF8E8E93)), Medium("medium", "Medium", Color(0xFF0A84FF)),
    High("high", "High", Color(0xFFFF9500)), Urgent("urgent", "Urgent", Color(0xFFFF3B30));
    companion object { fun of(id: String?) = entries.firstOrNull { it.id == id } ?: Medium }
}

data class Card(
    val id: String, val column: Column, val position: Int, val title: String, val notes: String?, val priority: Priority,
    val due: String?, val scheduledDate: String?, val scheduledStart: String?, val important: Boolean, val urgent: Boolean, val raw: JsonObject,
)

class BoardStore(private val repo: Repo) {
    val cards: Flow<List<Card>> = repo.observe("board_cards").map { rows ->
        rows.mapNotNull { r ->
            val p = r.payload() ?: JsonObject(mapOf("title" to JsonPrimitive("[corrupt card]")))
            Card(
                r.str("id") ?: return@mapNotNull null, Column.of(r.str("status")), r.num("position").toInt(),
                p.str("title") ?: "", p.str("notes"), Priority.of(p.str("priority")), p.str("due_date"),
                p.str("scheduled_date"), p.str("scheduled_start"), p.str("important") == "true", p.str("urgent") == "true", p,
            )
        }.sortedBy { it.position }
    }

    suspend fun save(
        existing: Card?, column: Column, title: String, notes: String, priority: Priority, due: String?,
        scheduledDate: String?, scheduledStart: String?, important: Boolean, urgent: Boolean, nextPosition: Int,
    ) {
        val fields = mapOf(
            "title" to JsonPrimitive(title.trim()), "notes" to (notes.trim().ifEmpty { null }?.let { JsonPrimitive(it) } ?: JsonNull),
            "priority" to JsonPrimitive(priority.id), "due_date" to (due?.let { JsonPrimitive(it) } ?: JsonNull),
            "scheduled_date" to (scheduledDate?.let { JsonPrimitive(it) } ?: JsonNull), "scheduled_start" to (scheduledStart?.let { JsonPrimitive(it) } ?: JsonNull),
            "important" to JsonPrimitive(important), "urgent" to JsonPrimitive(urgent),
        )
        // Moving into Done stamps when; moving out clears it, as the web's completed_at.
        val completed = when {
            column == Column.Done && existing?.column != Column.Done -> JsonPrimitive(Instant.now().toString())
            column != Column.Done -> JsonNull
            else -> existing?.raw?.get("completed_at") ?: JsonNull
        }
        if (existing == null) {
            val p = JsonObject(mapOf("recurrence" to JsonPrimitive("none")) + fields + ("completed_at" to completed))
            repo.create("board_cards", jsonOf("status" to column.id, "position" to nextPosition, "encrypted_data" to p.toString()))
        } else {
            val p = JsonObject(existing.raw + fields + ("completed_at" to completed))
            val patch = buildMap<String, Any?> {
                put("encrypted_data", p.toString())
                if (column != existing.column) { put("status", column.id); put("position", nextPosition) }
            }
            repo.update("board_cards", existing.id, jsonOf(*patch.toList().toTypedArray()))
        }
    }

    suspend fun move(card: Card, to: Column, position: Int) {
        val p = JsonObject(card.raw + ("completed_at" to if (to == Column.Done) JsonPrimitive(Instant.now().toString()) else JsonNull))
        repo.update("board_cards", card.id, jsonOf("status" to to.id, "position" to position, "encrypted_data" to p.toString()))
    }

    suspend fun delete(card: Card): suspend () -> Unit = repo.removeRestorable("board_cards", card.id)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BoardScreen(nav: NavController) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val cardsLoaded by graph.board.cards.collectAsState(initial = null)
    val cards = cardsLoaded ?: emptyList()
    val pager = rememberPagerState(initialPage = 1) { Column.entries.size }
    var editing by remember { mutableStateOf<Card?>(null) }
    var adding by remember { mutableStateOf(false) }
    val nextPos = (cards.maxOfOrNull { it.position } ?: 0) + 1

    LifeScreen(
        title = "Board",
        onBack = backUnlessTab(nav, "board"),
        floatingActionButton = { ExtendedFloatingActionButton(onClick = { adding = true }, icon = { Icon(Icons.Rounded.Add, null) }, text = { Text("Card") }) },
    ) { padding ->
        androidx.compose.foundation.layout.Column(Modifier.padding(padding).fillMaxSize()) {
            PrimaryScrollableTabRow(selectedTabIndex = pager.currentPage, containerColor = MaterialTheme.colorScheme.background, edgePadding = 16.dp) {
                Column.entries.forEachIndexed { i, c ->
                    Tab(selected = pager.currentPage == i, onClick = { scope.launch { pager.animateScrollToPage(i) } },
                        text = { Text("${c.title} · ${cards.count { it.column == c }}") })
                }
            }
            HorizontalPager(pager, Modifier.fillMaxSize()) { page ->
                val col = Column.entries[page]
                val list = cards.filter { it.column == col }
                LazyColumn(contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxSize()) {
                    if (cardsLoaded == null) item { PlaceholderRows(3, Modifier.padding(top = 8.dp)) } else if (list.isEmpty()) item { EmptyState(Icons.Rounded.ViewKanban, "Nothing in ${col.title}", "Add a card, or move one here from its sheet.") }
                    items(list, key = { it.id }) { c -> Box(Modifier.animateItem()) { CardRow(c) { editing = c } } }
                }
            }
        }
    }
    if (adding) CardSheet(null, Column.entries[pager.currentPage], nextPos) { adding = false }
    editing?.let { c -> CardSheet(c, c.column, nextPos) { editing = null } }
}

@Composable
private fun CardRow(c: Card, onClick: () -> Unit) {
    LifeCard(Modifier.fillMaxWidth(), onClick = onClick) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(4.dp).height(36.dp).clip(RoundedCornerShape(2.dp)).background(c.priority.color))
            Spacer(Modifier.width(12.dp))
            androidx.compose.foundation.layout.Column(Modifier.weight(1f)) {
                Text(c.title.ifBlank { "Untitled" }, style = MaterialTheme.typography.titleSmall, maxLines = 2, overflow = TextOverflow.Ellipsis)
                val meta = listOfNotNull(
                    c.due?.let { "Due ${it.drop(5)}" },
                    c.scheduledStart?.let { "At $it" + (c.scheduledDate?.let { d -> " · ${d.drop(5)}" } ?: "") },
                    c.priority.label.takeIf { c.priority != Priority.Medium },
                )
                if (meta.isNotEmpty()) Text(meta.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun CardSheet(existing: Card?, startColumn: Column, nextPos: Int, onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val undo = LocalUndo.current
    var title by remember { mutableStateOf(existing?.title ?: "") }
    var notes by remember { mutableStateOf(existing?.notes ?: "") }
    var column by remember { mutableStateOf(existing?.column ?: startColumn) }
    var priority by remember { mutableStateOf(existing?.priority ?: Priority.Medium) }
    var due by remember { mutableStateOf(existing?.due) }
    var schedDate by remember { mutableStateOf(existing?.scheduledDate) }
    var schedStart by remember { mutableStateOf(existing?.scheduledStart ?: "") }
    var important by remember { mutableStateOf(existing?.important ?: false) }
    var urgent by remember { mutableStateOf(existing?.urgent ?: false) }
    var error by remember { mutableStateOf<String?>(null) }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet) {
        androidx.compose.foundation.layout.Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(if (existing == null) "New card" else "Card", style = MaterialTheme.typography.titleLarge)
            OutlinedTextField(title, { title = it }, label = { Text("Title") }, singleLine = true, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
            OutlinedTextField(notes, { notes = it }, label = { Text("Notes") }, minLines = 2, modifier = Modifier.fillMaxWidth(), keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
            Text("Column", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (c in Column.entries) FilterChip(column == c, { column = c }, label = { Text(c.title) })
            }
            Text("Priority", style = MaterialTheme.typography.labelLarge)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for (p in Priority.entries) FilterChip(priority == p, { priority = p }, label = { Text(p.label) })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Important", modifier = Modifier.weight(1f)); Switch(important, { important = it })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Urgent", modifier = Modifier.weight(1f)); Switch(urgent, { urgent = it })
            }
            if (due == null) OutlinedButton(onClick = { due = LocalDate.now().toString() }) { Icon(Icons.Rounded.CalendarToday, null); Spacer(Modifier.width(8.dp)); Text("Add a due date") }
            else Row(verticalAlignment = Alignment.CenterVertically) {
                androidx.compose.foundation.layout.Column(Modifier.weight(1f)) { DateField(due!!) { due = it } }
                androidx.compose.material3.TextButton(onClick = { due = null }) { Text("Clear") }
            }
            if (schedDate == null) OutlinedButton(onClick = { schedDate = LocalDate.now().toString() }) { Icon(Icons.Rounded.Schedule, null); Spacer(Modifier.width(8.dp)); Text("Schedule a time block") }
            else {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    androidx.compose.foundation.layout.Column(Modifier.weight(1f)) { DateField(schedDate!!) { schedDate = it } }
                    androidx.compose.material3.TextButton(onClick = { schedDate = null; schedStart = "" }) { Text("Clear") }
                }
                OutlinedTextField(schedStart, { schedStart = it.take(5) }, label = { Text("Start (HH:MM, 24h)") }, singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
            }
            if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
            Button(onClick = {
                if (title.isBlank()) { error = "Give the card a title."; return@Button }
                val start = schedStart.trim().ifEmpty { null }
                if (start != null && !Regex("""([01]\d|2[0-3]):[0-5]\d""").matches(start)) { error = "Write the time as HH:MM, e.g. 14:30."; return@Button }
                scope.launch {
                    graph.board.save(existing, column, title, notes, priority, due, schedDate, start, important, urgent, nextPos)
                    if (column == Column.Done && existing?.column != Column.Done) haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                    sheet.hide(); onDismiss()
                }
            }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("Save") }
            if (existing != null) OutlinedButton(onClick = { scope.launch { val restore = graph.board.delete(existing); sheet.hide(); onDismiss(); undo.offer("Card deleted", restore) } }, modifier = Modifier.fillMaxWidth()) {
                Text("Delete card", color = MaterialTheme.colorScheme.error)
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}
