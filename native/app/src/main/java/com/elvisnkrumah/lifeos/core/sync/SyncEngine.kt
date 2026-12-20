package com.elvisnkrumah.lifeos.core.sync

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.util.Log
import com.elvisnkrumah.lifeos.core.data.LifeJson
import com.elvisnkrumah.lifeos.core.data.LocalDb
import com.elvisnkrumah.lifeos.core.data.Meta
import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.data.rowKey
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.postgrest.from
import io.github.jan.supabase.postgrest.query.Columns
import io.github.jan.supabase.postgrest.query.Order
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import java.time.Instant

data class SyncState(
    val running: Boolean = false,
    val lastSynced: Instant? = null,
    val lastError: String? = null,
)

/**
 * The sync engine, a port of src/lib/data/sync.ts with the same rules:
 * push the mutation queue in order (stamping user_id on every upsert, keeping
 * failed writes queued rather than dropping them), then pull each table's rows
 * newer than its updated_at cursor. Pulls page through results, since
 * PostgREST caps a response at 1000 rows.
 */
class SyncEngine(
    private val context: Context,
    private val db: LocalDb,
    private val repo: () -> Repo,
    private val supabase: SupabaseClient,
    private val scope: CoroutineScope,
) {
    companion object {
        val SYNCED_TABLES = listOf(
            "board_cards", "transactions", "savings_transfers", "pots", "account_balances",
            "investments", "debts", "tasks", "journal", "earnings", "goals", "subscriptions",
            "budgets", "recurring", "faith",
            // vault_items stays online-only, as on the web: it is tied to Storage.
        )
        // Tiny current-state tables: always refreshed whole.
        private val FULL_REFRESH = setOf("pots", "account_balances")
        private const val MAX_PUSH_TRIES = 25
        private const val PAGE = 1000
        private const val RECONCILE_EVERY_MS = 24 * 60 * 60 * 1000L
        private const val TAG = "LifeOS.sync"
    }

    private val mutex = Mutex()
    @Volatile private var rerun = false
    private var debounce: Job? = null

    private val _state = MutableStateFlow(SyncState())
    val state: StateFlow<SyncState> = _state.asStateFlow()

    fun isOnline(): Boolean {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return true
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private val _online = MutableStateFlow(isOnline())
    /** Whether the phone has a connection, kept current by Android's network callback. */
    val online: StateFlow<Boolean> = _online.asStateFlow()

    init {
        // Back online: push what was saved offline straight away, instead of
        // waiting for the next edit, app open or the 3-hourly background sync.
        runCatching {
            context.getSystemService(ConnectivityManager::class.java)?.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
                override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) {
                    val now = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    val was = _online.value
                    _online.value = now
                    if (now && !was) schedule(1500)
                }
                override fun onLost(network: Network) { _online.value = isOnline() }
            })
        }.onFailure { Log.w(TAG, "no network callback", it) }
    }

    /** Debounced sync after a local write. */
    fun schedule(delayMs: Long = 700) {
        debounce?.cancel()
        debounce = scope.launch { delay(delayMs); sync() }
    }

    /** One full push + pull. Concurrent callers coalesce into one rerun. */
    suspend fun sync(): Boolean {
        if (!isOnline()) return false
        if (supabase.auth.currentUserOrNull() == null) return false
        if (!mutex.tryLock()) { rerun = true; return false }
        _state.update { it.copy(running = true) }
        var ok = true
        try {
            push()
            pullAll()
            _state.update { it.copy(lastSynced = Instant.now(), lastError = null) }
        } catch (e: Exception) {
            ok = false
            Log.e(TAG, "sync cycle failed", e)
            _state.update { it.copy(lastError = e.message ?: e.javaClass.simpleName) }
        } finally {
            _state.update { it.copy(running = false) }
            mutex.unlock()
        }
        if (rerun) { rerun = false; schedule(150) }
        return ok
    }

    /** Pull one table now (before a screen reads it). */
    suspend fun pull(table: String) {
        if (!isOnline() || supabase.auth.currentUserOrNull() == null) return
        mutex.withLock { runCatching { pullTable(table) }.onFailure { Log.w(TAG, "pull $table failed", it) } }
    }

    private suspend fun push() {
        val uid = supabase.auth.currentUserOrNull()?.id ?: return
        // A row whose earlier change failed waits: pushing its later ones first
        // could delete before the insert lands, and the retry would bring it back.
        val held = mutableSetOf<String>()
        for (m in db.mutations().all()) {
            val key = rowKey(m.tbl, m.rowId)
            if (key in held) continue
            try {
                if (m.op == "insert" || m.op == "update") {
                    // Upsert the whole local row, not the patch: if the upsert
                    // resolves to an INSERT, NOT NULL columns must be present.
                    val local = db.rows().get(rowKey(m.tbl, m.rowId))
                    val base = if (local != null && local.deleted == 0) local.data else (m.payload ?: "{}")
                    val row = LifeJson.parseToJsonElement(base).jsonObject
                    val payload = JsonObject(row + mapOf("id" to JsonPrimitive(m.rowId), "user_id" to JsonPrimitive(uid)))
                    supabase.from(m.tbl).upsert(payload) { onConflict = "id" }
                } else {
                    supabase.from(m.tbl).delete { filter { eq("id", m.rowId) } }
                }
                db.mutations().delete(m.seq)
                if (db.mutations().pendingFor(m.tbl, m.rowId) == 0) db.rows().markClean(rowKey(m.tbl, m.rowId))
            } catch (e: Exception) {
                // Financial writes are never discarded; a poison pill is kept
                // but stops blocking the rest of the queue.
                val tries = minOf(m.tries + 1, MAX_PUSH_TRIES)
                Log.e(TAG, "push failed ${m.tbl}/${m.rowId} op=${m.op} tries=$tries", e)
                db.mutations().setTries(m.seq, tries)
                held += key
            }
        }
    }

    private suspend fun pullAll() {
        for (table in SYNCED_TABLES) {
            runCatching { pullTable(table) }.onFailure { Log.w(TAG, "pull $table failed", it) }
        }
    }

    private suspend fun pullTable(table: String) {
        val cursorKey = "cursor:$table"
        val since = if (table in FULL_REFRESH) null else db.meta().get(cursorKey)
        var max = since ?: ""
        var from = 0L
        while (true) {
            val page = supabase.from(table).select(Columns.ALL) {
                if (since != null) filter { gt("updated_at", since) }
                order("updated_at", Order.ASCENDING)
                order("id", Order.ASCENDING)
                range(from, from + PAGE - 1)
            }.decodeList<JsonObject>()
            if (page.isEmpty()) break
            repo().applyServerRows(table, page)
            for (r in page) {
                val u = (r["updated_at"] as? JsonPrimitive)?.content ?: continue
                if (u > max) max = u
            }
            if (page.size < PAGE) break
            from += PAGE
        }
        if (max.isNotEmpty()) db.meta().put(Meta(cursorKey, max))
        reconcileIfDue(table)
    }

    /** Once a day, drop local rows that were deleted on another device. */
    private suspend fun reconcileIfDue(table: String) {
        val key = "reconciled:$table"
        val last = db.meta().get(key)?.toLongOrNull() ?: 0L
        val now = System.currentTimeMillis()
        if (now - last < RECONCILE_EVERY_MS) return
        val ids = mutableSetOf<String>()
        var from = 0L
        while (true) {
            val page = supabase.from(table).select(Columns.list("id")) {
                order("id", Order.ASCENDING)
                range(from, from + PAGE - 1)
            }.decodeList<JsonObject>()
            page.mapNotNullTo(ids) { (it["id"] as? JsonPrimitive)?.content }
            if (page.size < PAGE) break
            from += PAGE
        }
        // An empty answer is far more likely a session problem (RLS returns
        // nothing to an anonymous request) than every row being deleted, and
        // trusting it would empty the mirror. Never reconcile against nothing.
        if (ids.isNotEmpty()) repo().reconcileDeletes(table, ids)
        db.meta().put(Meta(key, now.toString()))
    }
}
