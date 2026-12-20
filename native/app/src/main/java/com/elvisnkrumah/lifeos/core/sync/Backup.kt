package com.elvisnkrumah.lifeos.core.sync

import android.content.Context
import android.net.Uri
import com.elvisnkrumah.lifeos.AppGraph
import com.elvisnkrumah.lifeos.core.data.LifeJson
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.postgrest.from
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import java.time.Instant

/**
 * Backups: the same JSON file the website's Settings exports
 * ({ <table>: [rows…], exportDate }), so a backup made on either can be
 * restored on either. The app writes every synced table; the website reads
 * the tables it knows and ignores the rest.
 *
 * The file is plain JSON. Anyone holding it can read it, so it goes wherever
 * you choose through Android's file picker and nowhere else.
 */
object Backup {
    suspend fun export(context: Context, graph: AppGraph, uri: Uri): Int = withContext(Dispatchers.IO) {
        var count = 0
        val body = buildMap<String, kotlinx.serialization.json.JsonElement> {
            for (t in SyncEngine.SYNCED_TABLES) {
                val rows = graph.repo.list(t)
                count += rows.size
                put(t, JsonArray(rows))
            }
            put("exportDate", JsonPrimitive(Instant.now().toString()))
        }
        context.contentResolver.openOutputStream(uri, "wt")?.use { it.write(JsonObject(body).toString().toByteArray()) }
            ?: error("Couldn't write to that file.")
        count
    }

    /**
     * Restore: upsert every row to Supabase as you (RLS applies), then into
     * the phone's copy. Rows in the file replace the matching rows; nothing
     * else is touched. Needs a connection.
     */
    suspend fun restore(context: Context, graph: AppGraph, uri: Uri, progress: (String) -> Unit): Int = withContext(Dispatchers.IO) {
        val uid = graph.supabase.auth.currentUserOrNull()?.id ?: error("Sign in again first.")
        val text = context.contentResolver.openInputStream(uri)?.use { it.readBytes().decodeToString() } ?: error("Couldn't read that file.")
        val data = runCatching { LifeJson.parseToJsonElement(text).jsonObject }.getOrElse { error("That isn't a Life OS backup.") }
        var total = 0
        for (t in SyncEngine.SYNCED_TABLES) {
            val rows = (data[t] as? JsonArray)?.mapNotNull { it as? JsonObject }?.filter { it["id"] != null } ?: continue
            if (rows.isEmpty()) continue
            progress("Restoring $t (${rows.size})…")
            val owned = rows.map { JsonObject(it + ("user_id" to JsonPrimitive(uid))) }
            owned.chunked(100).forEach { batch -> graph.supabase.from(t).upsert(batch) { onConflict = "id" } }
            graph.repo.applyServerRows(t, owned)
            total += rows.size
        }
        graph.sync.sync()
        total
    }
}
