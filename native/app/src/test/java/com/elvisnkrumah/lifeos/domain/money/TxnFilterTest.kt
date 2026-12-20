package com.elvisnkrumah.lifeos.domain.money

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class TxnFilterTest {
    private val today = LocalDate.of(2026, 10, 25)

    private fun t(
        type: String = "out", amount: Double = 10.0, date: String = "2026-10-20", account: String = "momo",
        category: String? = "food", source: String = "Lunch", transfer: Boolean = false,
    ) = Txn(
        id = "x", date = date, type = type, source = source, amount = amount, account = account,
        kind = null, category = category, note = null,
        transfer = if (transfer) TransferLeg("t", "from", "cash") else null,
    )

    private fun TxnFilter.keeps(x: Txn) = matches(x, today)

    @Test fun emptyFilterKeepsEverything() {
        assertTrue(TxnFilter().keeps(t()))
        assertTrue(TxnFilter().keeps(t(type = "in", category = null)))
        assertFalse(TxnFilter().isActive)
    }

    @Test fun flowSeparatesTransfersFromInAndOut() {
        val move = t(transfer = true)
        assertFalse(TxnFilter(flow = TxnFlow.Out).keeps(move))
        assertTrue(TxnFilter(flow = TxnFlow.Transfers).keeps(move))
        assertTrue(TxnFilter(flow = TxnFlow.In).keeps(t(type = "in")))
        assertFalse(TxnFilter(flow = TxnFlow.In).keeps(t()))
    }

    @Test fun periodsAreInclusiveCalendarWindows() {
        val month = TxnFilter(period = TxnPeriod.ThisMonth)
        assertTrue(month.keeps(t(date = "2026-10-01")))
        assertTrue(month.keeps(t(date = "2026-10-31")))
        assertFalse(month.keeps(t(date = "2026-09-30")))
        val last = TxnFilter(period = TxnPeriod.LastMonth)
        assertTrue(last.keeps(t(date = "2026-09-30")))
        assertFalse(last.keeps(t(date = "2026-10-01")))
        val thirty = TxnFilter(period = TxnPeriod.Last30)
        assertTrue(thirty.keeps(t(date = "2026-09-26")))
        assertFalse(thirty.keeps(t(date = "2026-09-25")))
    }

    @Test fun customRangeMayBeOpenAtEitherEnd() {
        assertTrue(TxnFilter(period = TxnPeriod.Custom, from = "2026-10-01").keeps(t(date = "2026-12-01")))
        assertFalse(TxnFilter(period = TxnPeriod.Custom, to = "2026-10-01").keeps(t(date = "2026-10-02")))
    }

    @Test fun accountsAndAmounts() {
        assertFalse(TxnFilter(accounts = setOf("bank", "cash")).keeps(t(account = "momo")))
        assertTrue(TxnFilter(accounts = setOf("momo")).keeps(t(account = "momo")))
        assertTrue(TxnFilter(minAmount = 10.0, maxAmount = 10.0).keeps(t(amount = 10.0)))
        assertFalse(TxnFilter(minAmount = 50.0).keeps(t(amount = 49.99)))
        assertFalse(TxnFilter(maxAmount = 5.0).keeps(t(amount = 6.0)))
    }

    @Test fun categoriesOnlyMatchSpendingAndGuessOldRows() {
        val food = TxnFilter(categories = setOf("food"))
        assertTrue(food.keeps(t()))
        assertFalse(food.keeps(t(type = "in")))
        assertFalse(food.keeps(t(transfer = true)))
        // A row logged before categories is counted where its budget would count it.
        assertTrue(TxnFilter(categories = setOf("transport")).keeps(t(category = null, source = "Trotro to campus")))
        assertEquals(1, food.extraCount)
    }

    @Test fun searchLooksAtSourceNoteAndCategoryName() {
        assertTrue(TxnFilter(query = "lun").keeps(t()))
        assertTrue(TxnFilter(query = "drink").keeps(t()))
        assertFalse(TxnFilter(query = "rent").keeps(t()))
    }
}
