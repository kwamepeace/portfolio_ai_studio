package com.elvisnkrumah.lifeos.feature.faith

import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.foundation.text.KeyboardOptions
import com.elvisnkrumah.lifeos.core.ui.rememberToday
import com.elvisnkrumah.lifeos.ui.backUnlessTab
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.AutoStories
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.LocalFireDepartment
import androidx.compose.material.icons.rounded.Lightbulb
import androidx.compose.material.icons.rounded.RadioButtonUnchecked
import androidx.compose.material.icons.rounded.TaskAlt
import androidx.compose.material.icons.rounded.VolunteerActivism
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.ui.EmptyState
import com.elvisnkrumah.lifeos.core.ui.IconTile
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.SectionHeader
import com.elvisnkrumah.lifeos.core.ui.SegmentedSwitch
import com.elvisnkrumah.lifeos.core.ui.StatusBadge
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.core.ui.theme.Scripture
import com.elvisnkrumah.lifeos.ui.BibleRoute
import com.elvisnkrumah.lifeos.ui.LocalGraph
import kotlinx.coroutines.launch
import java.time.LocalDate

private val EMPTY_FAITH = Faith(FaithSettings(null, "kjv", "year", LocalDate.now().toString(), 0.1, DEFAULT_HABITS, kotlinx.serialization.json.JsonObject(emptyMap())), emptyMap(), emptyList())

@Composable
fun rememberFaith(): Faith {
    val graph = LocalGraph.current
    return graph.faith.faith.collectAsState(initial = EMPTY_FAITH).value
}

/** The reader's translation, from the faith settings row; KJV until one is chosen (as lib/faith/store.ts). */
@Composable
fun rememberTranslation(): String = rememberFaith().settings.translation

