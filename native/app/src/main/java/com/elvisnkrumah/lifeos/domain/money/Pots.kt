package com.elvisnkrumah.lifeos.domain.money

import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.core.data.str
import kotlinx.serialization.json.JsonObject

/**
 * Savings pots, as in src/lib/pots.ts. A pot is another place money can sit,
 * addressed as `pot:<id>` in the same balance table as MoMo, Bank and Cash, so
 * saving is a transfer — two legs, nothing counted as spending.
 */

data class RecoveredPot(val id: String, val label: String, val balance: Double)

private val SIDE = Regex("""^(MoMo|Bank|Cash)\s*(?:→|->)\s*|\s*(?:→|->)\s*(MoMo|Bank|Cash)$""", RegexOption.IGNORE_CASE)

/**
 * Rebuild pot balances from their transfer legs and the savings_transfers
 * ledger. A safety net: the transactions are the durable record, so a missing
 * pot or balance row must never make saved money vanish from the screen.
 */
fun recoverPots(txns: List<Txn>, ledger: List<JsonObject>): List<RecoveredPot> {
    data class Move(val potId: String, val label: String, val direction: String, val amount: Double, val potSide: Boolean)

    val moves = LinkedHashMap<String, Move>()
    for (t in txns) {
        val counter = t.transfer?.counter ?: ""
        val potAccount = when {
            t.account.startsWith("pot:") -> t.account
            counter.startsWith("pot:") -> counter
            else -> continue
        }
        val transferId = t.transfer?.id?.takeIf { it.isNotEmpty() } ?: t.id
        if (t.amount <= 0) continue
        val label = t.source.replace(SIDE, "").trim().ifEmpty { "Recovered savings" }
        val potSide = t.account == potAccount
        val direction = if (potSide) (if (t.isIn) "in" else "out") else (if (!t.isIn) "in" else "out")
        val prev = moves[transferId]
        // Either leg is enough; prefer the pot-side one, and count each pair once.
        if (prev == null || (!prev.potSide && potSide)) moves[transferId] = Move(potAccount.removePrefix("pot:"), label, direction, t.amount, potSide)
    }
    // The dedicated ledger is canonical and shares the transfer id, so it replaces rather than adds.
    for (row in ledger) {
        val id = row.str("id") ?: continue
        val potId = row.str("pot_id") ?: continue
        val amount = row.num("amount")
        if (amount <= 0) continue
        moves[id] = Move(potId, moves[id]?.label ?: "Recovered savings", row.str("direction") ?: "in", amount, true)
    }

    val out = LinkedHashMap<String, RecoveredPot>()
    for (m in moves.values) {
        val cur = out[m.potId] ?: RecoveredPot(m.potId, m.label, 0.0)
        val label = if (cur.label == "Recovered savings" && m.label != cur.label) m.label else cur.label
        out[m.potId] = RecoveredPot(m.potId, label, cur.balance + if (m.direction == "in") m.amount else -m.amount)
    }
    return out.values.map { it.copy(balance = round2(it.balance)) }
}
