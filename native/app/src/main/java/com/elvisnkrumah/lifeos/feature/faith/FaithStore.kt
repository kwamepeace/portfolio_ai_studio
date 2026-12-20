package com.elvisnkrumah.lifeos.feature.faith

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Bedtime
import androidx.compose.material.icons.automirrored.rounded.DirectionsRun
import androidx.compose.material.icons.rounded.Favorite
import androidx.compose.material.icons.rounded.LocalDining
import androidx.compose.material.icons.automirrored.rounded.MenuBook
import androidx.compose.material.icons.rounded.MusicNote
import androidx.compose.material.icons.rounded.PhonelinkErase
import androidx.compose.material.icons.rounded.School
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.SelfImprovement
import androidx.compose.material.icons.rounded.VolunteerActivism
import androidx.compose.material.icons.rounded.WaterDrop
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.core.data.payload
import com.elvisnkrumah.lifeos.core.data.str
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import java.time.Instant
import java.time.LocalDate
import java.time.temporal.ChronoUnit

/**
 * The faith module's one synced table, `faith`, as in src/lib/faith/store.ts:
 * the payload's `kind` says what each row is —
 *   settings  one row: translation, reading plan, tithe rate, tracked habits
 *   day       one row per date: habits ticked, chapters read, reflection
 *   prayer    one row per request, open or answered
 * Every write keeps the fields it doesn't touch, so the web app's data survives.
 */

data class Habit(val id: String, val label: String, val icon: ImageVector, val color: Color, val why: String)

val HABITS = listOf(
    Habit("prayer", "Prayer", Icons.Rounded.SelfImprovement, Color(0xFF6383FF), "Pray without ceasing — 1 Thess 5:17"),
    Habit("scripture", "Scripture", Icons.AutoMirrored.Rounded.MenuBook, Color(0xFF8B5CF6), "Your word is a lamp to my feet — Ps 119:105"),
    Habit("worship", "Worship", Icons.Rounded.MusicNote, Color(0xFFEC4899), "Sing to the Lord a new song — Ps 96:1"),
    Habit("fasting", "Fasting", Icons.Rounded.LocalDining, Color(0xFFF59E0B), "When you fast… your Father will reward you — Matt 6:17–18"),
    Habit("purity", "Purity", Icons.Rounded.Shield, Color(0xFF14B8A6), "Blessed are the pure in heart — Matt 5:8"),
    Habit("gratitude", "Gratitude", Icons.Rounded.Favorite, Color(0xFFF43F5E), "In everything give thanks — 1 Thess 5:18"),
    Habit("exercise", "Exercise", Icons.AutoMirrored.Rounded.DirectionsRun, Color(0xFF22C55E), "Your body is a temple of the Holy Spirit — 1 Cor 6:19"),
    Habit("sleep", "Slept 7h+", Icons.Rounded.Bedtime, Color(0xFF0EA5E9), "He gives to His beloved sleep — Ps 127:2"),
    Habit("water", "Water & food", Icons.Rounded.WaterDrop, Color(0xFF06B6D4), "Whether you eat or drink, do all to the glory of God — 1 Cor 10:31"),
    Habit("study", "Deep study", Icons.Rounded.School, Color(0xFFA855F7), "Study to show yourself approved — 2 Tim 2:15"),
    Habit("noscroll", "No doomscroll", Icons.Rounded.PhonelinkErase, Color(0xFF64748B), "Redeeming the time — Eph 5:16"),
    Habit("kindness", "Act of kindness", Icons.Rounded.VolunteerActivism, Color(0xFF10B981), "Be kind to one another — Eph 4:32"),
)
val HABIT_BY_ID = HABITS.associateBy { it.id }
val DEFAULT_HABITS = listOf("prayer", "scripture", "worship", "purity", "exercise", "sleep")

val PRAYER_CATEGORIES = listOf("Family", "Health", "Studies & work", "Finances", "Church", "Friends", "Nation", "Myself")

data class FaithSettings(val rowId: String?, val translation: String, val planId: String, val planStart: String, val titheRate: Double, val habits: List<String>, val raw: JsonObject)

data class FaithDay(val rowId: String?, val date: String, val habits: Map<String, Boolean>, val read: List<String>, val reflection: String?, val actDone: Boolean, val raw: JsonObject) {
    val score get() = habits.values.count { it } + read.size + if (reflection.isNullOrBlank()) 0 else 1
}