@Composable
fun DailyWordCard(modifier: Modifier = Modifier, onClick: (() -> Unit)? = null) {
    val graph = LocalGraph.current
    val context = LocalContext.current
    val translation = rememberTranslation()
    val word = remember { graph.dailyWords.forDate() }
    val text by produceState("", translation) { value = Bible.passage(context, translation, word.ref).joinToString(" ") { it.second } }
    val ref by produceState("", word) { value = Bible.format(context, word.ref) }

    LifeCard(
        modifier = modifier.fillMaxWidth(),
        onClick = onClick,
        containerColor = LifeTheme.colors.warmSurface,
        borderColor = LifeTheme.colors.warmBorder,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconTile(Icons.Rounded.AutoStories, LifeTheme.colors.gold, size = 34)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text("DAILY WORD", style = MaterialTheme.typography.labelSmall, color = LifeTheme.colors.gold)
                Text(word.theme, style = MaterialTheme.typography.titleMedium)
            }
            StatusBadge(translation.uppercase(), LifeTheme.colors.gold)
        }
        Spacer(Modifier.height(12.dp))
        SelectionContainer {
            Text(
                text,
                fontFamily = Scripture,
                fontSize = 18.sp,
                lineHeight = 29.sp,
                maxLines = if (onClick != null) 5 else Int.MAX_VALUE,
            )
        }
        Spacer(Modifier.height(10.dp))
        Text("— $ref", style = MaterialTheme.typography.labelLarge, color = LifeTheme.colors.gold)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FaithScreen(nav: NavController) {
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var addingPrayer by rememberSaveable { mutableStateOf(false) }
    LifeScreen(
        title = "Faith",
        onBack = backUnlessTab(nav, "faith"),
        floatingActionButton = {
            if (tab == 2) ExtendedFloatingActionButton(onClick = { addingPrayer = true }, icon = { Icon(Icons.Rounded.Add, null) }, text = { Text("Prayer") })
        },
    ) { padding ->
        Column(Modifier.padding(padding)) {
            SegmentedSwitch(
                options = listOf("Today", "Read", "Prayer"),
                selectedIndex = tab,
                onSelect = { tab = it },
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
            )
            when (tab) {
                0 -> TodayTab(nav)
                1 -> ReadTab(nav)
                else -> PrayerTab()
            }
        }
    }
    if (addingPrayer) PrayerDialog { addingPrayer = false }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TodayTab(nav: NavController) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val faith = rememberFaith()
    val today = rememberToday().toString()
    val word = remember(today) { graph.dailyWords.forDate() }
    val day = faith.day(today)
    var reflection by rememberSaveable(day.rowId) { mutableStateOf(day.reflection ?: "") }

    LazyColumn(contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { DailyWordCard() }
        item {
            LifeCard(Modifier.fillMaxWidth()) {
                Row { Icon(Icons.Rounded.Lightbulb, null, tint = MaterialTheme.colorScheme.tertiary); Spacer(Modifier.width(8.dp)); Text("Sit with this", style = MaterialTheme.typography.titleMedium) }
                Spacer(Modifier.height(6.dp))
                Text(word.reflect, style = MaterialTheme.typography.bodyLarge)
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    reflection, { reflection = it }, placeholder = { Text("Write a line or two") },
                    modifier = Modifier.fillMaxWidth(), minLines = 2, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)
                )
                if (reflection.trim() != (day.reflection ?: "")) TextButton(onClick = { scope.launch { graph.faith.setReflection(today, reflection) } }) { Text("Save") }
            }
        }
        item {
            LifeCard(Modifier.fillMaxWidth()) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.TaskAlt, null, tint = MaterialTheme.colorScheme.primary); Spacer(Modifier.width(8.dp))
                    Text("One step today", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                    Checkbox(day.actDone, { on -> haptics.performHapticFeedback(HapticFeedbackType.ToggleOn); scope.launch { graph.faith.setActDone(today, on) } })
                }
                Text(word.act, style = MaterialTheme.typography.bodyLarge)
            }
        }
        item {
            val streak = faith.streak({ d -> faith.settings.habits.any { d.habits[it] == true } })
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 4.dp)) {
                Text("Disciplines", style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                if (streak > 0) {
                    Icon(Icons.Rounded.LocalFireDepartment, null, tint = LifeTheme.colors.warning, modifier = Modifier.size(18.dp))
                    Text("$streak day${if (streak == 1) "" else "s"}", style = MaterialTheme.typography.labelLarge, color = LifeTheme.colors.warning)
                }
            }
        }
        item {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                for (id in faith.settings.habits) {
                    val h = HABIT_BY_ID[id] ?: continue
                    val on = day.habits[id] == true
                    FilterChip(
                        selected = on,
                        onClick = { haptics.performHapticFeedback(if (on) HapticFeedbackType.ToggleOff else HapticFeedbackType.ToggleOn); scope.launch { graph.faith.toggleHabit(today, id) } },
                        leadingIcon = { Icon(if (on) Icons.Rounded.Check else h.icon, null, Modifier.size(18.dp), tint = h.color) },
                        label = { Text(h.label) },
                    )
                }
            }
        }
        item {
            val books by produceState<List<BookInfo>>(emptyList()) { value = Bible.books(graph.context) }
            val plan = planById(faith.settings.planId)
            val reading = remember(books, faith.settings) { readingFor(plan, planDayOn(faith.settings.planStart), books) }
            if (reading.isNotEmpty()) LifeCard(Modifier.fillMaxWidth()) {
                Row { Icon(Icons.AutoMirrored.Rounded.MenuBook, null, tint = MaterialTheme.colorScheme.primary); Spacer(Modifier.width(8.dp)); Text("Today's reading", style = MaterialTheme.typography.titleMedium) }
                Text("${plan.name} · day ${planDayOn(faith.settings.planStart).coerceIn(1, plan.days)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.height(6.dp))
                for (p in reading) {
                    val key = passageKey(p.book, p.chapter)
                    val done = key in day.read
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        IconButton(onClick = { scope.launch { graph.faith.setRead(today, key, !done) } }) {
                            Icon(if (done) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked, if (done) "Mark unread" else "Mark read",
                                tint = if (done) LifeTheme.colors.positive else MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        TextButton(onClick = { nav.navigate(BibleRoute(p.book, p.chapter)) }, modifier = Modifier.weight(1f)) {
                            Text("${books.firstOrNull { it.id == p.book }?.name ?: p.book} ${p.chapter}", modifier = Modifier.fillMaxWidth())
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ReadTab(nav: NavController) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val faith = rememberFaith()
    val word = remember { graph.dailyWords.forDate() }
    var choosingPlan by remember { mutableStateOf(false) }
    LazyColumn(contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 24.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            FilledTonalButton(onClick = { nav.navigate(BibleRoute(word.ref.book, word.ref.chapter)) }, modifier = Modifier.fillMaxWidth()) {
                Icon(Icons.AutoMirrored.Rounded.MenuBook, null); Spacer(Modifier.width(8.dp)); Text("Today's Word in context")
            }
        }
        item {
            OutlinedButton(onClick = { nav.navigate(BibleRoute("gen", 1)) }, modifier = Modifier.fillMaxWidth()) {
                Icon(Icons.Rounded.AutoStories, null); Spacer(Modifier.width(8.dp)); Text("Open the Bible")
            }
        }
        item { SectionHeader("Translation") }
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for ((id, label) in listOf("kjv" to "King James", "web" to "World English")) FilterChip(
                    faith.settings.translation == id, { scope.launch { graph.faith.saveSettings(mapOf("translation" to id)) } }, label = { Text(label) },
                )
            }
        }
        item { SectionHeader("Reading plan", "Change") { choosingPlan = true } }
        item {
            val plan = planById(faith.settings.planId)
            LifeCard(Modifier.fillMaxWidth(), onClick = { choosingPlan = true }) {
                Text(plan.name, style = MaterialTheme.typography.titleMedium)
                Text(plan.blurb, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("Day ${planDayOn(faith.settings.planStart).coerceIn(1, plan.days)} of ${plan.days} · ${faith.everRead.size} chapters read in all",
                    style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(top = 6.dp))
            }
        }
    }
    if (choosingPlan) AlertDialog(
        onDismissRequest = { choosingPlan = false },
        title = { Text("Reading plan") },
        text = {
            Column {
                Text("Switching starts the new plan today.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                for (p in PLANS) Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                    RadioButton(faith.settings.planId == p.id, {
                        scope.launch { graph.faith.saveSettings(mapOf("planId" to p.id, "planStart" to LocalDate.now().toString())) }
                        choosingPlan = false
                    })
                    Column { Text(p.name, style = MaterialTheme.typography.bodyLarge); Text(p.blurb, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
            }
        },
        confirmButton = { TextButton(onClick = { choosingPlan = false }) { Text("Close") } },
    )
}

@Composable
private fun PrayerTab() {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val faith = rememberFaith()
    var answering by remember { mutableStateOf<Prayer?>(null) }
    val open = faith.prayers.filterNot { it.answered }
    val answered = faith.prayers.filter { it.answered }
    LazyColumn(contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        if (faith.prayers.isEmpty()) item {
            EmptyState(Icons.Rounded.VolunteerActivism, "No prayer requests yet", "Write down what you're praying for, tap Prayed each time you pray, and record how God answers.")
        }
        items(open, key = { it.id }) { p ->
            LifeCard(Modifier.animateItem().fillMaxWidth()) {
                Text(p.title, style = MaterialTheme.typography.titleMedium)
                p.detail?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                Text("${p.category} · prayed ${p.prayedCount} time${if (p.prayedCount == 1) "" else "s"}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 8.dp)) {
                    FilledTonalButton(onClick = { haptics.performHapticFeedback(HapticFeedbackType.Confirm); scope.launch { graph.faith.prayed(p) } }) { Text("Prayed") }
                    OutlinedButton(onClick = { answering = p }) { Text("Answered") }
                }
            }
        }
        if (answered.isNotEmpty()) item { SectionHeader("Answered") }
        items(answered, key = { it.id }) { p ->
            LifeCard(Modifier.fillMaxWidth()) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Rounded.CheckCircle, null, tint = LifeTheme.colors.positive); Spacer(Modifier.width(8.dp))
                    Text(p.title, style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                    TextButton(onClick = { scope.launch { graph.faith.reopen(p) } }) { Text("Reopen") }
                }
                p.answer?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                p.answeredAt?.let { Text("Answered $it", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
        }
    }
    answering?.let { p ->
        var text by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { answering = null },
            title = { Text("How did God answer?") },
            text = { OutlinedTextField(text, { text = it }, placeholder = { Text("Your testimony (optional)") }, minLines = 3, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences)) },
            confirmButton = { TextButton(onClick = { scope.launch { graph.faith.answered(p, text) }; answering = null }) { Text("Save") } },
            dismissButton = {
                Row {
                    TextButton(onClick = { scope.launch { graph.faith.deletePrayer(p) }; answering = null }) { Text("Delete", color = MaterialTheme.colorScheme.error) }
                    TextButton(onClick = { answering = null }) { Text("Cancel") }
                }
            },
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PrayerDialog(onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    var title by remember { mutableStateOf("") }
    var detail by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("Myself") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("New prayer request") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(title, { title = it }, label = { Text("What are you praying for?") }, singleLine = true, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                OutlinedTextField(detail, { detail = it }, label = { Text("Details (optional)") }, minLines = 2, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    for (c in PRAYER_CATEGORIES) FilterChip(category == c, { category = c }, label = { Text(c) })
                }
            }
        },
        confirmButton = {
            TextButton(enabled = title.isNotBlank(), onClick = { scope.launch { graph.faith.addPrayer(title, detail, category); onDismiss() } }) { Text("Add") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

/** One book, a page per chapter: swipe sideways to turn the chapter. Chapters can be marked read. */
@Composable
fun BibleScreen(nav: NavController, book: String, chapter: Int) {
    val graph = LocalGraph.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val faith = rememberFaith()
    val translation = faith.settings.translation
    val books by produceState<List<BookInfo>>(emptyList()) { value = Bible.books(context) }
    var current by rememberSaveable { mutableStateOf(book) }
    var startChapter by rememberSaveable { mutableIntStateOf(chapter) }
    var pickingBook by remember { mutableStateOf(false) }
    var pickingChapter by remember { mutableStateOf(false) }
    val info = books.firstOrNull { it.id == current }

    if (info == null) { LifeScreen(title = "Bible", onBack = { nav.popBackStack() }) {}; return }

    val pager = rememberPagerState(initialPage = (startChapter - 1).coerceIn(0, info.chapters - 1)) { info.chapters }
    LaunchedEffect(current, startChapter) { pager.scrollToPage((startChapter - 1).coerceIn(0, info.chapters - 1)) }
    val today = LocalDate.now().toString()
    val key = passageKey(current, pager.currentPage + 1)
    val readToday = key in faith.day(today).read
    val readEver = key in faith.everRead

    LifeScreen(
        title = "${info.name} ${pager.currentPage + 1}",
        onBack = { nav.popBackStack() },
        actions = {
            IconButton(onClick = {
                haptics.performHapticFeedback(HapticFeedbackType.Confirm)
                scope.launch { graph.faith.setRead(today, key, !readToday) }
            }) {
                Icon(if (readEver) Icons.Rounded.CheckCircle else Icons.Rounded.RadioButtonUnchecked, if (readToday) "Mark unread" else "Mark read",
                    tint = if (readEver) LifeTheme.colors.positive else MaterialTheme.colorScheme.onSurfaceVariant)
            }
            TextButton(onClick = { pickingChapter = true }) { Text("Ch.") }
            TextButton(onClick = { pickingBook = true }) { Text("Books") }
        },
    ) { padding ->
        HorizontalPager(pager, Modifier.padding(padding).fillMaxSize(), key = { "$current-$it" }) { page ->
            val verses by produceState<List<Pair<Int, String>>>(emptyList(), current, page, translation) {
                value = Bible.passage(context, translation, Passage(current, page + 1))
            }
            // Scripture stays selectable, so a verse can be copied or shared.
            SelectionContainer {
                LazyColumn(contentPadding = PaddingValues(20.dp, 0.dp, 20.dp, 32.dp)) {
                    items(verses, key = { it.first }) { (n, v) ->
                        Text(
                            buildAnnotatedString {
                                withStyle(SpanStyle(color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Bold, fontSize = 12.sp)) { append("$n ") }
                                append(v)
                            },
                            fontFamily = Scripture, fontSize = 19.sp, lineHeight = 30.sp,
                            modifier = Modifier.padding(vertical = 4.dp),
                        )
                    }
                }
            }
        }
    }

    if (pickingChapter) AlertDialog(
        onDismissRequest = { pickingChapter = false },
        title = { Text(info.name) },
        text = {
            LazyVerticalGrid(GridCells.Adaptive(52.dp), Modifier.heightIn(max = 420.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                items((1..info.chapters).toList()) { c ->
                    val done = passageKey(current, c) in faith.everRead
                    Surface(
                        onClick = { startChapter = c; pickingChapter = false; scope.launch { pager.scrollToPage(c - 1) } },
                        shape = MaterialTheme.shapes.small,
                        color = if (done) LifeTheme.colors.positive.copy(alpha = .18f) else MaterialTheme.colorScheme.surfaceContainerHigh,
                    ) { Text("$c", textAlign = TextAlign.Center, modifier = Modifier.padding(vertical = 12.dp)) }
                }
            }
        },
        confirmButton = { TextButton(onClick = { pickingChapter = false }) { Text("Close") } },
    )

    if (pickingBook) AlertDialog(
        onDismissRequest = { pickingBook = false },
        title = { Text("Books") },
        text = {
            LazyColumn(Modifier.height(420.dp)) {
                items(books, key = { it.id }) { b ->
                    TextButton(onClick = { current = b.id; startChapter = 1; pickingBook = false }, modifier = Modifier.fillMaxWidth()) {
                        Text(b.name, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.fillMaxWidth())
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = { pickingBook = false }) { Text("Close") } },
    )
}
