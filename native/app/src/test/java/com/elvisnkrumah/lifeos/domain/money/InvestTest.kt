package com.elvisnkrumah.lifeos.domain.money

import org.junit.Assert.assertEquals
import org.junit.Test

/** Weighted-average cost and realised gains, as lib/trades.ts replays them. */
class InvestTest {
    private fun t(side: String, units: Double, price: Double, fee: Double = 0.0, date: String = "2026-01-01") =
        Trade("$side$date$units", date, side, units, price, fee, null, null)

    @Test fun feesArePartOfCostAndSalesRealiseAgainstAverage() {
        val p = performanceOf(0.0, 0.0, 12.0, listOf(
            t("buy", 10.0, 10.0, fee = 2.0, date = "2026-01-01"),   // cost 102
            t("buy", 10.0, 8.0, date = "2026-02-01"),               // cost 182 for 20 → avg 9.10
            t("sell", 5.0, 11.0, fee = 1.0, date = "2026-03-01"),   // 55 - 1 - 45.5 = 8.5
        ))
        assertEquals(15.0, p.units, 1e-9)
        assertEquals(136.5, p.costBasis, 1e-9)
        assertEquals(9.1, p.avgCost, 1e-9)
        assertEquals(8.5, p.realised, 1e-9)
        assertEquals(180.0, p.marketValue, 1e-9)
    }

    @Test fun sellingMoreThanHeldIsCapped() {
        val p = performanceOf(0.0, 0.0, 5.0, listOf(t("buy", 2.0, 5.0), t("sell", 9.0, 6.0, date = "2026-02-01")))
        assertEquals(0.0, p.units, 0.0)
        assertEquals(2.0, p.realised, 1e-9)
    }

    @Test fun typedHoldingsWithoutALogStillWork() {
        val p = performanceOf(4.0, 2.5, 3.0, emptyList())
        assertEquals(10.0, p.costBasis, 1e-9)
        assertEquals(2.0, p.unrealised, 1e-9)
    }

    @Test fun gseAliases() {
        assertEquals("MTNGH", resolveGseTicker("mtn"))
        assertEquals("ACCESS", resolveGseTicker("Access_Bank"))
        assertEquals("GOIL", resolveGseTicker("GOIL"))
    }
}