data class Prayer(
    val id: String, val title: String, val detail: String?, val category: String, val status: String,
    val created: String, val prayedCount: Int, val lastPrayed: String?, val answeredAt: String?, val answer: String?, val raw: JsonObject,
) { val answered get() = status == "answered" }

data class Faith(val settings: FaithSettings, val days: Map<String, FaithDay>, val prayers: List<Prayer>) {
    /** Every chapter ever marked read, as "book:chapter". */
    val everRead: Set<String> by lazy { days.values.flatMapTo(mutableSetOf()) { it.read } }
    fun day(date: String) = days[date] ?: FaithDay(null, date, emptyMap(), emptyList(), null, false, JsonObject(emptyMap()))

    /** Consecutive days, ending today (or yesterday if today isn't done yet), where [hit] holds. */
    fun streak(hit: (FaithDay) -> Boolean, from: LocalDate = LocalDate.now()): Int {
        var d = from
        if (days[d.toString()]?.let(hit) != true) d = d.minusDays(1)
        var n = 0
        while (days[d.toString()]?.let(hit) == true) { n++; d = d.minusDays(1) }
        return n
    }
}

fun passageKey(book: String, chapter: Int) = "$book:$chapter"

private fun JsonObject.strList(key: String): List<String> =
    runCatching { this[key]?.jsonArray?.mapNotNull { (it as? JsonPrimitive)?.content } }.getOrNull() ?: emptyList()

class FaithStore(private val repo: Repo) {
    private val writes = Mutex()

    val faith: Flow<Faith> = repo.observe("faith").map { rows -> parse(rows) }

    private fun parse(rows: List<JsonObject>): Faith {
        var settings: FaithSettings? = null
        val days = mutableMapOf<String, FaithDay>()
        val prayers = mutableListOf<Prayer>()
        for (row in rows) {
            val id = row.str("id") ?: continue
            val p = row.payload() ?: continue
            when (p.str("kind")) {
                "settings" -> settings = FaithSettings(
                    id, p.str("translation") ?: "kjv", p.str("planId") ?: "year", p.str("planStart") ?: LocalDate.now().toString(),
                    p.num("titheRate").takeIf { it > 0 } ?: 0.1, p.strList("habits").ifEmpty { DEFAULT_HABITS }, p,
                )
                "day" -> {
                    val date = p.str("date") ?: continue
                    val habits = runCatching { p["habits"]?.jsonObject?.mapValues { (it.value as? JsonPrimitive)?.content == "true" } }.getOrNull() ?: emptyMap()
                    val day = FaithDay(id, date, habits, p.strList("read"), p.str("reflection"), p.str("actDone") == "true", p)
                    // A duplicate from another device: keep the fuller one, as the web does.
                    if ((days[date]?.score ?: -1) < day.score) days[date] = day
                }
                "prayer" -> prayers += Prayer(
                    id, p.str("title") ?: "", p.str("detail"), p.str("category") ?: "Myself", p.str("status") ?: "open",
                    p.str("created") ?: "", p.num("prayedCount").toInt(), p.str("lastPrayed"), p.str("answeredAt"), p.str("answer"), p,
                )
            }
        }
        prayers.sortByDescending { it.answeredAt ?: it.created }
        return Faith(
            settings ?: FaithSettings(null, "kjv", "year", LocalDate.now().toString(), 0.1, DEFAULT_HABITS, JsonObject(emptyMap())),
            days, prayers,
        )
    }

    private suspend fun current(): Faith = parse(repo.list("faith"))

    suspend fun saveSettings(patch: Map<String, Any?>) = writes.withLock {
        val s = current().settings
        val base = if (s.rowId == null) jsonOf(
            "kind" to "settings", "translation" to s.translation, "planId" to s.planId, "planStart" to s.planStart,
            "titheRate" to s.titheRate, "habits" to s.habits,
        ) else s.raw
        val next = JsonObject(base + jsonOf(*patch.toList().toTypedArray()) + mapOf("kind" to JsonPrimitive("settings")))
        if (s.rowId != null) repo.update("faith", s.rowId, jsonOf("encrypted_data" to next.toString()))
        else repo.create("faith", jsonOf("encrypted_data" to next.toString()))
    }

