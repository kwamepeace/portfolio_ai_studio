package com.elvisnkrumah.lifeos.feature.journal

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
import androidx.compose.material.icons.rounded.Book
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.data.jsonOf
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
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/** Journal entries ({ title, body, mood } per row, dated), as JournalClient writes them. */
data class Entry(val id: String, val date: String, val title: String?, val body: String, val mood: String?)

val MOODS = listOf("great" to "😄 Great", "good" to "🙂 Good", "neutral" to "😐 Neutral", "bad" to "😔 Bad", "terrible" to "😞 Terrible")
fun moodLabel(key: String?) = MOODS.firstOrNull { it.first == key }?.second

class JournalStore(private val repo: Repo) {
    val entries: Flow<List<Entry>> = repo.observe("journal").map { rows ->
        rows.mapNotNull { r ->
            val p = r.payload() ?: return@mapNotNull null
            Entry(r.str("id") ?: return@mapNotNull null, r.str("date") ?: "", p.str("title")?.ifBlank { null }, p.str("body") ?: "", p.str("mood"))
        }.sortedWith(compareByDescending<Entry> { it.date }.thenByDescending { it.id })
    }

    suspend fun save(existing: Entry?, date: String, title: String, body: String, mood: String) {
        val plain = jsonOf("title" to title.trim(), "body" to body.trim(), "mood" to mood).toString()
        if (existing == null) repo.create("journal", jsonOf("date" to date, "encrypted_data" to plain))
        else repo.update("journal", existing.id, jsonOf("date" to date, "encrypted_data" to plain))
    }

    suspend fun delete(e: Entry): suspend () -> Unit = repo.removeRestorable("journal", e.id)
}

private val dateLabel = DateTimeFormatter.ofPattern("EEEE, d MMMM yyyy")

@Composable
fun JournalScreen(nav: NavController) {
    val graph = LocalGraph.current
    val entriesLoaded by graph.journal.entries.collectAsState(initial = null)
    val entries = entriesLoaded ?: emptyList()
    var editing by remember { mutableStateOf<Entry?>(null) }
    var writing by rememberSaveable { mutableStateOf(false) }
    var reading by remember { mutableStateOf<Entry?>(null) }

    LifeScreen(
        title = "Journal",
        onBack = backUnlessTab(nav, "journal"),
        floatingActionButton = { ExtendedFloatingActionButton(onClick = { editing = null; writing = true }, icon = { Icon(Icons.Rounded.Edit, null) }, text = { Text("Write") }) },
    ) { padding ->
        LazyColumn(Modifier.padding(padding), contentPadding = PaddingValues(16.dp, 0.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (entriesLoaded == null) item { PlaceholderRows(4, Modifier.padding(top = 8.dp)) } else if (entries.isEmpty()) item { EmptyState(Icons.Rounded.Book, "Nothing written yet", "A few honest lines a day add up to a record of how God has led you.") }
            items(entries, key = { it.id }) { e ->
                LifeCard(Modifier.animateItem().fillMaxWidth(), onClick = { reading = e }) {
                    Row {
                        Text(moodLabel(e.mood)?.take(2) ?: "📝", style = MaterialTheme.typography.titleLarge)
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(e.title ?: runCatching { LocalDate.parse(e.date).format(dateLabel) }.getOrDefault(e.date), style = MaterialTheme.typography.titleSmall)
                            if (e.title != null) Text(runCatching { LocalDate.parse(e.date).format(dateLabel) }.getOrDefault(e.date), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(e.body, style = MaterialTheme.typography.bodyMedium, maxLines = 3, overflow = TextOverflow.Ellipsis, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }
    reading?.let { e ->
        AlertDialog(
            onDismissRequest = { reading = null },
            title = { Text(e.title ?: runCatching { LocalDate.parse(e.date).format(dateLabel) }.getOrDefault(e.date)) },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    Text(listOfNotNull(runCatching { LocalDate.parse(e.date).format(dateLabel) }.getOrNull(), moodLabel(e.mood)).joinToString(" · "),
                        style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(10.dp))
                    androidx.compose.foundation.text.selection.SelectionContainer { Text(e.body, style = MaterialTheme.typography.bodyLarge) }
                }
            },
            confirmButton = { TextButton(onClick = { editing = e; reading = null; writing = true }) { Text("Edit") } },
            dismissButton = { TextButton(onClick = { reading = null }) { Text("Close") } },
        )
    }
    if (writing) EntrySheet(editing) { writing = false; editing = null }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun EntrySheet(existing: Entry?, onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var date by rememberSaveable { mutableStateOf(existing?.date?.ifEmpty { null } ?: LocalDate.now().toString()) }
    var title by rememberSaveable { mutableStateOf(existing?.title ?: "") }
    var body by rememberSaveable { mutableStateOf(existing?.body ?: "") }
    var mood by rememberSaveable { mutableStateOf(existing?.mood ?: "neutral") }
    val undo = LocalUndo.current

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = sheet) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).imePadding().navigationBarsPadding().padding(horizontal = 20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(if (existing == null) "New entry" else "Edit entry", style = MaterialTheme.typography.titleLarge)
            DateField(date) { date = it }
            OutlinedTextField(title, { title = it }, label = { Text("Title (optional)") }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
            OutlinedTextField(body, { body = it }, label = { Text("What's on your heart?") }, minLines = 6, modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                for ((k, label) in MOODS) FilterChip(mood == k, { mood = k }, label = { Text(label) })
            }
            Button(enabled = body.isNotBlank(), onClick = {
                scope.launch { graph.journal.save(existing, date, title, body, mood); sheet.hide(); onDismiss() }
            }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("Save") }
            if (existing != null) OutlinedButton(onClick = {
                scope.launch { val restore = graph.journal.delete(existing); sheet.hide(); onDismiss(); undo.offer("Entry deleted", restore) }
            }, modifier = Modifier.fillMaxWidth()) {
                Text("Delete entry", color = MaterialTheme.colorScheme.error)
            }
            Spacer(Modifier.height(12.dp))
        }
    }
}
