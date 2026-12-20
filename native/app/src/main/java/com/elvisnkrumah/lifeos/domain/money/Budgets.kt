package com.elvisnkrumah.lifeos.domain.money

import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.core.data.payload
import com.elvisnkrumah.lifeos.core.data.str
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters
import kotlin.math.roundToInt

/**
 * Spending caps, per category or across everything, over a day, week or
 * month — a port of src/lib/budgets.ts. Only `kind: expense` counts; money
 * saved or invested never eats into a budget.
 */

const val TOTAL_BUDGET = "__total__"

enum class BudgetPeriod(val id: String, val label: String, val per: String) {
    Daily("daily", "Daily", "a day"), Weekly("weekly", "Weekly", "a week"), Monthly("monthly", "Monthly", "a month");
    companion object { fun of(id: String?) = entries.firstOrNull { it.id == id } ?: Monthly }
}

data class Budget(val id: String, val category: String, val label: String, val limit: Double, val period: BudgetPeriod)

enum class BudgetState { Ok, Tight, Pace, Over }

data class BudgetStatus(
    val budget: Budget,
    val spent: Double,
    val remaining: Double,
    val usedPct: Int,
    val projected: Double,
    val daysLeft: Int,
    val dailyAllowance: Double,
    val state: BudgetState,
) {
    val isTotal get() = budget.category == TOTAL_BUDGET

    /** One line saying where it stands, as budgetMessage() on the web. */
    fun message(): String {
        val left = "$daysLeft day${if (daysLeft == 1) "" else "s"} left"
        if (budget.period == BudgetPeriod.Daily) return when {
            state == BudgetState.Over -> "${cedi(remaining)} over today's ${cedi(budget.limit)}"
            usedPct >= 80 -> "${cedi(remaining)} left of today's ${cedi(budget.limit)}"
            else -> "${cedi(remaining)} left today"
        }
        return when (state) {
            BudgetState.Over -> "${cedi(remaining)} over with $left"
            BudgetState.Pace -> "On pace for ${cedi(projected)}, ${cedi(projected - budget.limit)} over. Keep to ${cedi(dailyAllowance)}/day."
            BudgetState.Tight -> "${cedi(remaining)} left for $left (${cedi(dailyAllowance)}/day)"
            BudgetState.Ok -> "${cedi(remaining)} left of ${cedi(budget.limit)} ${budget.period.per}"
        }
    }
}

/** The category a transaction counts against, guessing for rows logged before categories. */
fun categoryOf(t: Txn): String = t.category ?: guessCategory(t.source, t.note) ?: "other"

/** The window a period covers and how far into it [today] is. Weeks run Monday to Sunday. */
fun periodWindow(period: BudgetPeriod, today: LocalDate): Triple<ClosedRange<LocalDate>, Int, Int> = when (period) {
    BudgetPeriod.Daily -> Triple(today..today, 1, 1)
    BudgetPeriod.Weekly -> {
        val start = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
        Triple(start..start.plusDays(6), 7, today.dayOfWeek.value)
    }
    BudgetPeriod.Monthly -> {
        val len = today.lengthOfMonth()
        Triple(today.withDayOfMonth(1)..today.withDayOfMonth(len), len, today.dayOfMonth)
    }
}

fun budgetStatuses(budgets: List<Budget>, txns: List<Txn>, today: LocalDate = LocalDate.now()): List<BudgetStatus> = budgets.map { b ->
    val (window, daysInPeriod, elapsed) = periodWindow(b.period, today)
    val from = window.start.toString(); val to = window.endInclusive.toString()
    val spent = round2(txns.filter { t ->
        t.date.isNotEmpty() && t.date >= from && t.date <= to && t.isSpending &&
            (b.category == TOTAL_BUDGET || categoryOf(t) == b.category) && t.amount > 0
    }.sumOf { it.amount })
    val remaining = round2(b.limit - spent)
    val usedPct = if (b.limit > 0) ((spent / b.limit) * 100).roundToInt() else 0
    val projected = if (elapsed > 0) round2(spent / elapsed * daysInPeriod) else 0.0
    val daysLeft = maxOf(daysInPeriod - elapsed, 0)
    val state = when {
        remaining < 0 -> BudgetState.Over
        b.period != BudgetPeriod.Daily && projected > b.limit -> BudgetState.Pace
        usedPct >= 80 -> BudgetState.Tight
        else -> BudgetState.Ok
    }
    BudgetStatus(b, spent, remaining, usedPct, projected, daysLeft, if (remaining > 0 && daysLeft > 0) round2(remaining / daysLeft) else 0.0, state)
}

class BudgetStore(private val repo: Repo) {
    val budgets: Flow<List<Budget>> = repo.observe("budgets").map { rows ->
        rows.mapNotNull { r ->
            val p = r.payload() ?: return@mapNotNull null
            if (p.str("recordType") != null) return@mapNotNull null
            Budget(r.str("id") ?: return@mapNotNull null, p.str("category") ?: return@mapNotNull null, p.str("label") ?: "", p.num("limit"), BudgetPeriod.of(p.str("period")))
        }
    }

    private fun payload(category: String, limit: Double, period: BudgetPeriod) = jsonOf(
        "category" to category,
        "label" to if (category == TOTAL_BUDGET) "All spending" else (category(category)?.label ?: category),
        "limit" to limit,
        "period" to period.id,
    ).toString()

    suspend fun save(existing: Budget?, category: String, limit: Double, period: BudgetPeriod) {
        require(limit > 0) { "Enter a limit above zero." }
        if (existing == null) repo.create("budgets", jsonOf("encrypted_data" to payload(category, limit, period)))
        else repo.update("budgets", existing.id, jsonOf("encrypted_data" to payload(category, limit, period)))
    }

    suspend fun delete(b: Budget): suspend () -> Unit = repo.removeRestorable("budgets", b.id)
}
