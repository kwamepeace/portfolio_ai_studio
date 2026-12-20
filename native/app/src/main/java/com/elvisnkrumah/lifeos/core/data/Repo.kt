package com.elvisnkrumah.lifeos.core.data

import androidx.room.withTransaction
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import java.time.Instant
import java.util.UUID

val LifeJson = Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true }

/** One write in an [Repo.atomic] group. */
sealed interface WriteOp {
    val table: String
    data class Create(override val table: String, val data: JsonObject, val id: String? = null) : WriteOp
    data class Update(override val table: String, val id: String, val patch: JsonObject) : WriteOp
    data class Delete(override val table: String, val id: String) : WriteOp
}

/**
 * Local-first repository, a port of src/lib/data/repo.ts. Reads come from the
 * Room mirror; writes update the mirror at once and queue a mutation for the
 * sync engine, then call [onDirty] so it can flush.
 */
class Repo(private val db: LocalDb, private val onDirty: () -> Unit) {

    private fun now(): String = Instant.now().toString()
    private fun parse(s: String): JsonObject = runCatching { LifeJson.parseToJsonElement(s).jsonObject }.getOrDefault(JsonObject(emptyMap()))

    fun observe(table: String): Flow<List<JsonObject>> =
        db.rows().observe(table).map { rows -> rows.map { parse(it.data) } }

    suspend fun list(table: String): List<JsonObject> = db.rows().list(table).map { parse(it.data) }

    suspend fun get(table: String, id: String): JsonObject? =
        db.rows().get(rowKey(table, id))?.takeIf { it.deleted == 0 }?.let { parse(it.data) }

    suspend fun create(table: String, data: JsonObject, id: String? = null): JsonObject {
        val rowId = id ?: UUID.randomUUID().toString()
        val at = now()
        val row = JsonObject(data + mapOf("id" to JsonPrimitive(rowId), "updated_at" to JsonPrimitive(at)))
        val text = row.toString()
        db.withTransaction {
            db.rows().put(LocalRow(rowKey(table, rowId), table, rowId, text, at, deleted = 0, dirty = 1))
            db.mutations().add(Mutation(tbl = table, op = "insert", rowId = rowId, payload = text, createdAt = at))
        }
        onDirty()
        return row
    }

    suspend fun update(table: String, id: String, patch: JsonObject) {
        val key = rowKey(table, id)
        val at = now()
        db.withTransaction {
            val prev = db.rows().get(key)?.let { parse(it.data) } ?: buildJsonObject { put("id", JsonPrimitive(id)) }
            val merged = JsonObject(prev + patch + mapOf("id" to JsonPrimitive(id), "updated_at" to JsonPrimitive(at)))
            db.rows().put(LocalRow(key, table, id, merged.toString(), at, deleted = 0, dirty = 1))
            val queued = JsonObject(patch + mapOf("id" to JsonPrimitive(id), "updated_at" to JsonPrimitive(at)))
            db.mutations().add(Mutation(tbl = table, op = "update", rowId = id, payload = queued.toString(), createdAt = at))
        }
        onDirty()
    }

    suspend fun remove(table: String, id: String) {
        val key = rowKey(table, id)
        val at = now()
        db.withTransaction {
            db.rows().get(key)?.let { db.rows().put(it.copy(deleted = 1, dirty = 1, updatedAt = at)) }
            db.mutations().add(Mutation(tbl = table, op = "delete", rowId = id, payload = null, createdAt = at))
        }
        onDirty()
    }

    /**
     * Delete a row and hand back a way to put it back exactly as it was, for
     * an Undo. Restoring writes the same id again, so it queues behind the
     * delete and the server ends up with the row too.
     */
    suspend fun removeRestorable(table: String, id: String): suspend () -> Unit {
        val row = get(table, id)
        remove(table, id)
        return { if (row != null) atomic(listOf(WriteOp.Create(table, JsonObject(row - "updated_at"), id = id))) }
    }

