package com.elvisnkrumah.lifeos.feature.planner

import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.payload
import com.elvisnkrumah.lifeos.core.data.str
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import java.util.UUID

/** One task on a day. [raw] keeps any fields the web app adds that this app doesn't know about. */
data class DayTask(val id: String, val text: String, val status: String, val raw: JsonObject) {
    val done get() = status == "done"
}

data class Day(val rowId: String?, val tasks: List<DayTask>) {
    val doneCount get() = tasks.count { it.done }
}

/**
 * The planner's `tasks` table: one row per date, its payload a list of tasks
 * ({ tasks: [{ id, text, done, status }] }), exactly as PlannerClient writes it.
 */
class PlannerStore(private val repo: Repo) {

    fun day(date: String): Flow<Day> = repo.observe("tasks").map { rows ->
        val row = rows.firstOrNull { it.str("date") == date } ?: return@map Day(null, emptyList())
        val list = runCatching { row.payload()?.get("tasks")?.jsonArray }.getOrNull() ?: JsonArray(emptyList())
        Day(row.str("id"), list.mapNotNull { el ->
            val o = runCatching { el.jsonObject }.getOrNull() ?: return@mapNotNull null
            val done = o.str("done") == "true"
            // Old tasks have only `done`; status came later.
            DayTask(o.str("id") ?: return@mapNotNull null, o.str("text") ?: "", o.str("status") ?: if (done) "done" else "todo", o)
        })
    }

    private suspend fun save(date: String, current: Day, tasks: List<JsonObject>) {
        val payload = JsonObject(mapOf("tasks" to JsonArray(tasks))).toString()
        if (current.rowId != null) repo.update("tasks", current.rowId, jsonOf("encrypted_data" to payload))
        else repo.create("tasks", jsonOf("date" to date, "encrypted_data" to payload))
    }

    /**
     * The day as stored right now. Each change starts from this, not from what
     * a screen last drew: a swipe remembered from before you ticked a task
     * would otherwise write the old list back and undo the tick.
     */
    private suspend fun latest(date: String): Day = day(date).first()

    suspend fun add(date: String, text: String) {
        val current = latest(date)
        val t = jsonOf("id" to UUID.randomUUID().toString(), "text" to text.trim(), "done" to false, "status" to "todo")
        save(date, current, current.tasks.map { it.raw } + t)
    }

    suspend fun setStatus(date: String, id: String, status: String) {
        val current = latest(date)
        save(date, current, current.tasks.map {
            if (it.id != id) it.raw
            else JsonObject(it.raw + mapOf("status" to JsonPrimitive(status), "done" to JsonPrimitive(status == "done")))
        })
    }

    /** Remove a task; the returned undo puts it back where it was, unless it's already back. */
    suspend fun delete(date: String, id: String): suspend () -> Unit {
        val current = latest(date)
        val at = current.tasks.indexOfFirst { it.id == id }
        val task = current.tasks.getOrNull(at)?.raw
        save(date, current, current.tasks.filter { it.id != id }.map { it.raw })
        return {
            val now = latest(date)
            if (task != null && now.tasks.none { it.id == id }) {
                val list = now.tasks.map { it.raw }.toMutableList()
                list.add(at.coerceIn(0, list.size), task)
                save(date, now, list)
            }
        }
    }
}
