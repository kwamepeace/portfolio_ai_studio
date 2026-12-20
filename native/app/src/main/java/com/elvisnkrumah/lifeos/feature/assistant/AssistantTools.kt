package com.elvisnkrumah.lifeos.feature.assistant

import com.elvisnkrumah.lifeos.AppGraph
import com.elvisnkrumah.lifeos.core.data.bool
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.core.data.str
import com.elvisnkrumah.lifeos.domain.money.CORE_ACCOUNTS
import com.elvisnkrumah.lifeos.domain.money.Kind
import com.elvisnkrumah.lifeos.domain.money.Txn
import com.elvisnkrumah.lifeos.domain.money.accountLabel
import com.elvisnkrumah.lifeos.domain.money.cashFlow
import com.elvisnkrumah.lifeos.domain.money.cedi
import com.elvisnkrumah.lifeos.domain.money.round2
import com.elvisnkrumah.lifeos.domain.money.toGhs
import com.elvisnkrumah.lifeos.feature.goals.GoalType
import kotlinx.coroutines.flow.first
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.LocalDate

/**
 * The assistant's tools, run on the phone against the local data — the same
 * names and arguments as src/lib/ai/tools.ts, whose declarations the server
 * sends to the model. Read tools run at once; writes wait for a confirm tap.
 */

val MUTATING_TOOLS = setOf(
    "add_transaction", "add_transfer", "set_account_balance", "record_debt_payment", "create_debt",
    "top_up_debt", "log_trade", "move_savings", "create_goal", "add_subscription",
)

private fun JsonObject.account(key: String = "account"): String? = str(key)?.lowercase()?.takeIf { it in CORE_ACCOUNTS }
private fun JsonObject.dateOr(key: String = "date") = str(key)?.takeIf { Regex("""\d{4}-\d{2}-\d{2}""").matches(it) } ?: LocalDate.now().toString()
private fun ok(vararg pairs: Pair<String, Any?>) = jsonOf("ok" to true, *pairs)
private fun fail(msg: String) = jsonOf("ok" to false, "error" to msg)

private fun txJson(t: Txn) = jsonOf(
    "date" to t.date, "type" to if (t.transfer != null) "transfer" else t.type, "amount" to t.amount, "source" to t.source,
    "account" to t.account, "kind" to t.effectiveKind?.id, "category" to t.category, "note" to t.note,
)

/** Filter shared by the two transaction tools (filterTransactions on the web). */
private fun filter(txns: List<Txn>, a: JsonObject): List<Txn> {
    val from = a.str("from"); val to = a.str("to"); val type = a.str("type"); val kind = a.str("kind")
    val account = a.account(); val search = a.str("search")?.lowercase()
    val cats = (a["categories"] as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.content?.lowercase() } ?: a.str("category")?.let { listOf(it.lowercase()) }
    return txns.filter { t ->
        (from == null || t.date >= from) && (to == null || t.date <= to) && (account == null || t.account == account) &&
            when (type) {
                "transfer" -> t.transfer != null
                "in", "out" -> t.transfer == null && t.type == type
                else -> t.transfer == null
            } &&
            (kind == null || t.effectiveKind?.id == kind) &&
            (cats == null || (t.category ?: "other").lowercase() in cats) &&
            (search == null || "${t.source} ${t.note ?: ""}".lowercase().contains(search))
    }
}

