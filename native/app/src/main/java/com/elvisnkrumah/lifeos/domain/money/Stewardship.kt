package com.elvisnkrumah.lifeos.domain.money

import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.core.data.payload
import com.elvisnkrumah.lifeos.core.data.str
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.JsonObject
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Biblical Stewardship & Budgeting Engine — Kotlin port of src/lib/stewardship.ts.
 * Syncs seamlessly with the web app via `recordType == "stewardship_plan"` in `budgets`.
 */

enum class PotRole(val id: String, val label: String, val shortLabel: String, val note: String) {
    Granary("granary", "Granary (Rations)", "Granary", "Protected 3–6 month survival buffer. Hard wall against non-emergencies."),
    Sinking("sinking", "Sinking Fund", "Sinking", "Planned 1–5 year expenses like rent advances, laptops, or fees."),
    Seed("seed", "Seed Reserve", "Seed", "Capital waiting to be deployed into productive investments.");

    companion object {
        fun of(id: String?): PotRole? = entries.firstOrNull { it.id == id }
    }
}

fun inferPotRole(label: String, explicit: String? = null): PotRole {
    PotRole.of(explicit)?.let { return it }
    val l = label.lowercase()
    if (listOf("emergency", "granary", "buffer", "rainy", "safety", "ration", "backup").any { l.contains(it) }) return PotRole.Granary
    if (listOf("seed", "invest", "stock", "tbill", "t-bill", "capital", "broker", "portfolio").any { l.contains(it) }) return PotRole.Seed
    return PotRole.Sinking
}

data class StewardshipPlan(
    val baselineIncome: Double = 4000.0,
    val futureIncome: Double = 6500.0,
    val givingPct: Int = 10,
    val savingsPct: Int = 20,
    val livingCeilingPct: Int = 70,
    val fixedCapPct: Int = 50,
    val raiseSeedPct: Int = 60,
    val raiseGivingPct: Int = 10,
    val raiseLifestylePct: Int = 30,
    val starterMonths: Int = 1,
    val granaryMonths: Int = 6,
    val annualYieldPct: Double = 12.0,
    val rentAnnual: Double = 6000.0,
    val rentRenewalYears: Int = 1,
    val rentMonthsUntilDue: Int = 12,
    val taxReservePct: Double = 0.0,
    val highCostDebtFirst: Boolean = true,
    val startYear: Int = 2027,
    val projectionYears: Int = 6,
)

data class PaydaySplit(
    val grossAmount: Double,
    val taxReserve: Double,
    val netAmount: Double,
    val baseAmount: Double,
    val excessAmount: Double,
    val isSeasonOfPlenty: Boolean,
    val giving: Double,
    val granaryAndSeed: Double,
    val livingCeiling: Double,
    val fixedEssentialsMax: Double,
    val flexibleLivingMax: Double,
    val givingPct: Int,
    val savingsPct: Int,
    val livingPct: Int,
)

enum class GuardrailHealth { Healthy, Watch, Over }

data class FixedCostGuardrail(
    val referenceIncome: Double,
    val fixedSpent: Double,
    val flexibleSpent: Double,
    val givingSpent: Double,
    val totalLivingSpent: Double,
    val fixedPct: Int,
    val flexiblePct: Int,
    val livingPct: Int,
    val givingPct: Int,
    val fixedCapAmount: Double,
    val livingCapAmount: Double,
    val fixedHeadroom: Double,
    val livingHeadroom: Double,
    val fixedStatus: GuardrailHealth,
    val livingStatus: GuardrailHealth,
)

enum class RungStatus { Done, Active, Upcoming, Skipped }

data class LadderRung(
    val step: Int,
    val title: String,
    val subtitle: String,
    val scripture: String,
    val status: RungStatus,
    val progressPct: Int,
    val current: Double,
    val target: Double,
    val summary: String,
)

data class DebtSprintPlan(
    val debtAmount: Double,
    val standardMonthly: Double,
    val standardMonths: Int,
    val sprintMonthly: Double,
    val sprintMonths: Int,
    val sprintWeeks: Int,
    val recommendDebtFirst: Boolean,
)

data class FinancialLadderStatus(
    val activeStep: Int,
    val rungs: List<LadderRung>,
    val debtSprint: DebtSprintPlan?,
    val starterTarget: Double,
    val granaryThreeMonthTarget: Double,
    val granaryFullTarget: Double,
    val granaryMonthsCovered: Double,
) {
    val activeRung: LadderRung get() = rungs.firstOrNull { it.step == activeStep } ?: rungs.first()
}

