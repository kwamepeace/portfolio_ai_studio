package com.elvisnkrumah.lifeos.domain.money

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The same rules as src/lib/money.ts; if one side changes, both must. */
class MoneyTest {
    private fun t(type: String, amount: Double, kind: Kind? = null, transfer: Boolean = false) = Txn(
        id = "x", date = "2026-10-01", type = type, source = "s", amount = amount, account = "momo",
        kind = kind, category = null, note = null,
        transfer = if (transfer) TransferLeg("t", if (type == "out") "from" else "to", "cash") else null,
    )

    @Test fun savingIsNotSpending() {
        val f = cashFlow(listOf(t("in", 1000.0), t("out", 200.0, Kind.Expense), t("out", 300.0, Kind.Saving), t("out", 100.0, Kind.Investment)))
        assertEquals(1000.0, f.income, 0.0)
        assertEquals(200.0, f.spending, 0.0)
        assertEquals(300.0, f.saved, 0.0)
        assertEquals(800.0, f.surplus, 0.0)
        assertEquals(400.0, f.netLiquidChange, 0.0)
        assertEquals(40, f.savingsRatePct)
    }

    @Test fun transfersAreNeitherIncomeNorSpending() {
        val f = cashFlow(listOf(t("out", 50.0, transfer = true), t("in", 50.0, transfer = true)))
        assertEquals(0.0, f.income, 0.0)
        assertEquals(0.0, f.spending, 0.0)
        assertNull(f.savingsRatePct)
    }

    @Test fun oldRowsWithoutKindCountAsExpense() {
        assertEquals(75.0, cashFlow(listOf(t("out", 75.0))).spending, 0.0)
    }

    @Test fun investmentReturnsAreNotEarnings() {
        val f = cashFlow(listOf(t("in", 120.0, Kind.InvestmentReturn)))
        assertEquals(0.0, f.income, 0.0)
        assertEquals(120.0, f.investmentReturns, 0.0)
    }

    @Test fun maskShowsOneAsteriskPerDigit() {
        assertEquals("₵**", masked(23.0))
        assertEquals("₵*****", masked(24000.0))
        assertEquals("₵*", masked(0.5))
        assertEquals("₵***", masked(-120.75))
    }

    @Test fun categoryGuessPrefersLongerHints() {
        assertEquals("connectivity", guessCategory("MTN data bundle"))
        assertEquals("transport", guessCategory("trotro to campus"))
        assertNull(guessCategory("zzz"))
    }
}
