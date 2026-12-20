package com.elvisnkrumah.lifeos.domain.money

import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.data.WriteOp
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.core.data.payload
import com.elvisnkrumah.lifeos.core.data.str
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.serialization.json.JsonObject
import java.util.UUID

data class Pot(
    val id: String,
    val label: String,
    val note: String?,
    val target: Double?,
    val archived: Boolean,
    val balance: Double,
    val role: PotRole = PotRole.Sinking,
)

data class Wallet(
    val txns: List<Txn>,                  // newest first
    val balances: Map<String, Double>,    // momo, bank, cash, pot:<id>
    val pots: List<Pot>,
) {
    val spendable get() = CORE_ACCOUNTS.sumOf { balances[it] ?: 0.0 }
    val saved get() = pots.filterNot { it.archived }.sumOf { it.balance }
    val potNames get() = pots.associate { it.id to it.label }
}

/**
 * Transactions, balances and pots, read from the mirror and written the way
 * the web app writes them (FinanceClient, lib/supabase/utils adjustAccountBalance,
 * lib/pots) — except every money move here is one atomic local write, so a
 * crash can never leave a transaction without its balance change.
 */
/** The server side of a savings move: the `move_savings` RPC, and a sync. */
interface SavingsRemote {
    /** Returns the pot's new balance. Throws [SavingsUnavailable] when offline or the RPC is missing. */
    suspend fun moveSavings(params: JsonObject): Double
    suspend fun syncNow()
}

class SavingsUnavailable(cause: Throwable) : Exception(cause)

class WalletStore(private val repo: Repo, private val remote: SavingsRemote) {

    val wallet: Flow<Wallet> = combine(
        repo.observe("transactions"),
        repo.observe("account_balances"),
        repo.observe("pots"),
        repo.observe("savings_transfers"),
    ) { txRows, balRows, potRows, ledger ->
        val txns = txRows.mapNotNull(Txn::from).sortedWith(compareByDescending<Txn> { it.date }.thenByDescending { it.id })
        val balances = mutableMapOf("momo" to 0.0, "bank" to 0.0, "cash" to 0.0)
        for (b in balRows) b.str("account")?.let { balances[it] = b.num("amount") }
        val recovered = recoverPots(txns, ledger).associateBy { it.id }
        val pots = potRows
            .sortedBy { it.str("created_at") ?: it.str("updated_at") ?: "" }
            .mapNotNull { row ->
                val id = row.str("id") ?: return@mapNotNull null
                val p = row.payload() ?: return@mapNotNull null
                val label = p.str("label") ?: return@mapNotNull null
                // account_balances is what move_savings keeps right; the ledger is the fallback.
                val balance = balances["pot:$id"] ?: recovered[id]?.balance ?: 0.0
                Pot(id, label, p.str("note"), p.num("target").takeIf { it > 0 }, p.str("archived") == "true", balance, inferPotRole(label, p.str("role")))
            }.toMutableList()
        // Pot metadata lost but its transfers survived: keep the money visible.
        val known = pots.map { it.id }.toSet()
        for (r in recovered.values) if (r.id !in known) pots += Pot(r.id, r.label, "Recovered from savings history", null, false, r.balance, inferPotRole(r.label))
        for (p in pots) balances.putIfAbsent("pot:${p.id}", p.balance)
        Wallet(txns, balances, pots)
    }

    val recent: Flow<List<Txn>> = wallet.map { it.txns.take(5) }

    private suspend fun balanceRows(): Map<String, JsonObject> =
        repo.list("account_balances").mapNotNull { r -> r.str("account")?.let { it to r } }.toMap()

    /** Balance write for an account: patch the existing row or create it. */
    private fun balanceOp(rows: Map<String, JsonObject>, account: String, amount: Double): WriteOp {
        val existing = rows[account]?.str("id")
        return if (existing != null) WriteOp.Update("account_balances", existing, jsonOf("amount" to round2(amount)))
        else WriteOp.Create("account_balances", jsonOf("account" to account, "amount" to round2(amount)))
    }

    suspend fun addTransaction(
        type: String, source: String, amount: Double, account: String, date: String,
        kind: Kind?, category: String?, note: String,
    ) {
        require(amount > 0) { "Enter an amount above zero." }
        val payload = buildMap<String, Any?> {
            put("type", type); put("source", source); put("amount", amount); put("account", account)
            if (type == "out") {
                put("kind", (kind ?: Kind.Expense).id)
                put("category", category ?: "other")
            } else if (kind == Kind.Adjustment || kind == Kind.InvestmentReturn || kind == Kind.LoanReceived || kind == Kind.DebtPayback) {
                put("kind", kind.id)
            }
            put("note", note)
        }
        val rows = balanceRows()
        val current = rows[account]?.num("amount") ?: 0.0
        val delta = if (type == "in") amount else -amount
        repo.atomic(listOf(
            WriteOp.Create("transactions", jsonOf("date" to date, "encrypted_data" to jsonOf(*payload.toList().toTypedArray()).toString())),
            balanceOp(rows, account, current + delta),
        ))
    }