data class RentSinkingFund(
    val totalNeeded: Double,
    val remaining: Double,
    val monthlySetAside: Double,
    val pctFunded: Int,
)

fun calculatePaydaySplit(grossAmount: Double, plan: StewardshipPlan = StewardshipPlan()): PaydaySplit {
    val gross = max(0.0, grossAmount)
    val taxRate = plan.taxReservePct.coerceIn(0.0, 50.0) / 100.0
    val taxReserve = round2(gross * taxRate)
    val netAmount = round2(gross - taxReserve)

    val baseline = max(0.0, plan.baselineIncome)
    val baseAmount = if (baseline > 0.0) min(netAmount, baseline) else netAmount
    val excessAmount = if (baseline > 0.0) max(0.0, netAmount - baseline) else 0.0

    val baseGiving = baseAmount * (plan.givingPct / 100.0)
    val baseSavings = baseAmount * (plan.savingsPct / 100.0)
    val baseLiving = baseAmount - baseGiving - baseSavings

    val excessGiving = excessAmount * (plan.raiseGivingPct / 100.0)
    val excessSeed = excessAmount * (plan.raiseSeedPct / 100.0)
    val excessLiving = excessAmount - excessGiving - excessSeed

    val giving = round2(baseGiving + excessGiving)
    val granaryAndSeed = round2(baseSavings + excessSeed)
    val livingCeiling = round2(max(0.0, baseLiving + excessLiving))
    val fixedEssentialsMax = round2(min(livingCeiling, netAmount * (plan.fixedCapPct / 100.0)))
    val flexibleLivingMax = round2(max(0.0, livingCeiling - fixedEssentialsMax))

    return PaydaySplit(
        grossAmount = round2(gross),
        taxReserve = taxReserve,
        netAmount = netAmount,
        baseAmount = round2(baseAmount),
        excessAmount = round2(excessAmount),
        isSeasonOfPlenty = excessAmount > 0.0,
        giving = giving,
        granaryAndSeed = granaryAndSeed,
        livingCeiling = livingCeiling,
        fixedEssentialsMax = fixedEssentialsMax,
        flexibleLivingMax = flexibleLivingMax,
        givingPct = if (netAmount > 0) ((giving / netAmount) * 100).roundToInt() else plan.givingPct,
        savingsPct = if (netAmount > 0) ((granaryAndSeed / netAmount) * 100).roundToInt() else plan.savingsPct,
        livingPct = if (netAmount > 0) ((livingCeiling / netAmount) * 100).roundToInt() else plan.livingCeilingPct,
    )
}

fun evaluateFixedCostGuardrail(
    txns: Iterable<Txn>,
    referenceIncome: Double,
    plan: StewardshipPlan = StewardshipPlan(),
): FixedCostGuardrail {
    var fixed = 0.0
    var flexible = 0.0
    var giving = 0.0
    for (t in txns) {
        if (!t.isSpending || t.amount <= 0) continue
        when (categoryBucket(categoryOf(t))) {
            BudgetBucket.Giving -> giving += t.amount
            BudgetBucket.Fixed -> fixed += t.amount
            BudgetBucket.Flexible -> flexible += t.amount
        }
    }
    val fixedSpent = round2(fixed)
    val flexibleSpent = round2(flexible)
    val givingSpent = round2(giving)
    val totalLivingSpent = round2(fixedSpent + flexibleSpent)
    val ref = max(0.0, if (referenceIncome > 0) referenceIncome else plan.baselineIncome)
    val fixedCap = round2(ref * (plan.fixedCapPct / 100.0))
    val livingCap = round2(ref * (plan.livingCeilingPct / 100.0))
    val fixedPct = if (ref > 0) ((fixedSpent / ref) * 100).roundToInt() else 0
    val flexiblePct = if (ref > 0) ((flexibleSpent / ref) * 100).roundToInt() else 0
    val livingPct = if (ref > 0) ((totalLivingSpent / ref) * 100).roundToInt() else 0
    val givingPct = if (ref > 0) ((givingSpent / ref) * 100).roundToInt() else 0

    val fixedStatus = when {
        fixedSpent > fixedCap -> GuardrailHealth.Over
        fixedPct >= plan.fixedCapPct - 5 -> GuardrailHealth.Watch
        else -> GuardrailHealth.Healthy
    }
    val livingStatus = when {
        totalLivingSpent > livingCap -> GuardrailHealth.Over
        livingPct >= plan.livingCeilingPct - 5 -> GuardrailHealth.Watch
        else -> GuardrailHealth.Healthy
    }
    return FixedCostGuardrail(
        referenceIncome = round2(ref),
        fixedSpent = fixedSpent,
        flexibleSpent = flexibleSpent,
        givingSpent = givingSpent,
        totalLivingSpent = totalLivingSpent,
        fixedPct = fixedPct,
        flexiblePct = flexiblePct,
        livingPct = livingPct,
        givingPct = givingPct,
        fixedCapAmount = fixedCap,
        livingCapAmount = livingCap,
        fixedHeadroom = round2(fixedCap - fixedSpent),
        livingHeadroom = round2(livingCap - totalLivingSpent),
        fixedStatus = fixedStatus,
        livingStatus = livingStatus,
    )
}

