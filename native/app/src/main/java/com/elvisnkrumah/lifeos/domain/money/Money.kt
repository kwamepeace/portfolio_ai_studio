package com.elvisnkrumah.lifeos.domain.money

import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.core.data.payload
import com.elvisnkrumah.lifeos.core.data.str
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * The classification rules every total must agree on — a port of
 * src/lib/money.ts. The identity that has to hold:
 *   change in liquid balance = income − spending − saved − invested − debtRepaid
 * Spending is consumption. Saving and investing leave an account without
 * being spent.
 */

enum class Kind(val id: String, val label: String) {
    Expense("expense", "Expense"),
    Saving("saving", "Saving"),
    Investment("investment", "Investment"),
    DebtPayment("debt_payment", "Debt payment"),
    Lending("lending", "Lent out"),
    Adjustment("adjustment", "Adjustment"),
    InvestmentReturn("investment_return", "Investment return"),
    LoanReceived("loan_received", "Loan received"),
    DebtPayback("debt_payback", "Debt payback");

    companion object {
        fun of(id: String?): Kind? = entries.firstOrNull { it.id == id }
        /** The everyday outflow kinds, offered when logging. */
        val everyday = listOf(Expense, Saving, Investment, DebtPayment, Adjustment)
    }
}

val CORE_ACCOUNTS = listOf("momo", "bank", "cash")

fun accountLabel(key: String, potNames: Map<String, String> = emptyMap()): String = when {
    key == "momo" -> "MoMo"
    key == "bank" -> "Bank"
    key == "cash" -> "Cash"
    key.startsWith("pot:") -> potNames[key.removePrefix("pot:")] ?: "Savings"
    else -> key
}

data class TransferLeg(val id: String, val role: String, val counter: String)

private fun inferLegacyDebtKind(type: String, source: String): Kind? {
    val s = source.trim().lowercase()
    if (s.isEmpty()) return null
    if (type == "in") {
        if (s.startsWith("loan from ") || s.startsWith("extra loan from ")) return Kind.LoanReceived
        if (s.startsWith("payback from ")) return Kind.DebtPayback
        return null
    }
    if (s.startsWith("repayment to ")) return Kind.DebtPayment
    if (s.startsWith("lent to ") || s.startsWith("lent more to ")) return Kind.Lending
    return null
}

/** A transaction row with its payload read. */
data class Txn(
    val id: String,
    val date: String,
    val type: String,          // in | out
    val source: String,
    val amount: Double,
    val account: String,
    val kind: Kind?,           // semantic role for outflows & non-earned inflows
    val category: String?,
    val note: String?,
    val transfer: TransferLeg?,
) {
    val isIn get() = type == "in"
    /** Semantic kind of non-earned inflows, or null when true earned income. */
    val inflowKind: Kind? get() {
        if (type != "in") return null
        if (kind == Kind.InvestmentReturn || kind == Kind.Adjustment || kind == Kind.LoanReceived || kind == Kind.DebtPayback) {
            return kind
        }
        return inferLegacyDebtKind("in", source)
    }
    val isEarnedIncome get() = transfer == null && isIn && inflowKind == null
    /** Rows written before `kind` existed default to spending unless legacy debt prefix matches. */
    val effectiveKind: Kind? get() = if (type != "out") null else (kind ?: inferLegacyDebtKind("out", source) ?: Kind.Expense)
    val isSpending get() = transfer == null && effectiveKind == Kind.Expense

    companion object {
        fun from(row: JsonObject): Txn? {
            val id = row.str("id") ?: return null
            val p = row.payload() ?: return null
            val t = p["transfer"]?.let { runCatching { it.jsonObject }.getOrNull() }
            return Txn(
                id = id,
                date = row.str("date") ?: "",
                type = p.str("type") ?: "out",
                source = p.str("source") ?: p.str("description") ?: "—",
                amount = p.num("amount"),
                account = p.str("account") ?: "cash",
                kind = Kind.of(p.str("kind")),
                category = p.str("category"),
                note = p.str("note")?.takeIf { it.isNotBlank() },
                transfer = t?.let { TransferLeg(it.str("id") ?: "", it.str("role") ?: "", it.str("counter") ?: "") },
            )
        }
    }
}

