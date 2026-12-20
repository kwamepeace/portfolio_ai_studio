package com.elvisnkrumah.lifeos.domain.money

import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.data.WriteOp
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.core.data.payload
import com.elvisnkrumah.lifeos.core.data.str
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import java.time.LocalDate

/**
 * Debts: money you owe (`owe`) and money you've lent (`lent`), as DebtsClient
 * stores them — totals and a payment log in the payload, `due_date` and
 * `is_closed` in their own columns. Every money move also writes the matching
 * transaction and balance change, in one atomic step here.
 *
 * Outflows carry their kind so they never count as spending: lending is
 * "lending", repaying what you owe is "debt_payment".
 */

data class DebtEntry(val date: String, val amount: Double, val note: String?, val account: String?)

data class Debt(
    val id: String, val label: String, val counterparty: String, val direction: String,
    val total: Double, val paid: Double, val due: String?, val notes: String?, val closed: Boolean,
    val payments: List<DebtEntry>, val advances: List<DebtEntry>, val account: String?, val createdAt: String, val raw: JsonObject,
) {
    val remaining get() = round2(total - paid)
    val iOwe get() = direction == "owe"
    val overdue get() = !closed && remaining > 0 && due != null && due < LocalDate.now().toString()
    val pct get() = if (total > 0) (paid / total).coerceIn(0.0, 1.0) else 0.0
}

private fun JsonObject.entries(key: String): List<DebtEntry> = runCatching {
    this[key]?.jsonArray?.map { it.jsonObject }?.map { DebtEntry(it.str("date") ?: "", it.num("amount"), it.str("note"), it.str("account")) }
}.getOrNull() ?: emptyList()

private fun DebtEntry.json() = jsonOf("date" to date, "amount" to amount, "note" to (note ?: ""), "account" to account)

class DebtStore(private val repo: Repo) {
    val debts: Flow<List<Debt>> = repo.observe("debts").map { rows ->
        rows.mapNotNull { r ->
            val p = r.payload() ?: return@mapNotNull null
            Debt(
                r.str("id") ?: return@mapNotNull null, p.str("label") ?: "Debt", p.str("counterparty") ?: "", p.str("direction") ?: "owe",
                p.num("total_amount"), p.num("paid_amount"), r.str("due_date") ?: p.str("due_date")?.ifBlank { null }, p.str("notes")?.ifBlank { null },
                r.str("is_closed") == "true", p.entries("payments"), p.entries("advances"), p.str("account"), r.str("created_at") ?: "", p,
            )
        }.sortedByDescending { it.createdAt }
    }

    private suspend fun balanceRows(): Map<String, JsonObject> =
        repo.list("account_balances").mapNotNull { r -> r.str("account")?.let { it to r } }.toMap()

    /** A transaction and its balance change, as two ops for one atomic write. */
    private suspend fun cashOps(type: String, amount: Double, account: String, source: String, note: String, kind: Kind?): List<WriteOp> {
        val rows = balanceRows()
        val payload = buildMap<String, Any?> {
            put("type", type); put("source", source); put("amount", amount); put("account", account); put("note", note)
            if (kind != null) put("kind", kind.id)
        }
        val current = rows[account]?.num("amount") ?: 0.0
        val next = round2(current + if (type == "in") amount else -amount)
        val balance = rows[account]?.str("id")?.let { WriteOp.Update("account_balances", it, jsonOf("amount" to next)) }
            ?: WriteOp.Create("account_balances", jsonOf("account" to account, "amount" to next))
        return listOf(
            WriteOp.Create("transactions", jsonOf("date" to LocalDate.now().toString(), "encrypted_data" to jsonOf(*payload.toList().toTypedArray()).toString())),
            balance,
        )
    }

    /** New debt. Borrowing puts money in an account; lending takes it out. */
    suspend fun add(label: String, counterparty: String, direction: String, total: Double, account: String, due: String?, notes: String) {
        require(label.isNotBlank()) { "Give it a label." }
        require(counterparty.isNotBlank()) { "Say who it's with." }
        require(total > 0) { "Enter an amount above zero." }
        val plain = jsonOf(
            "label" to label.trim(), "total_amount" to total, "paid_amount" to 0, "counterparty" to counterparty.trim(),
            "direction" to direction, "account" to account, "due_date" to due, "notes" to notes.trim(), "payments" to emptyList<Any>(),
        )
        val cash = if (direction == "owe") cashOps("in", total, account, "Loan from ${counterparty.trim()}", "Debt: ${label.trim()}", Kind.LoanReceived)
        else cashOps("out", total, account, "Lent to ${counterparty.trim()}", "Debt: ${label.trim()}", Kind.Lending)
        repo.atomic(listOf(WriteOp.Create("debts", jsonOf("encrypted_data" to plain.toString(), "due_date" to due, "is_closed" to false))) + cash)
    }

    /** A repayment (you paying back, or them paying you back). Closes the debt once it's settled. */
    suspend fun pay(d: Debt, amount: Double, account: String, note: String) {
        require(amount > 0) { "Enter an amount above zero." }
        val paid = round2(d.paid + amount)
        val payments = d.payments + DebtEntry(LocalDate.now().toString(), amount, note.trim(), account)
        val plain = JsonObject(d.raw + mapOf("paid_amount" to JsonPrimitive(paid), "payments" to JsonArray(payments.map { it.json() })))
        val cash = if (d.iOwe) cashOps("out", amount, account, "Repayment to ${d.counterparty}", "Debt repayment: ${d.label}", Kind.DebtPayment)
        else cashOps("in", amount, account, "Payback from ${d.counterparty}", "Debt payback: ${d.label}", Kind.DebtPayback)
        repo.atomic(listOf(WriteOp.Update("debts", d.id, jsonOf("encrypted_data" to plain.toString(), "is_closed" to (paid >= d.total)))) + cash)
    }

    /** Borrow more from, or lend more to, the same person: raises this debt rather than opening another. */
    suspend fun topUp(d: Debt, amount: Double, account: String, note: String) {
        require(amount > 0) { "Enter an amount above zero." }
        val total = round2(d.total + amount)
        val advances = d.advances + DebtEntry(LocalDate.now().toString(), amount, note.trim(), account)
        val plain = JsonObject(d.raw + mapOf("total_amount" to JsonPrimitive(total), "advances" to JsonArray(advances.map { it.json() })))
        val cash = if (d.iOwe) cashOps("in", amount, account, "Extra loan from ${d.counterparty}", "Added to debt: ${d.label}", Kind.LoanReceived)
        else cashOps("out", amount, account, "Lent more to ${d.counterparty}", "Added to debt: ${d.label}", Kind.Lending)
        repo.atomic(listOf(WriteOp.Update("debts", d.id, jsonOf("encrypted_data" to plain.toString(), "is_closed" to (d.paid >= total)))) + cash)
    }

    /** Close without a payment (forgiven, or settled outside the app). No money moves. */
    suspend fun close(d: Debt) = repo.update("debts", d.id, jsonOf("is_closed" to true))
    suspend fun reopen(d: Debt) = repo.update("debts", d.id, jsonOf("is_closed" to false))
}