fun evaluateFinancialLadder(
    monthlyLivingCost: Double,
    consumerDebt: Double,
    granaryBalance: Double,
    sinkingBalance: Double,
    seedCapital: Double,
    monthlyIncome: Double,
    monthlySetAside: Double,
    monthlyGiving: Double,
    plan: StewardshipPlan = StewardshipPlan(),
): FinancialLadderStatus {
    val living = max(1.0, if (monthlyLivingCost > 0) monthlyLivingCost else (plan.baselineIncome * (plan.livingCeilingPct / 100.0)))
    val starterTarget = round2(living * max(1, plan.starterMonths))
    val granaryThreeMonthTarget = round2(living * 3)
    val granaryFullTarget = round2(living * max(3, plan.granaryMonths))
    val granary = max(0.0, granaryBalance)
    val debt = max(0.0, consumerDebt)
    val granaryMonthsCovered = round2(granary / living)

    val baseSurplus = max(200.0, round2(plan.baselineIncome * (plan.savingsPct / 100.0)))
    val sprintExtra = min(round2(plan.baselineIncome * 0.05), 300.0)
    val sprintMonthly = round2(baseSurplus + sprintExtra)
    val debtSprint = if (debt > 0) {
        DebtSprintPlan(
            debtAmount = round2(debt),
            standardMonthly = baseSurplus,
            standardMonths = max(1, ceil(debt / baseSurplus).toInt()),
            sprintMonthly = sprintMonthly,
            sprintMonths = max(1, ceil(debt / sprintMonthly).toInt()),
            sprintWeeks = max(1, ceil((debt / sprintMonthly) * 4.33).toInt()),
            recommendDebtFirst = plan.highCostDebtFirst && debt <= starterTarget,
        )
    } else null

    val refIncome = if (monthlyIncome > 0) monthlyIncome else plan.baselineIncome
    val seedRatePct = if (refIncome > 0) ((monthlySetAside / refIncome) * 100).roundToInt() else 0
    val givingRatePct = if (refIncome > 0) ((monthlyGiving / refIncome) * 100).roundToInt() else 0

    val step1Done = granary >= starterTarget
    val step2Done = debt <= 0.0
    val step3Done = granary >= granaryThreeMonthTarget
    val step4Done = seedCapital > 0.0 && seedRatePct >= 15
    val step5Done = sinkingBalance > 0.0
    val step6Done = step3Done && step4Done && givingRatePct > plan.givingPct

    val activeStep = when {
        debtSprint?.recommendDebtFirst == true && !step2Done -> 2
        !step1Done -> 1
        !step2Done -> 2
        !step3Done -> 3
        !step4Done -> 4
        !step5Done -> 5
        else -> 6
    }

    fun pct(cur: Double, tgt: Double): Int =
        if (tgt <= 0.0) 100 else ((cur / tgt) * 100).roundToInt().coerceIn(0, 100)

    fun statusFor(step: Int, done: Boolean, skipped: Boolean = false): RungStatus = when {
        skipped -> RungStatus.Skipped
        done && step != activeStep -> RungStatus.Done
        step == activeStep -> RungStatus.Active
        done -> RungStatus.Done
        else -> RungStatus.Upcoming
    }

    val rungs = listOf(
        LadderRung(
            step = 1,
            title = "Starter Buffer",
            subtitle = "${plan.starterMonths} month of bare-bones essentials",
            scripture = "1 Timothy 5:8",
            status = statusFor(1, step1Done),
            progressPct = pct(granary, starterTarget),
            current = round2(granary),
            target = starterTarget,
            summary = if (step1Done) "Starter buffer covered (%.1f mo liquid).".format(granaryMonthsCovered)
            else "Need ${cedi(round2(starterTarget - granary))} more in your Granary pot.",
        ),
        LadderRung(
            step = 2,
            title = "Eliminate Consumer Debt",
            subtitle = if (debtSprint?.recommendDebtFirst == true) "Smart exception: clear high-cost mobile debt first"
            else "Pause aggressive investing until cleared",
            scripture = "Proverbs 22:7",
            status = statusFor(2, step2Done, debt <= 0.0 && activeStep > 2),
            progressPct = if (debt <= 0.0) 100 else 0,
            current = 0.0,
            target = round2(debt),
            summary = if (debt <= 0.0) "Debt-free — zero interest drain."
            else "${cedi(debt)} remaining · ~${debtSprint!!.sprintWeeks} wks on sprint (${cedi(sprintMonthly)}/mo).",
        ),
        LadderRung(
            step = 3,
            title = "Fill the Full Granary",
            subtitle = "3 to ${plan.granaryMonths} months of living costs in liquid reserves",
            scripture = "Genesis 41:35 · Proverbs 6:6–8",
            status = statusFor(3, step3Done),
            progressPct = pct(granary, granaryFullTarget),
            current = round2(granary),
            target = granaryFullTarget,
            summary = if (granary >= granaryFullTarget) "Full ${plan.granaryMonths}-month Granary funded (%.1f mo).".format(granaryMonthsCovered)
            else "%.1f of ${plan.granaryMonths} mo funded (3-mo floor: ${cedi(granaryThreeMonthTarget)}).".format(granaryMonthsCovered),
        ),
        LadderRung(
            step = 4,
            title = "Deploy Diversified Seed Capital",
            subtitle = "Invest ≥15% of net income into productive assets",
            scripture = "Matthew 25:14–30 · Ecclesiastes 11:1–2",
            status = statusFor(4, step4Done),
            progressPct = ((seedRatePct / 15.0) * 100).roundToInt().coerceIn(0, 100),
            current = round2(seedCapital),
            target = round2(refIncome * 0.15),
            summary = "${cedi(seedCapital)} deployed · $seedRatePct% set aside this month (target ≥15%).",
        ),
        LadderRung(
            step = 5,
            title = "Fund Planned Milestones",
            subtitle = "1–5 year sinking funds kept outside investments",
            scripture = "Luke 14:28–30",
            status = statusFor(5, step5Done),
            progressPct = if (sinkingBalance > 0) 100 else 0,
            current = round2(sinkingBalance),
            target = round2(plan.rentAnnual * plan.rentRenewalYears),
            summary = if (sinkingBalance > 0) "${cedi(sinkingBalance)} earmarked in sinking fund pots."
            else "Create a Sinking Fund pot for rent advances or planned goals.",
        ),
        LadderRung(
            step = 6,
            title = "Scale Generosity & Legacy",
            subtitle = "Lift giving beyond ${plan.givingPct}% and secure legacy structures",
            scripture = "Proverbs 13:22 · 2 Corinthians 9:7",
            status = statusFor(6, step6Done),
            progressPct = ((givingRatePct / max(1, plan.givingPct + 5).toDouble()) * 100).roundToInt().coerceIn(0, 100),
            current = round2(monthlyGiving),
            target = round2(refIncome * ((plan.givingPct + 5) / 100.0)),
            summary = "Giving $givingRatePct% this month · review beneficiaries and margin regularly.",
        ),
    )

    return FinancialLadderStatus(
        activeStep = activeStep,
        rungs = rungs,
        debtSprint = debtSprint,
        starterTarget = starterTarget,
        granaryThreeMonthTarget = granaryThreeMonthTarget,
        granaryFullTarget = granaryFullTarget,
        granaryMonthsCovered = granaryMonthsCovered,
    )
}