data class CashFlow(
    val income: Double,
    val spending: Double,
    val saved: Double,
    val invested: Double,
    val potSaved: Double,
    val debtRepaid: Double,
    val lentOut: Double,
    val loansReceived: Double,
    val debtPaybacks: Double,
    val adjustmentsIn: Double,
    val adjustmentsOut: Double,
    val investmentReturns: Double,
) {
    val adjustments get() = round2(adjustmentsIn - adjustmentsOut)
    val totalSetAside get() = round2(saved + invested + maxOf(0.0, potSaved))
    val surplus get() = round2(income - spending)
    val netLiquidChange get() = round2(
        income + investmentReturns + loansReceived + debtPaybacks + adjustmentsIn -
            spending - saved - invested - debtRepaid - lentOut - adjustmentsOut
    )
    val netSpendableChange get() = round2(netLiquidChange - potSaved)
    val savingsRatePct: Int? get() = if (income > 0) ((totalSetAside / income) * 100).roundToInt() else null
}

fun round2(n: Double) = (n * 100).roundToInt() / 100.0

/** One place that turns transactions into the figures everything else quotes. */
fun cashFlow(txns: Iterable<Txn>): CashFlow {
    var income = 0.0; var spending = 0.0; var saved = 0.0; var invested = 0.0
    var potDeposits = 0.0; var potWithdrawals = 0.0
    var debtRepaid = 0.0; var lentOut = 0.0; var loansReceived = 0.0; var debtPaybacks = 0.0
    var adjustmentsIn = 0.0; var adjustmentsOut = 0.0; var returns = 0.0
    for (t in txns) {
        val amount = t.amount
        if (amount <= 0) continue
        if (t.transfer != null) {
            if (t.account.startsWith("pot:")) {
                if (t.isIn) potDeposits += amount else potWithdrawals += amount
            }
            continue
        }
        if (t.isIn) {
            when (t.inflowKind) {
                Kind.InvestmentReturn -> returns += amount
                Kind.LoanReceived -> loansReceived += amount
                Kind.DebtPayback -> debtPaybacks += amount
                Kind.Adjustment -> adjustmentsIn += amount
                else -> income += amount
            }
            continue
        }
        when (t.effectiveKind) {
            Kind.Saving -> saved += amount
            Kind.Investment -> invested += amount
            Kind.DebtPayment -> debtRepaid += amount
            Kind.Lending -> lentOut += amount
            Kind.Adjustment -> adjustmentsOut += amount
            else -> spending += amount
        }
    }
    return CashFlow(
        income = round2(income),
        spending = round2(spending),
        saved = round2(saved),
        invested = round2(invested),
        potSaved = round2(potDeposits - potWithdrawals),
        debtRepaid = round2(debtRepaid),
        lentOut = round2(lentOut),
        loansReceived = round2(loansReceived),
        debtPaybacks = round2(debtPaybacks),
        adjustmentsIn = round2(adjustmentsIn),
        adjustmentsOut = round2(adjustmentsOut),
        investmentReturns = round2(returns),
    )
}

private val ghs: NumberFormat = NumberFormat.getNumberInstance(Locale.UK).apply {
    minimumFractionDigits = 2; maximumFractionDigits = 2
}

/** ₵1,234.50 — sign handled by the caller. Masked in privacy mode (see [masked]). */
fun cedi(n: Double): String = if (com.elvisnkrumah.lifeos.core.prefs.Privacy.hidden) masked(n) else "₵" + ghs.format(abs(n))

/**
 * An amount hidden but for its size: one asterisk per digit of the whole
 * cedis, so ₵23 shows as ₵** and ₵24,000 as ₵*****.
 */
fun masked(n: Double): String = "₵" + "*".repeat(abs(n).toLong().toString().length)
fun signedCedi(n: Double): String = if (com.elvisnkrumah.lifeos.core.prefs.Privacy.hidden) cedi(n) else (if (n < 0) "−" else "") + cedi(n)