suspend fun executeTool(g: AppGraph, name: String, a: JsonObject): JsonObject {
  return try {
    when (name) {
        "sum_transactions" -> {
            val m = filter(g.wallet.wallet.first().txns, a)
            val by = a.str("group_by") ?: "none"
            val groups = if (by == "none") null else m.groupBy {
                when (by) { "source" -> it.source; "account" -> it.account; "month" -> it.date.take(7); "day" -> it.date; "category" -> it.category ?: "other"; else -> "" }
            }.mapValues { (_, v) -> jsonOf("total" to round2(v.sumOf { it.amount }), "count" to v.size) }
            ok("total" to round2(m.sumOf { it.amount }), "count" to m.size, "groups" to groups)
        }
        "list_transactions" -> {
            val limit = a.num("limit").toInt().takeIf { it > 0 }?.coerceAtMost(100) ?: 25
            val m = filter(g.wallet.wallet.first().txns, a)
            ok("count" to m.size, "transactions" to m.take(limit).map(::txJson))
        }
        "get_account_balances" -> {
            val w = g.wallet.wallet.first()
            ok("balances" to CORE_ACCOUNTS.associateWith { w.balances[it] ?: 0.0 }, "total" to round2(w.spendable),
                "savings_pots" to w.pots.filterNot { it.archived }.associate { it.label to it.balance })
        }
        "list_debts" -> {
            val dir = a.str("direction") ?: "all"; val closed = a.bool("include_closed")
            val list = g.debts.debts.first().filter { (closed || !it.closed) && (dir == "all" || it.direction == dir) }
            ok("debts" to list.map { jsonOf("id" to it.id, "label" to it.label, "direction" to it.direction, "counterparty" to it.counterparty,
                "total" to it.total, "paid" to it.paid, "remaining" to it.remaining, "due_date" to it.due, "closed" to it.closed) })
        }
        "list_investments", "get_portfolio_performance" -> {
            val cls = a.str("asset_class"); val ticker = a.str("ticker")?.uppercase()
            val list = g.investments.holdings.first().filter { (cls == null || it.assetClass.id == cls) && (ticker == null || it.ticker.uppercase() == ticker) }
            val rates = g.investments.fxRates()
            ok("holdings" to list.map { h -> jsonOf(
                "ticker" to h.ticker, "name" to h.name, "asset_class" to h.assetClass.id, "currency" to h.currency, "price" to h.price,
                "units" to h.perf.units, "avg_cost" to h.perf.avgCost, "cost_basis" to h.perf.costBasis, "market_value" to h.perf.marketValue,
                "unrealised" to h.perf.unrealised, "realised" to h.perf.realised, "return_pct" to h.perf.returnPct,
                "market_value_ghs" to round2(toGhs(h.perf.marketValue, h.currency, rates)),
            ) }, "total_value_ghs" to round2(list.sumOf { toGhs(it.perf.marketValue, it.currency, rates) }), "fx_known" to (rates != null))
        }
        "get_financial_position" -> {
            val w = g.wallet.wallet.first()
            val months = a.num("months").toInt().takeIf { it > 0 }?.coerceAtMost(12) ?: 3
            val since = LocalDate.now().minusMonths(months.toLong()).toString()
            val flow = cashFlow(w.txns.filter { it.date >= since })
            val debts = g.debts.debts.first().filterNot { it.closed }
            val owed = debts.filter { it.iOwe }.sumOf { it.remaining }; val lent = debts.filterNot { it.iOwe }.sumOf { it.remaining }
            val rates = g.investments.fxRates()
            val portfolio = g.investments.holdings.first().sumOf { toGhs(it.perf.marketValue, it.currency, rates) }
            ok(
                "liquid" to jsonOf("spendable" to round2(w.spendable), "savings_pots" to round2(w.saved), "total" to round2(w.spendable + w.saved)),
                "portfolio_ghs" to round2(portfolio), "debts" to jsonOf("owed" to round2(owed), "lent" to round2(lent)),
                "net_worth" to round2(w.spendable + w.saved + portfolio + lent - owed),
                "cash_flow" to jsonOf("months" to months, "income" to flow.income, "spending" to flow.spending, "saved" to flow.saved,
                    "invested" to flow.invested, "debt_repaid" to flow.debtRepaid,
                    "monthly_income" to round2(flow.income / months), "monthly_spending" to round2(flow.spending / months)),
                "note" to "Balances are money that exists now; cash flow is a historical rate. Never add them together.",
            )
        }
        "list_goals" -> ok("goals" to g.goals.goals.first().filterNot { it.achieved }.map {
            jsonOf("title" to it.title, "type" to it.type.id, "deadline" to it.deadline, "this_week_move" to it.weekly?.text, "move_done" to it.weekly?.done)
        })
        "list_subscriptions" -> ok("subscriptions" to g.subscriptions.subs.first().map {
            jsonOf("name" to it.name, "amount" to it.amount, "frequency" to it.frequency, "next_billing_date" to it.next)
        })

        // ── Writes (only after the user confirms) ──
        "add_transaction" -> {
            val type = a.str("type") ?: return fail("type is required")
            val acc = a.account() ?: return fail("Which account: momo, bank or cash?")
            val amount = a.num("amount").takeIf { it > 0 } ?: return fail("amount must be above zero")
            g.wallet.addTransaction(type, a.str("source") ?: "—", amount, acc, a.dateOr(), Kind.of(a.str("kind")), a.str("category"), a.str("note") ?: "")
            ok("recorded" to true, "new_balance" to g.wallet.wallet.first().balances[acc])
        }
        "add_transfer" -> {
            val from = a.account("from_account") ?: return fail("from_account must be momo, bank or cash")
            val to = a.account("to_account") ?: return fail("to_account must be momo, bank or cash")
            g.wallet.transfer(from, to, a.num("amount"), 0.0, a.dateOr(), a.str("note") ?: "")
            val b = g.wallet.wallet.first().balances
            ok("recorded" to true, "from_balance" to b[from], "to_balance" to b[to])
        }
        "set_account_balance" -> {
            val acc = a.account() ?: return fail("account must be momo, bank or cash")
            g.wallet.setBalance(acc, a.num("amount")); ok("balance" to a.num("amount"))
        }
        "record_debt_payment", "top_up_debt" -> {
            val d = g.debts.debts.first().firstOrNull { it.id == a.str("debt_id") } ?: return fail("No debt with that id; call list_debts first.")
            val acc = a.account() ?: d.account?.takeIf { it in CORE_ACCOUNTS } ?: "momo"
            if (name == "record_debt_payment") g.debts.pay(d, a.num("amount"), acc, a.str("note") ?: "") else g.debts.topUp(d, a.num("amount"), acc, a.str("note") ?: "")
            val after = g.debts.debts.first().first { it.id == d.id }
            ok("remaining" to after.remaining, "closed" to after.closed)
        }
        "create_debt" -> {
            val who = a.str("counterparty") ?: return fail("counterparty is required")
            val dir = a.str("direction")?.takeIf { it == "owe" || it == "lent" } ?: return fail("direction must be owe or lent")
            g.debts.add(a.str("label") ?: if (dir == "owe") "Loan from $who" else "Lent to $who", who, dir, a.num("amount"), a.account() ?: "momo", a.str("due_date"), a.str("note") ?: "")
            ok("recorded" to true)
        }
        "log_trade" -> {
            val t = a.str("ticker")?.uppercase() ?: return fail("ticker is required")
            val h = g.investments.holdings.first().firstOrNull { it.ticker.uppercase() == t } ?: return fail("No holding $t; add it on the Investments screen first.")
            g.investments.addTrade(h, a.str("side") ?: "buy", a.num("units"), a.num("price"), a.num("fee"), a.dateOr(), "", a.account())
            val after = g.investments.holdings.first().first { it.id == h.id }
            ok("units" to after.perf.units, "avg_cost" to after.perf.avgCost)
        }
        "move_savings" -> {
            val acc = a.account() ?: return fail("account must be momo, bank or cash")
            val potName = a.str("pot") ?: return fail("pot is required")
            var pot = g.wallet.wallet.first().pots.firstOrNull { it.label.equals(potName, ignoreCase = true) && !it.archived }
            if (pot == null) {
                val id = g.wallet.createPot(potName, null, null)
                pot = g.wallet.wallet.first().pots.first { it.id == id }
            }
            val balance = g.wallet.moveSavings(pot, a.str("direction") ?: "in", acc, a.num("amount"), a.dateOr())
            ok("pot" to pot.label, "pot_balance" to balance)
        }
        "create_goal" -> {
            g.goals.save(null, a.str("title") ?: return fail("title is required"), GoalType.of(a.str("type")), a.str("deadline")); ok("recorded" to true)
        }
        "add_subscription" -> {
            g.subscriptions.add(a.str("name") ?: return fail("name is required"), a.num("amount"), a.str("frequency") ?: "monthly",
                a.str("next_billing_date") ?: LocalDate.now().plusMonths(1).toString()); ok("recorded" to true)
        }
        else -> fail("Unknown tool \"$name\".")
    }
  } catch (e: Exception) {
    fail(e.message ?: e.javaClass.simpleName)
  }
}