fun calculateRentSinkingFund(
    annualRent: Double,
    renewalYears: Int,
    monthsUntilDue: Int,
    currentSaved: Double = 0.0,
): RentSinkingFund {
    val total = round2(max(0.0, annualRent) * max(1, renewalYears))
    val saved = max(0.0, currentSaved)
    val remaining = round2(max(0.0, total - saved))
    val months = max(1, monthsUntilDue)
    val monthly = round2(remaining / months)
    val pct = if (total > 0) ((saved / total) * 100).roundToInt().coerceIn(0, 100) else 100
    return RentSinkingFund(total, remaining, monthly, pct)
}

data class StewardshipRecord(val id: String?, val plan: StewardshipPlan)

private const val PLAN_RECORD = "stewardship_plan"

private fun JsonObject.intOr(key: String, fallback: Int): Int {
    if (this[key] == null) return fallback
    val v = num(key)
    return if (v == 0.0 && str(key) != "0") fallback else v.roundToInt()
}

private fun JsonObject.doubleOr(key: String, fallback: Double): Double {
    if (this[key] == null) return fallback
    return num(key)
}

private fun JsonObject.boolOr(key: String, fallback: Boolean): Boolean =
    str(key)?.let { it.equals("true", ignoreCase = true) } ?: fallback

