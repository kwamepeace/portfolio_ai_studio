package com.elvisnkrumah.lifeos.domain.money

import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

/** Budgets, recurring rules and pot recovery, against the behaviour of lib/budgets, lib/recurring, lib/pots. */
class PlanningTest {
    private fun spend(date: String, amount: Double, cat: String?, kind: Kind? = Kind.Expense) =
        Txn("$date-$amount", date, "out", "x", amount, "momo", kind, cat, null, null)

    @Test fun budgetCountsOnlyExpensesInItsWindow() {
        val b = Budget("b", "food", "Food", 300.0, BudgetPeriod.Monthly)
        val today = LocalDate.of(2026, 10, 10)
        val s = budgetStatuses(listOf(b), listOf(
            spend("2026-10-02", 100.0, "food"),
            spend("2026-10-03", 50.0, "food", Kind.Saving),      // saving never counts
            spend("2026-09-30", 80.0, "food"),                   // last month
            spend("2026-10-04", 40.0, "transport"),
        ), today).single()
        assertEquals(100.0, s.spent, 0.0)
        assertEquals(200.0, s.remaining, 0.0)
        // 100 in 10 days of 31 → 310 projected, over 300: on pace to overspend.
        assertEquals(BudgetState.Pace, s.state)
    }

    @Test fun weeklyWindowStartsMonday() {
        val (range, days, elapsed) = periodWindow(BudgetPeriod.Weekly, LocalDate.of(2026, 10, 22)) // a Thursday
        assertEquals(LocalDate.of(2026, 10, 19), range.start)
        assertEquals(7, days)
        assertEquals(4, elapsed)
    }

    private fun rule(cadence: Cadence, day: Int? = null, weekday: Int? = null, last: String? = null, start: String? = null) =
        RecurringRule("r", "Rent", "out", 500.0, Kind.Expense, "housing", "momo", cadence, day, weekday, null, false, true, last, start, null, JsonObject(emptyMap()))

    @Test fun monthlyRuleClampsToShortMonthsAndRespectsLastHandled() {
        val today = LocalDate.of(2026, 3, 5)
        val due = dueItems(listOf(rule(Cadence.Monthly, day = 31, last = "2026-01-31")), today)
        assertEquals(listOf("2026-02-28"), due.map { it.date })
    }

    @Test fun newRuleDoesNotBackfill() {
        val today = LocalDate.of(2026, 10, 22)
        assertTrue(dueItems(listOf(rule(Cadence.Weekly, weekday = 1, start = "2026-10-22")), today).isEmpty())
    }

    @Test fun potRecoveredFromTransferLegsCountsEachPairOnce() {
        fun leg(type: String, account: String, counter: String) =
            Txn("$type", "2026-10-01", type, "MoMo → Laptop", 200.0, account, Kind.Saving, null, null, TransferLeg("t1", if (type == "out") "from" else "to", counter))
        val pots = recoverPots(listOf(leg("out", "momo", "pot:p1"), leg("in", "pot:p1", "momo")), emptyList())
        assertEquals(1, pots.size)
        assertEquals("Laptop", pots[0].label)
        assertEquals(200.0, pots[0].balance, 0.0)
    }
}
