package com.elvisnkrumah.lifeos.domain.money

import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.payload
import com.elvisnkrumah.lifeos.core.data.str
import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.core.data.bool
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.LocalDate
import java.time.temporal.ChronoUnit

/**
 * Recurring rules and the queue of what they're owed — a port of
 * src/lib/recurring.ts. A rule never posts money by itself unless marked
 * autoPost: the default is a due queue you confirm (amount editable) or skip.
 * Either way `lastHandled` moves forward, so nothing is asked twice.
 */

enum class Cadence(val id: String, val label: String) {
    Weekly("weekly", "Weekly"), Monthly("monthly", "Monthly"), Yearly("yearly", "Yearly");
    companion object { fun of(id: String?) = entries.firstOrNull { it.id == id } ?: Monthly }
}

data class RecurringRule(
    val id: String,
    val label: String,
    val type: String,
    val amount: Double,
    val kind: Kind?,
    val category: String?,
    val account: String,
    val cadence: Cadence,
    val dayOfMonth: Int?,
    /** 0 = Sunday, as in JavaScript. */
    val weekday: Int?,
    /** "MM-DD" */
    val monthDay: String?,
    val autoPost: Boolean,
    val active: Boolean,
    val lastHandled: String?,
    val startDate: String?,
    val note: String?,
    /** The full payload, so fields this app doesn't know survive an edit. */
    val raw: JsonObject,
)

data class DueItem(val rule: RecurringRule, val date: String, val overdueDays: Int)

private const val MAX_BACKFILL_DAYS = 75L
private const val MAX_ITEMS_PER_RULE = 3

/** JS getDay(): 0 = Sunday … 6 = Saturday. */
private fun LocalDate.jsDay() = dayOfWeek.value % 7

private fun occurrences(rule: RecurringRule, today: LocalDate): List<String> {
    val floor = listOfNotNull(rule.lastHandled, rule.startDate, today.minusDays(MAX_BACKFILL_DAYS).toString()).max()
    val dates = mutableListOf<String>()
    when (rule.cadence) {
        Cadence.Weekly -> {
            val wd = rule.weekday ?: 1
            var c = today
            while (c.jsDay() != wd) c = c.minusDays(1)
            while (c.toString() > floor && dates.size < MAX_ITEMS_PER_RULE * 2) { dates += c.toString(); c = c.minusDays(7) }
        }
        Cadence.Monthly -> {
            val day = (rule.dayOfMonth ?: 1).coerceIn(1, 31)
            var m = today.withDayOfMonth(1)
            repeat(6) {
                val occ = m.withDayOfMonth(minOf(day, m.lengthOfMonth())).toString()
                if (occ <= today.toString() && occ > floor) dates += occ
                m = m.minusMonths(1)
            }
        }
        Cadence.Yearly -> {
            val (mm, dd) = parseMonthDay(rule.monthDay)
            for (i in 0..1) {
                val first = LocalDate.of(today.year - i, mm, 1)
                val occ = first.withDayOfMonth(minOf(dd, first.lengthOfMonth())).toString()
                if (occ <= today.toString() && occ > floor) dates += occ
            }
        }
    }
    return dates.sorted().takeLast(MAX_ITEMS_PER_RULE)
}

private fun parseMonthDay(s: String?): Pair<Int, Int> {
    val parts = (s ?: "01-01").split("-").map { it.toIntOrNull() ?: 1 }
    return parts.getOrElse(0) { 1 }.coerceIn(1, 12) to parts.getOrElse(1) { 1 }.coerceIn(1, 31)
}

fun dueItems(rules: List<RecurringRule>, today: LocalDate = LocalDate.now()): List<DueItem> =
    rules.filter { it.active }
        .flatMap { r -> occurrences(r, today).map { DueItem(r, it, ChronoUnit.DAYS.between(LocalDate.parse(it), today).toInt()) } }
        .sortedBy { it.date }

fun nextDue(rule: RecurringRule, today: LocalDate = LocalDate.now()): LocalDate = when (rule.cadence) {
    Cadence.Weekly -> { var c = today.plusDays(1); while (c.jsDay() != (rule.weekday ?: 1)) c = c.plusDays(1); c }
    Cadence.Monthly -> {
        val day = (rule.dayOfMonth ?: 1).coerceIn(1, 31)
        (0L..2L).map { today.withDayOfMonth(1).plusMonths(it).let { m -> m.withDayOfMonth(minOf(day, m.lengthOfMonth())) } }
            .firstOrNull { it.isAfter(today) } ?: today
    }
    Cadence.Yearly -> {
        val (mm, dd) = parseMonthDay(rule.monthDay)
        (0..1).map { LocalDate.of(today.year + it, mm, 1).let { f -> f.withDayOfMonth(minOf(dd, f.lengthOfMonth())) } }
            .firstOrNull { it.isAfter(today) } ?: today
    }
}