    /** Several rows that must land together, such as both legs of a transfer and the two balances it moves. */
    suspend fun atomic(ops: List<WriteOp>): List<String> {
        val at = now()
        val ids = mutableListOf<String>()
        db.withTransaction {
            for (op in ops) {
                if (op is WriteOp.Delete) {
                    val key = rowKey(op.table, op.id)
                    db.rows().get(key)?.let { db.rows().put(it.copy(deleted = 1, dirty = 1, updatedAt = at)) }
                    db.mutations().add(Mutation(tbl = op.table, op = "delete", rowId = op.id, payload = null, createdAt = at))
                    ids += op.id
                    continue
                }
                val id = when (op) { is WriteOp.Create -> op.id ?: UUID.randomUUID().toString(); is WriteOp.Update -> op.id; is WriteOp.Delete -> op.id }
                val key = rowKey(op.table, id)
                val data = when (op) {
                    is WriteOp.Create -> JsonObject(op.data + mapOf("id" to JsonPrimitive(id), "updated_at" to JsonPrimitive(at)))
                    is WriteOp.Update -> {
                        val prev = db.rows().get(key)?.let { parse(it.data) } ?: JsonObject(emptyMap())
                        JsonObject(prev + op.patch + mapOf("id" to JsonPrimitive(id), "updated_at" to JsonPrimitive(at)))
                    }
                    is WriteOp.Delete -> error("handled above")
                }
                val text = data.toString()
                db.rows().put(LocalRow(key, op.table, id, text, at, deleted = 0, dirty = 1))
                db.mutations().add(Mutation(tbl = op.table, op = if (op is WriteOp.Create) "insert" else "update", rowId = id, payload = text, createdAt = at))
                ids += id
            }
        }
        onDirty()
        return ids
    }

    /**
     * Write authoritative server rows into the mirror (sync pull). Rows with
     * un-pushed local changes are kept: local wins until its mutation is
     * flushed. Returns how many rows' content actually changed, ignoring
     * `updated_at`, so the echo of our own push doesn't count.
     */
    suspend fun applyServerRows(table: String, rows: List<JsonObject>): Int {
        var changed = 0
        db.withTransaction {
            for (row in rows) {
                val id = (row["id"] as? JsonPrimitive)?.content ?: continue
                val key = rowKey(table, id)
                val local = db.rows().get(key)
                if (local?.dirty == 1) continue
                val prev = local?.let { parse(it.data) }
                if (prev == null || local.deleted == 1 || contentKey(prev) != contentKey(row)) changed++
                val at = (row["updated_at"] as? JsonPrimitive)?.content ?: now()
                db.rows().put(LocalRow(key, table, id, row.toString(), at, deleted = 0, dirty = 0))
            }
        }
        return changed
    }

    /** Drop clean local rows the server no longer has (deleted on another device). */
    suspend fun reconcileDeletes(table: String, serverIds: Set<String>): Int {
        val gone = db.rows().cleanIds(table).filter { it !in serverIds }
        if (gone.isNotEmpty()) gone.chunked(500).forEach { db.rows().dropClean(table, it) }
        return gone.size
    }

    private fun contentKey(o: JsonObject): String =
        o.filterKeys { it != "updated_at" }.toSortedMap().let { JsonObject(it).toString() }
}

/** Read a row's JSON payload (`encrypted_data`, which is plaintext JSON despite its name). */
fun JsonObject.payload(): JsonObject? {
    val raw = (this["encrypted_data"] as? JsonPrimitive)?.content ?: return null
    return runCatching { LifeJson.parseToJsonElement(raw).jsonObject }.getOrNull()
}

fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.takeIf { it.isString || it.content != "null" }?.content
fun JsonObject.num(key: String): Double = (this[key] as? JsonPrimitive)?.content?.toDoubleOrNull() ?: 0.0
fun JsonObject.bool(key: String): Boolean = (this[key] as? JsonPrimitive)?.content == "true"

fun jsonOf(vararg pairs: Pair<String, Any?>): JsonObject = JsonObject(pairs.associate { (k, v) -> k to toJson(v) })

fun toJson(v: Any?): JsonElement = when (v) {
    null -> kotlinx.serialization.json.JsonNull
    is JsonElement -> v
    is String -> JsonPrimitive(v)
    is Number -> JsonPrimitive(v)
    is Boolean -> JsonPrimitive(v)
    is Map<*, *> -> JsonObject(v.entries.associate { (k, x) -> k.toString() to toJson(x) })
    is Iterable<*> -> kotlinx.serialization.json.JsonArray(v.map { toJson(it) })
    else -> JsonPrimitive(v.toString())
}
