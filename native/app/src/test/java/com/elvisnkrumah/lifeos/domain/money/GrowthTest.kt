package com.elvisnkrumah.lifeos.domain.money

import com.elvisnkrumah.lifeos.feature.faith.BookInfo
import com.elvisnkrumah.lifeos.feature.faith.Faith
import com.elvisnkrumah.lifeos.feature.faith.FaithDay
import com.elvisnkrumah.lifeos.feature.faith.FaithSettings
import com.elvisnkrumah.lifeos.feature.faith.planById
import com.elvisnkrumah.lifeos.feature.faith.planDayOn
import com.elvisnkrumah.lifeos.feature.faith.readingFor
import com.elvisnkrumah.lifeos.feature.goals.weekKey
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.LocalDate

/** Reading plans, faith streaks and goal weeks, against lib/faith/plans, store and lib/goals. */
class GrowthTest {
    private val empty = JsonObject(emptyMap())

    @Test fun proverbsInAMonthIsOneChapterADay() {
        val books = listOf(BookInfo("pro", "Proverbs", 31, "OT"))
        val day5 = readingFor(planById("proverbs31"), 5, books)
        assertEquals(listOf(5), day5.map { it.chapter })
    }

    @Test fun planDayCountsFromStart() {
        assertEquals(1, planDayOn("2026-10-22", LocalDate.of(2026, 10, 22)))
        assertEquals(11, planDayOn("2026-10-12", LocalDate.of(2026, 10, 22)))
    }

    @Test fun streakForgivesAnUnfinishedToday() {
        fun day(d: String, prayed: Boolean) = FaithDay("id$d", d, mapOf("prayer" to prayed), emptyList(), null, false, empty)
        val days = listOf(day("2026-10-19", true), day("2026-10-20", true), day("2026-10-21", true), day("2026-10-22", false)).associateBy { it.date }
        val faith = Faith(FaithSettings(null, "kjv", "year", "2026-01-01", 0.1, listOf("prayer"), empty), days, emptyList())
        assertEquals(3, faith.streak({ it.habits["prayer"] == true }, LocalDate.of(2026, 10, 22)))
    }

    @Test fun weeksStartOnMonday() {
        assertEquals("2026-10-19", weekKey(LocalDate.of(2026, 10, 25)))   // Sunday belongs to the week before
        assertEquals("2026-10-26", weekKey(LocalDate.of(2026, 10, 26)))
    }
}