private val WEEKDAYS = listOf("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
private val MONTHS = listOf("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

fun scheduleLabel(rule: RecurringRule): String = when (rule.cadence) {
    Cadence.Weekly -> "Weekly on ${WEEKDAYS[(rule.weekday ?: 1).coerceIn(0, 6)]}"
    Cadence.Monthly -> {
        val d = rule.dayOfMonth ?: 1
        val suffix = when { d % 10 == 1 && d != 11 -> "st"; d % 10 == 2 && d != 12 -> "nd"; d % 10 == 3 && d != 13 -> "rd"; else -> "th" }
        "Monthly on the $d$suffix"
    }
    Cadence.Yearly -> parseMonthDay(rule.monthDay).let { (m, d) -> "Yearly on $d ${MONTHS[m - 1]}" }
}

class RecurringStore(private val repo: Repo, private val wallet: WalletStore) {
    val rules: Flow<List<RecurringRule>> = repo.observe("recurring").map { rows ->
        rows.mapNotNull { r ->
            val p = r.payload() ?: return@mapNotNull null
            RecurringRule(
                id = r.str("id") ?: return@mapNotNull null,
                label = p.str("label") ?: "Recurring",
                type = p.str("type") ?: "out",
                amount = p.num("amount"),
                kind = Kind.of(p.str("kind")),
                category = p.str("category"),
                account = p.str("account") ?: "momo",
                cadence = Cadence.of(p.str("cadence")),
                dayOfMonth = p.str("dayOfMonth")?.toDoubleOrNull()?.toInt(),
                weekday = p.str("weekday")?.toDoubleOrNull()?.toInt(),
                monthDay = p.str("monthDay"),
                autoPost = p.bool("autoPost"),
                active = p["active"]?.let { (it as? JsonPrimitive)?.content != "false" } ?: true,
                lastHandled = p.str("lastHandled"),
                startDate = p.str("startDate"),
                note = p.str("note"),
                raw = p,
            )
        }.sortedBy { it.label.lowercase() }
    }

    private suspend fun writePayload(id: String, p: JsonObject) =
        repo.update("recurring", id, jsonOf("encrypted_data" to p.toString()))

    /** Move lastHandled forward so this occurrence is never offered again. */
    suspend fun skip(item: DueItem) =
        writePayload(item.rule.id, JsonObject(item.rule.raw + mapOf("lastHandled" to JsonPrimitive(item.date))))

    /** Log the occurrence (dated when it was due) and advance the rule. */
    suspend fun confirm(item: DueItem, amount: Double) {
        val r = item.rule
        wallet.addTransaction(r.type, r.label, amount, r.account, item.date, if (r.type == "out") r.kind ?: Kind.Expense else null, r.category, r.note ?: "")
        skip(item)
    }

    suspend fun save(
        existing: RecurringRule?, label: String, type: String, amount: Double, kind: Kind?, category: String?, account: String,
        cadence: Cadence, dayOfMonth: Int?, weekday: Int?, monthDay: String?, autoPost: Boolean, active: Boolean,
    ) {
        require(label.isNotBlank()) { "Give it a name." }
        require(amount > 0) { "Enter an amount above zero." }
        val fields = buildMap<String, Any?> {
            put("label", label.trim()); put("type", type); put("amount", amount); put("account", account)
            put("cadence", cadence.id); put("autoPost", autoPost); put("active", active)
            if (type == "out") { put("kind", (kind ?: Kind.Expense).id); put("category", category ?: "other") }
            when (cadence) {
                Cadence.Weekly -> put("weekday", weekday ?: 1)
                Cadence.Monthly -> put("dayOfMonth", dayOfMonth ?: 1)
                Cadence.Yearly -> put("monthDay", monthDay ?: "01-01")
            }
        }
        val patch = jsonOf(*fields.toList().toTypedArray())
        if (existing == null) {
            // A new rule starts today (as on the web), so it never backfills months of "missed" payments.
            val p = JsonObject(patch + mapOf("startDate" to JsonPrimitive(LocalDate.now().toString())))
            repo.create("recurring", jsonOf("encrypted_data" to p.toString()))
        } else {
            writePayload(existing.id, JsonObject(existing.raw + patch))
        }
    }

    suspend fun delete(rule: RecurringRule): suspend () -> Unit = repo.removeRestorable("recurring", rule.id)
}