class StewardshipStore(private val repo: Repo) {
    val record: Flow<StewardshipRecord> = repo.observe("budgets").map { rows ->
        val found = rows.firstNotNullOfOrNull { r ->
            val p = r.payload() ?: return@firstNotNullOfOrNull null
            if (p.str("recordType") != PLAN_RECORD) return@firstNotNullOfOrNull null
            val id = r.str("id") ?: return@firstNotNullOfOrNull null
            StewardshipRecord(
                id = id,
                plan = StewardshipPlan(
                    baselineIncome = p.doubleOr("baselineIncome", 4000.0).takeIf { it > 0 } ?: 4000.0,
                    futureIncome = p.doubleOr("futureIncome", 6500.0).takeIf { it > 0 } ?: 6500.0,
                    givingPct = p.intOr("givingPct", 10),
                    savingsPct = p.intOr("savingsPct", 20),
                    livingCeilingPct = p.intOr("livingCeilingPct", 70),
                    fixedCapPct = p.intOr("fixedCapPct", 50),
                    raiseSeedPct = p.intOr("raiseSeedPct", 60),
                    raiseGivingPct = p.intOr("raiseGivingPct", 10),
                    raiseLifestylePct = p.intOr("raiseLifestylePct", 30),
                    starterMonths = p.intOr("starterMonths", 1),
                    granaryMonths = p.intOr("granaryMonths", 6),
                    annualYieldPct = p.doubleOr("annualYieldPct", 12.0),
                    rentAnnual = p.doubleOr("rentAnnual", 6000.0),
                    rentRenewalYears = p.intOr("rentRenewalYears", 1),
                    rentMonthsUntilDue = p.intOr("rentMonthsUntilDue", 12),
                    taxReservePct = p.doubleOr("taxReservePct", 0.0),
                    highCostDebtFirst = p.boolOr("highCostDebtFirst", true),
                    startYear = p.intOr("startYear", 2027),
                    projectionYears = p.intOr("projectionYears", 6),
                ),
            )
        }
        found ?: StewardshipRecord(null, StewardshipPlan())
    }

    suspend fun save(existingId: String?, plan: StewardshipPlan) {
        val payload = jsonOf(
            "recordType" to PLAN_RECORD,
            "baselineIncome" to plan.baselineIncome,
            "futureIncome" to plan.futureIncome,
            "givingPct" to plan.givingPct,
            "savingsPct" to plan.savingsPct,
            "livingCeilingPct" to plan.livingCeilingPct,
            "fixedCapPct" to plan.fixedCapPct,
            "raiseSeedPct" to plan.raiseSeedPct,
            "raiseGivingPct" to plan.raiseGivingPct,
            "raiseLifestylePct" to plan.raiseLifestylePct,
            "starterMonths" to plan.starterMonths,
            "granaryMonths" to plan.granaryMonths,
            "annualYieldPct" to plan.annualYieldPct,
            "rentAnnual" to plan.rentAnnual,
            "rentRenewalYears" to plan.rentRenewalYears,
            "rentMonthsUntilDue" to plan.rentMonthsUntilDue,
            "taxReservePct" to plan.taxReservePct,
            "highCostDebtFirst" to plan.highCostDebtFirst,
            "startYear" to plan.startYear,
            "projectionYears" to plan.projectionYears,
        ).toString()
        if (existingId == null) repo.create("budgets", jsonOf("encrypted_data" to payload))
        else repo.update("budgets", existingId, jsonOf("encrypted_data" to payload))
    }
}
