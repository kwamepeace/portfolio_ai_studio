package com.elvisnkrumah.lifeos.feature.assistant

import com.elvisnkrumah.lifeos.core.ui.TypingDots
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.RestartAlt
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.AppGraph
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.str
import com.elvisnkrumah.lifeos.core.ui.EmptyState
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.ui.LocalGraph
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.plus
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import java.time.LocalDate

data class Bubble(val role: String, val text: String)   // user | assistant | tool | error

internal data class Pending(val calls: List<JsonObject>, val modelContent: JsonObject)

/**
 * The conversation, kept for as long as the app is open so leaving the screen
 * doesn't lose it. A question in flight runs on the app's scope, not the
 * screen's, so it still gets answered if you leave (or the app goes Home).
 */
object AssistantSession {
    val bubbles = mutableStateListOf<Bubble>()
    var history: List<JsonObject> = emptyList()
    internal var pending by mutableStateOf<Pending?>(null)
    var busy by mutableStateOf(false)
        internal set
    fun reset() { if (busy) return; bubbles.clear(); history = emptyList(); pending = null }
}

private const val MAX_TOOL_ROUNDS = 6

/** One turn with the model through /api/ai/chat. */
private suspend fun callModel(g: AppGraph, contents: List<JsonObject>): Result<JsonObject> = runCatching {
    val json = g.ai.post("/api/ai/chat", jsonOf("contents" to contents, "today" to LocalDate.now().toString()))
    json["content"]?.jsonObject ?: error("The assistant returned nothing. Try asking again.")
}

private fun parts(content: JsonObject) = runCatching { content["parts"]!!.jsonArray.map { it.jsonObject } }.getOrDefault(emptyList())

/** Drive the model until it answers in words. Reads run at once; writes stop and wait for a tap. */
private suspend fun runLoop(g: AppGraph, start: List<JsonObject>): List<JsonObject> {
    val s = AssistantSession
    var contents = start
    repeat(MAX_TOOL_ROUNDS) {
        val content = callModel(g, contents).getOrElse { e -> s.bubbles += Bubble("error", e.message ?: "Couldn't reach the assistant."); return contents }
        val ps = parts(content)
        val calls = ps.mapNotNull { it["functionCall"] as? JsonObject }
        val text = ps.mapNotNull { it.str("text") }.joinToString("\n").trim()
        if (text.isNotEmpty()) s.bubbles += Bubble("assistant", text)
        if (calls.isEmpty()) return contents + content

        val writes = calls.filter { it.str("name") in MUTATING_TOOLS }
        if (writes.isNotEmpty()) { s.pending = Pending(writes, content); return contents + content }

        val responses = calls.map { call ->
            val name = call.str("name") ?: ""
            s.bubbles += Bubble("tool", toolLabel(name))
            val result = executeTool(g, name, call["args"] as? JsonObject ?: JsonObject(emptyMap()))
            jsonOf("functionResponse" to jsonOf("name" to name, "response" to result))
        }
        contents = contents + content + jsonOf("role" to "user", "parts" to responses)
    }
    s.bubbles += Bubble("error", "I couldn't settle this in a few lookups. Try naming a category or a tighter date range.")
    return contents
}

@Composable
fun AssistantScreen(nav: NavController) {
    val graph = LocalGraph.current
    val s = AssistantSession
    // UI state is written from here, so the work runs on the main thread of the app-wide scope.
    val scope = remember { graph.scope + Dispatchers.Main }
    var input by rememberSaveable { mutableStateOf("") }
    val busy = s.busy
    val list = rememberLazyListState()
    LaunchedEffect(s.bubbles.size, s.pending, busy) { if (s.bubbles.isNotEmpty()) list.animateScrollToItem(s.bubbles.size) }

    fun send() {
        val text = input.trim()
        if (text.isEmpty() || busy || s.pending != null) return
        input = ""
        s.bubbles += Bubble("user", text)
        s.busy = true
        scope.launch {
            try { s.history = runLoop(graph, s.history + jsonOf("role" to "user", "parts" to listOf(jsonOf("text" to text)))) }
            finally { s.busy = false }
        }
    }

    fun resolve(approved: Boolean) {
        val p = s.pending ?: return
        s.pending = null
        s.busy = true
        scope.launch {
          try {
            val responses = p.calls.map { call ->
                val name = call.str("name") ?: ""
                val result = if (approved) {
                    s.bubbles += Bubble("tool", toolLabel(name))
                    executeTool(graph, name, call["args"] as? JsonObject ?: JsonObject(emptyMap()))
                } else jsonOf("ok" to false, "cancelled" to true, "error" to "The user declined this change.")
                jsonOf("functionResponse" to jsonOf("name" to name, "response" to result))
            }
            if (!approved) s.bubbles += Bubble("tool", "Cancelled. Nothing was saved.")
            s.history = runLoop(graph, s.history + jsonOf("role" to "user", "parts" to responses))
          } finally { s.busy = false }
        }
    }

    LifeScreen(
        title = "Assistant",
        onBack = { nav.popBackStack() },
        actions = { if (s.bubbles.isNotEmpty()) IconButton(enabled = !busy, onClick = { s.reset() }) { Icon(Icons.Rounded.RestartAlt, "New conversation") } },
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize().imePadding()) {
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            LazyColumn(Modifier.weight(1f), state = list, contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (s.bubbles.isEmpty()) item {
                    EmptyState(Icons.Rounded.AutoAwesome, "Ask about your money", "\"How much did I spend on food this month?\" · \"Log 50 cedis fuel from MoMo\" · \"Can I afford a ₵2,000 laptop?\" Anything it saves waits for your OK.")
                }
                // New messages ease in rather than popping into place.
                items(s.bubbles) { b -> Box(Modifier.animateItem()) { BubbleView(b) } }
                if (busy && s.pending == null) item(key = "typing") {
                    Box(Modifier.animateItem()) {
                        Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surfaceContainerHigh) {
                            TypingDots(modifier = Modifier.padding(horizontal = 16.dp, vertical = 14.dp))
                        }
                    }
                }
                s.pending?.let { p ->
                    item {
                        Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.secondaryContainer, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Save this?", style = MaterialTheme.typography.titleSmall)
                                for (call in p.calls) Text("• " + describeMutation(call.str("name") ?: "", call["args"] as? JsonObject ?: JsonObject(emptyMap())))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(onClick = { resolve(true) }) { Text("Save") }
                                    OutlinedButton(onClick = { resolve(false) }) { Text("Cancel") }
                                }
                            }
                        }
                    }
                }
            }
            Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    input, { input = it }, placeholder = { Text("Ask or tell it something") }, modifier = Modifier.weight(1f), maxLines = 4,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send, capitalization = KeyboardCapitalization.Sentences),
                    keyboardActions = KeyboardActions(onSend = { send() }),
                )
                Spacer(Modifier.padding(4.dp))
                IconButton(enabled = !busy && input.isNotBlank() && s.pending == null, onClick = ::send) { Icon(Icons.AutoMirrored.Rounded.Send, "Send") }
            }
        }
    }
}

@Composable
private fun BubbleView(b: Bubble) {
    val mine = b.role == "user"
    Box(Modifier.fillMaxWidth(), contentAlignment = if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
        when (b.role) {
            "tool" -> Text(b.text, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            "error" -> Text(b.text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
            else -> Surface(
                shape = MaterialTheme.shapes.large,
                color = if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerHigh,
                modifier = Modifier.widthIn(max = 320.dp),
            ) {
                SelectionContainer {
                    Text(b.text, modifier = Modifier.padding(12.dp), color = if (mine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface)
                }
            }
        }
    }
}
