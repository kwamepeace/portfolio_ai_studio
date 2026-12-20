package com.elvisnkrumah.lifeos.feature.planner

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Delete
import androidx.compose.material.icons.rounded.EventAvailable
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.ListItemDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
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
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.ui.AnimatedBar
import com.elvisnkrumah.lifeos.core.ui.EmptyState
import com.elvisnkrumah.lifeos.core.ui.IconTile
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.LocalUndo
import com.elvisnkrumah.lifeos.core.ui.PlaceholderRows
import com.elvisnkrumah.lifeos.core.ui.StatusBadge
import com.elvisnkrumah.lifeos.core.ui.popOn
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.feature.goals.WeeklyMoves
import com.elvisnkrumah.lifeos.ui.LocalGraph
import com.elvisnkrumah.lifeos.ui.backUnlessTab
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.format.DateTimeFormatter

private val dayTitle = DateTimeFormatter.ofPattern("EEE d MMM")
private val fullDateFmt = DateTimeFormatter.ofPattern("EEEE, d MMMM")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PlannerScreen(nav: NavController) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val haptics = LocalHapticFeedback.current
    val undo = LocalUndo.current
    var date by rememberSaveable { mutableStateOf(LocalDate.now().toString()) }
    val dayLoaded by remember(date) { graph.planner.day(date) }.collectAsState(initial = null)
    val day = dayLoaded ?: Day(null, emptyList())
    var draft by rememberSaveable { mutableStateOf("") }

    val d = LocalDate.parse(date)
    val title = when (d) {
        LocalDate.now() -> "Today"
        LocalDate.now().plusDays(1) -> "Tomorrow"
        LocalDate.now().minusDays(1) -> "Yesterday"
        else -> d.format(dayTitle)
    }

    fun add() {
        val text = draft.trim()
        if (text.isEmpty()) return
        draft = ""
        scope.launch { graph.planner.add(date, text) }
    }

    LifeScreen(
        title = title,
        subtitle = d.format(fullDateFmt),
        onBack = backUnlessTab(nav, "planner"),
        actions = {
            IconButton(onClick = { date = d.minusDays(1).toString() }) { Icon(Icons.AutoMirrored.Rounded.KeyboardArrowLeft, "Previous day") }
            IconButton(onClick = { date = d.plusDays(1).toString() }) { Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, "Next day") }
        },
    ) { padding ->
        LazyColumn(
            Modifier.padding(padding),
            contentPadding = PaddingValues(top = 6.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (day.tasks.isNotEmpty()) {
                item(key = "progress") {
                    val pct = (day.doneCount.toFloat() / day.tasks.size).coerceIn(0f, 1f)
                    LifeCard(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconTile(Icons.Rounded.CheckCircle, MaterialTheme.colorScheme.tertiary, size = 36)
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text("Daily progress", style = MaterialTheme.typography.titleSmall)
                                Text(
                                    "${day.doneCount} of ${day.tasks.size} completed",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            StatusBadge("${(pct * 100).toInt()}%", MaterialTheme.colorScheme.tertiary)
                        }
                        Spacer(Modifier.height(10.dp))
                        AnimatedBar(pct, color = MaterialTheme.colorScheme.tertiary, modifier = Modifier.fillMaxWidth())
                    }
                }
            }
            item(key = "input") {
                OutlinedTextField(
                    value = draft,
                    onValueChange = { draft = it },
                    placeholder = { Text("Add a task for $title...") },
                    singleLine = true,
                    shape = RoundedCornerShape(16.dp),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done, capitalization = KeyboardCapitalization.Sentences),
                    keyboardActions = KeyboardActions(onDone = { add() }),
                    trailingIcon = { IconButton(onClick = ::add) { Icon(Icons.AutoMirrored.Rounded.Send, "Add", tint = MaterialTheme.colorScheme.primary) } },
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                )
            }
            if (date == LocalDate.now().toString()) item { WeeklyMoves(Modifier.padding(horizontal = 16.dp)) }
            if (dayLoaded == null) item { PlaceholderRows(3, Modifier.padding(top = 8.dp)) }
            else if (day.tasks.isEmpty()) item { EmptyState(Icons.Rounded.EventAvailable, "Nothing planned", "Add what you want to focus on today.") }
            val ordered = day.tasks.sortedBy { it.done }
            items(ordered, key = { it.id }) { t ->
                val swipe = rememberSwipeToDismissBoxState(confirmValueChange = { v ->
                    if (v == SwipeToDismissBoxValue.EndToStart) {
                        haptics.performHapticFeedback(HapticFeedbackType.GestureThresholdActivate)
                        scope.launch { undo.offer("Task deleted", graph.planner.delete(date, t.id)) }
                        true
                    } else false
                })
                Surface(
                    modifier = Modifier.animateItem().fillMaxWidth().padding(horizontal = 16.dp),
                    shape = RoundedCornerShape(18.dp),
                    color = MaterialTheme.colorScheme.surfaceContainer,
                    border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
                    shadowElevation = if (LifeTheme.colors.isDark) 0.dp else 1.dp,
                ) {
                    SwipeToDismissBox(
                        state = swipe,
                        enableDismissFromStartToEnd = false,
                        backgroundContent = {
                            Row(
                                Modifier.fillMaxWidth().padding(horizontal = 24.dp),
                                horizontalArrangement = Arrangement.End,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Icon(Icons.Rounded.Delete, "Delete", tint = MaterialTheme.colorScheme.error)
                            }
                        },
                    ) {
                        ListItem(
                            colors = ListItemDefaults.colors(containerColor = MaterialTheme.colorScheme.surfaceContainer),
                            leadingContent = {
                                Checkbox(checked = t.done, modifier = Modifier.popOn(t.done), onCheckedChange = { on ->
                                    haptics.performHapticFeedback(if (on) HapticFeedbackType.ToggleOn else HapticFeedbackType.ToggleOff)
                                    scope.launch { graph.planner.setStatus(date, t.id, if (on) "done" else "todo") }
                                })
                            },
                            headlineContent = {
                                val ink by animateColorAsState(if (t.done) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface, tween(300), label = "task")
                                Text(t.text, textDecoration = if (t.done) TextDecoration.LineThrough else null, color = ink)
                            },
                            supportingContent = if (t.status == "in_progress") ({ Text("In progress") }) else null,
                        )
                    }
                }
            }
            if (day.tasks.isNotEmpty()) item {
                Text(
                    "Swipe left on any task to delete",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 22.dp, vertical = 4.dp),
                )
            }
        }
    }
}
