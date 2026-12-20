package com.elvisnkrumah.lifeos

import android.content.Context
import com.elvisnkrumah.lifeos.core.ai.AiClient
import com.elvisnkrumah.lifeos.core.data.LocalDb
import com.elvisnkrumah.lifeos.core.notify.Push
import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.prefs.Prefs
import com.elvisnkrumah.lifeos.core.prefs.ProfileStore
import com.elvisnkrumah.lifeos.core.sync.SyncEngine
import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.domain.money.BudgetStore
import com.elvisnkrumah.lifeos.domain.money.DebtStore
import com.elvisnkrumah.lifeos.domain.money.InvestmentStore
import com.elvisnkrumah.lifeos.feature.more.EarningStore
import com.elvisnkrumah.lifeos.feature.more.SubscriptionStore
import com.elvisnkrumah.lifeos.feature.vault.VaultStore
import com.elvisnkrumah.lifeos.domain.money.RecurringStore
import com.elvisnkrumah.lifeos.domain.money.SavingsRemote
import com.elvisnkrumah.lifeos.domain.money.SavingsUnavailable
import com.elvisnkrumah.lifeos.domain.money.StewardshipStore
import com.elvisnkrumah.lifeos.domain.money.WalletStore
import io.github.jan.supabase.exceptions.HttpRequestException
import io.github.jan.supabase.postgrest.exception.PostgrestRestException
import io.github.jan.supabase.postgrest.postgrest
import kotlinx.serialization.json.JsonObject
import com.elvisnkrumah.lifeos.feature.faith.DailyWords
import com.elvisnkrumah.lifeos.feature.faith.FaithStore
import com.elvisnkrumah.lifeos.feature.journal.JournalStore
import com.elvisnkrumah.lifeos.feature.goals.GoalStore
import com.elvisnkrumah.lifeos.feature.board.BoardStore
import com.elvisnkrumah.lifeos.feature.planner.PlannerStore
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.postgrest.Postgrest
import io.github.jan.supabase.storage.Storage
import io.ktor.client.engine.okhttp.OkHttp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlin.time.Duration.Companion.seconds

/** Everything the app shares, built once in [LifeOsApp]. */
class AppGraph(context: Context) {
    val context: Context = context.applicationContext
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    val supabase: SupabaseClient = createSupabaseClient(BuildConfig.SUPABASE_URL, BuildConfig.SUPABASE_KEY) {
        httpEngine = OkHttp.create()
        // The default 10 s gives up on a busy server that would have answered.
        requestTimeout = 30.seconds
        install(Auth)
        install(Postgrest)
        install(Storage)
    }

    val db = LocalDb.create(context)
    val prefs = Prefs(context)
    lateinit var sync: SyncEngine
        private set
    val repo = Repo(db) { sync.schedule() }
    val dailyWords = DailyWords(context)
    private val savingsRemote = object : SavingsRemote {
        override suspend fun moveSavings(params: JsonObject): Double = try {
            // Offline: straight to the local move, rather than waiting out a request that can't land.
            if (!sync.isOnline()) throw SavingsUnavailable(java.io.IOException("offline"))
            supabase.postgrest.rpc("move_savings", params).decodeAs<JsonObject>().num("pot_balance")
        } catch (e: PostgrestRestException) {
            // Not deployed yet → do it locally, as the web app does. Anything
            // else (e.g. not enough money) is a real answer to show.
            if (e.code == "PGRST202" || e.code == "42883" || e.error.contains("move_savings")) throw SavingsUnavailable(e)
            throw IllegalStateException(e.error)
        } catch (e: HttpRequestException) {
            throw SavingsUnavailable(e)
        } catch (e: java.io.IOException) {
            throw SavingsUnavailable(e)
        }
        override suspend fun syncNow() { sync.sync() }
    }
    val wallet = WalletStore(repo, savingsRemote)
    val planner = PlannerStore(repo)
    val budgets = BudgetStore(repo)
    val stewardship = StewardshipStore(repo)
    val recurring = RecurringStore(repo, wallet)
    val faith = FaithStore(repo)
    val journal = JournalStore(repo)
    val goals = GoalStore(repo)
    val board = BoardStore(repo)
    val debts = DebtStore(repo)
    val investments = InvestmentStore(repo, BuildConfig.SITE_URL, db.meta())
    val earnings = EarningStore(repo)
    val subscriptions = SubscriptionStore(repo)
    val vault = VaultStore(supabase)
    val ai = AiClient(supabase)
    val profile = ProfileStore(supabase)

    init {
        sync = SyncEngine(context, db, { repo }, supabase, scope)
    }

    /** Wait until a saved session has been loaded from disk (or found missing). */
    suspend fun awaitSession() = supabase.auth.awaitInitialization()

    /** Unsynced local changes; signing out would lose them. */
    suspend fun pendingChanges(): Int = db.mutations().all().size

    /**
     * Push what's left, sign out, and wipe this device's copy of the data.
     * Refuses (returns false) while changes are still unsynced: wiping them
     * would lose money records that exist nowhere else.
     */
    suspend fun signOut(): Boolean {
        sync.sync()
        if (pendingChanges() > 0) return false
        Push.unregister(supabase)
        runCatching { supabase.auth.signOut() }
        db.rows().clear()
        db.mutations().clear()
        db.meta().clear()
        return true
    }
}
