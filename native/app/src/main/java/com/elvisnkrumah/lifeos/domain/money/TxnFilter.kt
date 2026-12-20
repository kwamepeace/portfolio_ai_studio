package com.elvisnkrumah.lifeos.domain.money

import kotlinx.serialization.Serializable
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters

/** Which way the money went. Transfers between your own accounts are neither in nor out. */
enum class TxnFlow(val label: String) { All("All"), In("Money in"), Out("Money out"), Transfers("Transfers") }

/** A date window, worked out against today so "This month" stays this month. */
enum class TxnPeriod(val label: String) {
    All("All time"), ThisMonth("This month"), LastMonth("Last month"), Last30("Last 30 days"),
    ThisYear("This year"), Custom("Pick dates");

    /** Inclusive yyyy-MM-dd bounds; null means open-ended. */
    fun range(today: LocalDate, from: String?, to: String?): Pair<String?, String?> = when (this) {
        All -> null to null
        ThisMonth -> today.withDayOfMonth(1).toString() to today.with(TemporalAdjusters.lastDayOfMonth()).toString()
        LastMonth -> today.minusMonths(1).let { it.withDayOfMonth(1).toString() to it.with(TemporalAdjusters.lastDayOfMonth()).toString() }
        Last30 -> today.minusDays(29).toString() to today.toString()
        ThisYear -> today.withDayOfYear(1).toString() to today.with(TemporalAdjusters.lastDayOfYear()).toString()
        Custom -> from to to
    }
}

/**
 * Everything the Wallet's transaction list can be narrowed by. Empty sets
 * mean "any". Serializable so the screen can keep it across a rotation.
 */
@Serializable
data class TxnFilter(
    val flow: TxnFlow = TxnFlow.All,
    val period: TxnPeriod = TxnPeriod.All,
    val from: String? = null,
    val to: String? = null,
    val accounts: Set<String> = emptySet(),
    /** Category ids; income and transfers have none, so picking any hides them. */
    val categories: Set<String> = emptySet(),
    val minAmount: Double? = null,
    val maxAmount: Double? = null,
    val query: String = "",
) {
    /** How many filters beyond the flow chips and search are on, for the Filters button. */
    val extraCount get() = listOf(period != TxnPeriod.All, accounts.isNotEmpty(), categories.isNotEmpty(), minAmount != null || maxAmount != null).count { it }
    val isActive get() = flow != TxnFlow.All || extraCount > 0 || query.isNotBlank()

    fun matches(t: Txn, today: LocalDate = LocalDate.now()): Boolean {
        val okFlow = when (flow) {
            TxnFlow.All -> true
            TxnFlow.In -> t.isIn && t.transfer == null
            TxnFlow.Out -> !t.isIn && t.transfer == null
            TxnFlow.Transfers -> t.transfer != null
        }
        if (!okFlow) return false
        val (start, end) = period.range(today, from, to)
        if (start != null && t.date < start) return false
        if (end != null && t.date > end) return false
        if (accounts.isNotEmpty() && t.account !in accounts) return false
        // The same category a budget counts it under, so filters and budgets agree.
        if (categories.isNotEmpty() && (t.isIn || t.transfer != null || categoryOf(t) !in categories)) return false
        if (minAmount != null && t.amount < minAmount) return false
        if (maxAmount != null && t.amount > maxAmount) return false
        val q = query.trim().lowercase()
        return q.isEmpty() || t.source.lowercase().contains(q) || (t.note?.lowercase()?.contains(q) == true) ||
            (category(t.category)?.label?.lowercase()?.contains(q) == true)
    }
}