/** Plain-English description of a pending write, for the confirm card (describeMutation on the web). */
fun describeMutation(name: String, a: JsonObject): String {
    val date = a.dateOr()
    val amt = cedi(a.num("amount"))
    fun acc(k: String = "account") = a.str(k)?.let { accountLabel(it.lowercase()) } ?: "—"
    return when (name) {
        "add_transaction" -> "${if (a.str("type") == "in") "Income of $amt from" else "Expense of $amt for"} \"${a.str("source") ?: "—"}\" ${if (a.str("type") == "in") "into" else "from"} ${acc()} on $date"
        "add_transfer" -> "Move $amt from ${acc("from_account")} to ${acc("to_account")} on $date"
        "set_account_balance" -> "Set the ${acc()} balance to $amt"
        "record_debt_payment" -> "Record a debt payment of $amt on $date"
        "top_up_debt" -> "Add $amt to an existing debt on $date"
        "create_debt" -> "${if (a.str("direction") == "owe") "You borrow $amt from" else "You lend $amt to"} \"${a.str("counterparty") ?: "—"}\"" + (a.str("account")?.let { ", via ${acc()}" } ?: "")
        "log_trade" -> "${if (a.str("side") == "sell") "Sell" else "Buy"} ${a.num("units")} ${a.str("ticker") ?: ""} at ${cedi(a.num("price"))} each"
        "move_savings" -> "${if (a.str("direction") == "out") "Take $amt out of" else "Put $amt into"} the \"${a.str("pot") ?: "—"}\" pot ${if (a.str("direction") == "out") "to" else "from"} ${acc()}"
        "create_goal" -> "Add a goal: \"${a.str("title") ?: "—"}\"" + (a.str("deadline")?.let { " by $it" } ?: "")
        "add_subscription" -> "Add a ${a.str("frequency") ?: "monthly"} subscription: \"${a.str("name") ?: "—"}\" at $amt"
        else -> "$name($a)"
    }
}

/** Short label for a tool call, shown while it runs. */
fun toolLabel(name: String): String = when (name) {
    "sum_transactions", "list_transactions" -> "Looking through transactions"
    "get_account_balances" -> "Reading account balances"
    "list_debts" -> "Reading debts"
    "list_investments", "get_portfolio_performance" -> "Reading investments"
    "get_financial_position" -> "Working out your position"
    "list_goals" -> "Reading goals"
    "list_subscriptions" -> "Reading subscriptions"
    else -> "Saving"
}