    /**
     * Change a logged transaction: its old amount goes back on its old
     * account and the new amount comes off (or onto) the new one, in the same
     * atomic write as the row. Fields the web app keeps that this app
     * doesn't know about are carried over. Transfers are changed by deleting
     * and moving again, so both legs always agree.
     */
    suspend fun updateTransaction(
        old: Txn, type: String, source: String, amount: Double, account: String, date: String,
        kind: Kind?, category: String?, note: String,
    ) {
        require(amount > 0) { "Enter an amount above zero." }
        require(old.transfer == null) { "Delete a transfer and move the money again instead." }
        val prev = repo.get("transactions", old.id)?.payload() ?: JsonObject(emptyMap())
        val isSpecialInflow = type == "in" && (kind == Kind.Adjustment || kind == Kind.InvestmentReturn || kind == Kind.LoanReceived || kind == Kind.DebtPayback)
        val fields = buildMap<String, Any?> {
            put("type", type); put("source", source); put("amount", amount); put("account", account); put("note", note)
            if (type == "out") {
                put("kind", (kind ?: Kind.Expense).id)
                put("category", category ?: "other")
            } else if (isSpecialInflow) {
                put("kind", kind!!.id)
            }
        }
        val kept = if (type == "in") {
            JsonObject(prev - if (isSpecialInflow) setOf("category") else setOf("kind", "category"))
        } else prev
        val payload = JsonObject(kept + jsonOf(*fields.toList().toTypedArray()))
        val rows = balanceRows()
        val next = mutableMapOf<String, Double>()
        fun move(acc: String, delta: Double) { next[acc] = (next[acc] ?: rows[acc]?.num("amount") ?: 0.0) + delta }
        move(old.account, if (old.isIn) -old.amount else old.amount)
        move(account, if (type == "in") amount else -amount)
        repo.atomic(
            listOf(WriteOp.Update("transactions", old.id, jsonOf("date" to date, "encrypted_data" to payload.toString()))) +
                next.map { (acc, amt) -> balanceOp(rows, acc, amt) }
        )
    }

    /** Two linked legs, plus a separate fee expense when there is one. */
    suspend fun transfer(from: String, to: String, amount: Double, fee: Double, date: String, note: String) {
        require(amount > 0) { "Enter an amount above zero." }
        require(from != to) { "Pick two different accounts." }
        val id = UUID.randomUUID().toString()
        val source = "${accountLabel(from)} → ${accountLabel(to)}"
        fun leg(type: String, account: String, role: String, counter: String) = jsonOf(
            "date" to date,
            "encrypted_data" to jsonOf(
                "type" to type, "source" to source, "amount" to amount, "account" to account, "note" to note,
                "transfer" to mapOf("id" to id, "role" to role, "counter" to counter),
            ).toString(),
        )
        val rows = balanceRows()
        val ops = mutableListOf<WriteOp>(
            WriteOp.Create("transactions", leg("out", from, "from", to)),
            WriteOp.Create("transactions", leg("in", to, "to", from)),
        )
        if (fee > 0) ops += WriteOp.Create("transactions", jsonOf(
            "date" to date,
            "encrypted_data" to jsonOf("type" to "out", "source" to "$source fee", "amount" to fee, "account" to from, "kind" to "expense", "category" to "fees", "note" to note).toString(),
        ))
        ops += balanceOp(rows, from, (rows[from]?.num("amount") ?: 0.0) - amount - fee)
        ops += balanceOp(rows, to, (rows[to]?.num("amount") ?: 0.0) + amount)
        repo.atomic(ops)
    }

    /**
     * Delete a transaction and undo its balance change. A transfer goes with
     * its other leg. Returns how to put it all back, for the Undo snackbar.
     */
    suspend fun delete(txn: Txn, all: List<Txn>): suspend () -> Unit {
        val targets = buildList {
            add(txn)
            if (txn.transfer != null) addAll(all.filter { it.id != txn.id && it.transfer?.id == txn.transfer.id })
        }
        val saved = targets.mapNotNull { t -> repo.get("transactions", t.id)?.let { t.id to it } }
        val rows = balanceRows()
        val next = mutableMapOf<String, Double>()
        for (t in targets) {
            val base = next[t.account] ?: rows[t.account]?.num("amount") ?: 0.0
            next[t.account] = base + if (t.isIn) -t.amount else t.amount
        }
        repo.atomic(targets.map { WriteOp.Delete("transactions", it.id) } + next.map { (acc, amt) -> balanceOp(rows, acc, amt) })
        return { restore(targets, saved) }
    }

    /** The rows come back with their own ids, and their amounts go back on the balances (as they are now). */
    private suspend fun restore(targets: List<Txn>, saved: List<Pair<String, JsonObject>>) {
        val rows = balanceRows()
        val next = mutableMapOf<String, Double>()
        for (t in targets) {
            val base = next[t.account] ?: rows[t.account]?.num("amount") ?: 0.0
            next[t.account] = base + if (t.isIn) t.amount else -t.amount
        }
        repo.atomic(
            saved.map { (id, row) -> WriteOp.Create("transactions", JsonObject(row - "updated_at"), id = id) } +
                next.map { (acc, amt) -> balanceOp(rows, acc, amt) }
        )
    }

