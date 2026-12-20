package com.elvisnkrumah.lifeos.core.prefs

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.elvisnkrumah.lifeos.core.data.str
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.status.SessionStatus
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray

/** What can sit in the bottom bar's three middle slots (Home and More are fixed). */
val TAB_OPTIONS = listOf(
    "wallet" to "Wallet", "plan" to "Plan", "investments" to "Investments", "faith" to "Faith", "planner" to "Planner",
    "board" to "Board", "goals" to "Goals", "journal" to "Journal", "debts" to "Debts",
)
val DEFAULT_TABS = listOf("wallet", "investments", "faith")

/** Parts of Home that can be shown or hidden. */
enum class HomeCard(val id: String, val label: String) {
    Actions("actions", "Quick actions"),
    Charts("charts", "This month and charts"),
    NetWorth("networth", "Net worth"),
    Word("word", "Daily Word"),
    Today("today", "Today's tasks"),
    Budgets("budgets", "Budgets that need attention"),
}

/**
 * Who you are and how the app should behave for you. Kept in your Supabase
 * account's metadata, so it follows you to every device and needs no table;
 * the saved session carries it, so it reads offline too.
 */
data class Profile(
    val name: String = "",
    val defaultAccount: String = "momo",
    val hiddenHome: Set<String> = emptySet(),
    /** The bottom bar's middle tabs, in order. */
    val tabs: List<String> = DEFAULT_TABS,
) {
    val firstName get() = name.trim().substringBefore(' ')
    fun shows(card: HomeCard) = card.id !in hiddenHome
}

class ProfileStore(private val supabase: SupabaseClient) {
    val profile: Flow<Profile> = supabase.auth.sessionStatus.map { status ->
        fromMeta(when (status) {
            is SessionStatus.Authenticated -> status.session.user?.userMetadata
            // Offline, the refresh fails but the saved session (and your settings) are still there.
            is SessionStatus.RefreshFailure -> supabase.auth.currentUserOrNull()?.userMetadata
            else -> null
        })
    }

    /** The profile right now, without waiting — for a form's starting values. */
    fun current(): Profile = fromMeta(supabase.auth.currentUserOrNull()?.userMetadata)

    private fun fromMeta(meta: JsonObject?): Profile {
        if (meta == null) return Profile()
        return Profile(
            name = meta.str("display_name") ?: "",
            defaultAccount = meta.str("default_account")?.takeIf { it in listOf("momo", "bank", "cash") } ?: "momo",
            hiddenHome = runCatching { meta["hidden_home"]?.jsonArray?.mapNotNull { (it as? JsonPrimitive)?.content }?.toSet() }.getOrNull() ?: emptySet(),
            tabs = runCatching { meta["tabs"]?.jsonArray?.mapNotNull { (it as? JsonPrimitive)?.content } }.getOrNull()
                ?.filter { id -> TAB_OPTIONS.any { it.first == id } }?.distinct()?.take(3)?.takeIf { it.isNotEmpty() } ?: DEFAULT_TABS,
        )
    }

    /** Save to the account. Needs a connection; the error says so. */
    suspend fun save(p: Profile) {
        supabase.auth.updateUser {
            data = JsonObject(mapOf(
                "display_name" to JsonPrimitive(p.name.trim()),
                "default_account" to JsonPrimitive(p.defaultAccount),
                "hidden_home" to JsonArray(p.hiddenHome.map { JsonPrimitive(it) }),
                "tabs" to JsonArray(p.tabs.map { JsonPrimitive(it) }),
            ))
        }
    }
}

/**
 * Privacy mode: every amount drawn through cedi() shows as asterisks, one per digit (₵*****).
 * Compose state, so flipping it redraws every screen at once.
 */
object Privacy {
    var hidden by mutableStateOf(false)
}