    /**
     * Change one day. Serialised through a lock and re-read each time, so two
     * quick taps both land and a day row is never created twice.
     */
    suspend fun updateDay(date: String, change: (FaithDay) -> Map<String, Any?>) = writes.withLock {
        val day = current().day(date)
        val base = if (day.rowId == null) jsonOf("kind" to "day", "date" to date, "habits" to emptyMap<String, Boolean>(), "read" to emptyList<String>()) else day.raw
        val next = JsonObject(base + jsonOf(*change(day).toList().toTypedArray()))
        if (day.rowId != null) repo.update("faith", day.rowId, jsonOf("encrypted_data" to next.toString()))
        else repo.create("faith", jsonOf("encrypted_data" to next.toString()))
    }

    suspend fun toggleHabit(date: String, habit: String) = updateDay(date) { d ->
        mapOf("habits" to d.habits + (habit to !(d.habits[habit] ?: false)))
    }

    suspend fun setRead(date: String, key: String, read: Boolean) = updateDay(date) { d ->
        mapOf("read" to if (read) (d.read + key).distinct() else d.read - key)
    }

    suspend fun setActDone(date: String, done: Boolean) = updateDay(date) { mapOf("actDone" to done) }
    suspend fun setReflection(date: String, text: String) = updateDay(date) { mapOf("reflection" to text.trim().ifEmpty { null }) }

    suspend fun addPrayer(title: String, detail: String?, category: String) {
        val p = jsonOf(
            "kind" to "prayer", "title" to title.trim(), "detail" to detail?.trim()?.ifEmpty { null }, "category" to category,
            "status" to "open", "created" to Instant.now().toString(), "prayedCount" to 0,
        )
        repo.create("faith", jsonOf("encrypted_data" to p.toString()))
    }

    private suspend fun patchPrayer(p: Prayer, patch: Map<String, Any?>) =
        repo.update("faith", p.id, jsonOf("encrypted_data" to JsonObject(p.raw + jsonOf(*patch.toList().toTypedArray())).toString()))

    suspend fun prayed(p: Prayer) = patchPrayer(p, mapOf("prayedCount" to p.prayedCount + 1, "lastPrayed" to LocalDate.now().toString()))
    suspend fun answered(p: Prayer, answer: String) = patchPrayer(p, mapOf("status" to "answered", "answeredAt" to LocalDate.now().toString(), "answer" to answer.trim().ifEmpty { null }))
    suspend fun reopen(p: Prayer) = patchPrayer(p, mapOf("status" to "open", "answeredAt" to null))
    suspend fun deletePrayer(p: Prayer) = repo.remove("faith", p.id)
}

/** Reading plans, generated from the book index (lib/faith/plans.ts): chapters split evenly over the days. */
data class Plan(val id: String, val name: String, val blurb: String, val days: Int, val books: (List<BookInfo>) -> List<String>)

val PLANS = listOf(
    Plan("year", "Bible in a year", "Genesis to Revelation, about 3–4 chapters a day.", 365) { all -> all.map { it.id } },
    Plan("nt90", "New Testament in 90 days", "Matthew to Revelation, about 3 chapters a day.", 90) { all -> all.filter { it.testament == "NT" }.map { it.id } },
    Plan("gospels30", "The Gospels in 30 days", "Walk with Jesus through Matthew, Mark, Luke and John.", 30) { listOf("mat", "mar", "luk", "joh") },
    Plan("wisdom", "Proverbs & Psalms (60 days)", "Wisdom for decisions and words for prayer.", 60) { listOf("pro", "psa") },
    Plan("proverbs31", "Proverbs in a month", "One chapter a day — the date is the chapter.", 31) { listOf("pro") },
)

fun planById(id: String) = PLANS.firstOrNull { it.id == id } ?: PLANS[0]

fun readingFor(plan: Plan, day: Int, all: List<BookInfo>): List<Passage> {
    val byId = all.associateBy { it.id }
    val chapters = plan.books(all).flatMap { id -> byId[id]?.let { b -> (1..b.chapters).map { Passage(id, it) } } ?: emptyList() }
    if (chapters.isEmpty()) return emptyList()
    val d = day.coerceIn(1, plan.days)
    val start = ((d - 1).toLong() * chapters.size / plan.days).toInt()
    val end = (d.toLong() * chapters.size / plan.days).toInt()
    return chapters.subList(start, maxOf(end, start + 1).coerceAtMost(chapters.size))
}

fun planDayOn(start: String, today: LocalDate = LocalDate.now()): Int =
    (runCatching { ChronoUnit.DAYS.between(LocalDate.parse(start), today).toInt() }.getOrDefault(0)) + 1