    /** Reconcile: set what an account actually holds, optionally logging the difference as an Adjustment. */
    suspend fun setBalance(account: String, amount: Double, recordAdjustment: Boolean = false) {
        require(amount >= 0) { "Enter zero or more." }
        val rows = balanceRows()
        val current = rows[account]?.num("amount") ?: 0.0
        val diff = round2(amount - current)
        val ops = mutableListOf<WriteOp>(balanceOp(rows, account, amount))
        if (recordAdjustment && kotlin.math.abs(diff) >= 0.01) {
            val type = if (diff > 0) "in" else "out"
            val payload = jsonOf(
                "type" to type,
                "source" to "${accountLabel(account)} balance adjustment",
                "amount" to kotlin.math.abs(diff),
                "account" to account,
                "kind" to Kind.Adjustment.id,
                "note" to "Reconciled from ${cedi(current)} to ${cedi(amount)}",
            )
            ops += WriteOp.Create(
                "transactions",
                jsonOf("date" to java.time.LocalDate.now().toString(), "encrypted_data" to payload.toString()),
            )
        }
        repo.atomic(ops)
    }

    suspend fun createPot(label: String, target: Double?, note: String?, role: PotRole = inferPotRole(label)): String {
        val payload = jsonOf("label" to label.trim(), "note" to note?.trim()?.ifEmpty { null }, "target" to target, "role" to role.id)
        return repo.create("pots", jsonOf("encrypted_data" to payload.toString())).str("id")!!
    }

    suspend fun updatePot(pot: Pot, label: String, target: Double?, note: String?, archived: Boolean = pot.archived, role: PotRole = pot.role) {
        val payload = jsonOf("label" to label.trim(), "note" to note?.trim()?.ifEmpty { null }, "target" to target, "archived" to archived, "role" to role.id)
        repo.update("pots", pot.id, jsonOf("encrypted_data" to payload.toString()))
    }

    /**
     * Move money into (`in`) or out of a pot, like lib/pots moveSavings: the
     * server RPC does it atomically and checks the balance; offline, or before
     * the RPC exists, the same all-or-nothing write happens locally and syncs later.
     */
    suspend fun moveSavings(pot: Pot, direction: String, account: String, amount: Double, date: String): Double {
        require(amount > 0) { "Enter an amount above zero." }
        require(account in CORE_ACCOUNTS) { "Choose MoMo, Bank, or Cash." }
        val transferId = UUID.randomUUID().toString()
        val label = if (direction == "in") "${accountLabel(account)} → ${pot.label}" else "${pot.label} → ${accountLabel(account)}"
        try {
            remote.syncNow()
            val balance = remote.moveSavings(jsonOf(
                "p_transfer_id" to transferId, "p_pot_id" to pot.id, "p_pot_label" to pot.label,
                "p_direction" to direction, "p_account" to account, "p_amount" to amount, "p_date" to date,
            ))
            remote.syncNow()
            return balance
        } catch (e: SavingsUnavailable) {
            return moveSavingsLocally(pot, direction, account, amount, date, transferId, label)
        }
    }

    private suspend fun moveSavingsLocally(pot: Pot, direction: String, account: String, amount: Double, date: String, transferId: String, label: String): Double {
        val rows = balanceRows()
        val potAccount = "pot:${pot.id}"
        val from = if (direction == "in") account else potAccount
        val to = if (direction == "in") potAccount else account
        val fromAmount = if (from == potAccount) pot.balance else rows[from]?.num("amount") ?: 0.0
        val toAmount = if (to == potAccount) pot.balance else rows[to]?.num("amount") ?: 0.0
        require(amount <= fromAmount + 1e-9) { "Only ${cedi(fromAmount)} is available in ${if (from == potAccount) pot.label else accountLabel(account)}." }
        fun leg(type: String, acc: String, role: String, counter: String) = jsonOf(
            "date" to date,
            "encrypted_data" to jsonOf(
                "type" to type, "source" to label, "amount" to amount, "account" to acc, "kind" to "saving", "note" to "",
                "transfer" to mapOf("id" to transferId, "role" to role, "counter" to counter),
            ).toString(),
        )
        repo.atomic(listOf(
            WriteOp.Create("savings_transfers", jsonOf("pot_id" to pot.id, "direction" to direction, "account" to account, "amount" to amount, "date" to date), id = transferId),
            WriteOp.Create("transactions", leg("out", from, "from", to)),
            WriteOp.Create("transactions", leg("in", to, "to", from)),
            balanceOp(rows, from, fromAmount - amount),
            balanceOp(rows, to, toAmount + amount),
        ))
        return if (direction == "in") pot.balance + amount else pot.balance - amount
    }
}
