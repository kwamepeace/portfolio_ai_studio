package com.elvisnkrumah.lifeos.domain.money

import com.elvisnkrumah.lifeos.core.data.LifeJson
import com.elvisnkrumah.lifeos.core.data.Meta
import com.elvisnkrumah.lifeos.core.data.MetaDao
import com.elvisnkrumah.lifeos.core.data.Repo
import com.elvisnkrumah.lifeos.core.data.WriteOp
import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.core.data.payload
import com.elvisnkrumah.lifeos.core.data.str
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import kotlin.math.roundToLong

/**
 * Holdings and their trade logs — a port of src/lib/trades.ts. Units and
 * average cost are replayed from the trades (weighted average cost, fees in
 * the cost); holdings recorded before the log existed use their typed fields.
 */

data class Trade(val id: String, val date: String, val side: String, val units: Double, val price: Double, val fee: Double, val note: String?, val txnId: String?)

data class Performance(
    val units: Double, val costBasis: Double, val avgCost: Double, val realised: Double,
    val marketValue: Double, val unrealised: Double, val totalReturn: Double, val returnPct: Double?, val fromTrades: Boolean,
)

private fun r6(n: Double) = (n * 1e6).roundToLong() / 1e6

fun performanceOf(units0: Double, avgCost0: Double, price: Double, trades: List<Trade>): Performance {
    var units = 0.0; var cost = 0.0; var realised = 0.0
    val fromTrades = trades.isNotEmpty()
    if (!fromTrades) { units = units0; cost = units0 * avgCost0 }
    for (t in trades.sortedBy { it.date }) {
        if (t.units <= 0) continue
        if (t.side == "buy") { units = r6(units + t.units); cost += t.units * t.price + t.fee; continue }
        // Selling more than is held would make the average meaningless, so cap it.
        val sold = minOf(t.units, units)
        if (sold <= 0) continue
        val avg = if (units > 0) cost / units else 0.0
        realised += sold * t.price - t.fee - sold * avg
        cost -= sold * avg
        units = r6(units - sold)
        if (units <= 0) { units = 0.0; cost = 0.0 }
    }
    val costBasis = round2(cost)
    val market = round2(units * price)
    val unrealised = round2(market - costBasis)
    val total = round2(round2(realised) + unrealised)
    val invested = costBasis + maxOf(0.0, -realised)
    return Performance(units, costBasis, if (units > 0) round2(costBasis / units) else 0.0, round2(realised), market, unrealised, total,
        if (invested > 0) Math.round(total / invested * 1000) / 10.0 else null, fromTrades)
}

/** Cash a trade moves: paid on a buy, received on a sell. */
fun cashOf(side: String, units: Double, price: Double, fee: Double) = round2(if (side == "buy") units * price + fee else units * price - fee)

enum class AssetClass(val id: String, val label: String) {
    LocalStock("local_stock", "Local stocks"), ForeignStock("foreign_stock", "Foreign stocks"), Crypto("crypto", "Crypto"), Fund("fund", "Funds");
    companion object { fun of(id: String?) = entries.firstOrNull { it.id == id } ?: Fund }
}

data class Holding(
    val id: String, val assetClass: AssetClass, val ticker: String, val name: String, val price: Double, val currency: String,
    val target: Double, val trades: List<Trade>, val perf: Performance, val raw: JsonObject,
)

private val GSE_ALIASES = mapOf(
    "accessbank" to "ACCESS", "access_bank" to "ACCESS", "calbank" to "CAL", "cal_bank" to "CAL", "mtn" to "MTNGH", "mtnghana" to "MTNGH",
    "ecobank" to "EGH", "ecobankghana" to "EGH", "stanchart" to "SCB", "standardchartered" to "SCB", "gcbbank" to "GCB", "ghanaoil" to "GOIL",
    "republic" to "RBGH", "republicbank" to "RBGH", "guinness" to "GGBL", "fanmilk" to "FML", "totalenergies" to "TOTAL", "anglogold" to "AADS",
    "kasaholdings" to "KASA", "kasa" to "KASA", "zenpetroleum" to "ZEN", "zen" to "ZEN",
)

fun resolveGseTicker(raw: String): String {
    val lower = raw.lowercase().replace(Regex("[^a-z0-9_]"), "")
    val cleaned = lower.replace("_", "")
    return GSE_ALIASES[cleaned] ?: GSE_ALIASES[lower] ?: cleaned.uppercase()
}

/** [cache] keeps the last exchange rates seen, so net worth still converts foreign holdings offline. */
class InvestmentStore(private val repo: Repo, private val siteUrl: String, private val cache: MetaDao? = null) {
    val holdings: Flow<List<Holding>> = repo.observe("investments").map { rows ->
        rows.mapNotNull { r ->
            val p = r.payload() ?: return@mapNotNull null
            val trades = runCatching {
                p["trades"]?.jsonArray?.map { it.jsonObject }?.map {
                    Trade(it.str("id") ?: "", it.str("date") ?: "", it.str("side") ?: "buy", it.num("units"), it.num("price"), it.num("fee"), it.str("note"), it.str("txnId"))
                }
            }.getOrNull() ?: emptyList()
            val price = p.num("current_price")
            Holding(
                r.str("id") ?: return@mapNotNull null, AssetClass.of(r.str("asset_class")), r.str("ticker") ?: "", p.str("name") ?: r.str("ticker") ?: "",
                price, p.str("currency") ?: "GHS", p.num("target_shares"), trades,
                performanceOf(p.num("shares_held"), p.num("avg_cost"), price, trades), p,
            )
        }.sortedByDescending { it.perf.marketValue }
    }

    suspend fun save(existing: Holding?, assetClass: AssetClass, ticker: String, name: String, price: Double, currency: String, target: Double, units: Double?, avgCost: Double?) {
        require(ticker.isNotBlank()) { "Enter a ticker or short name." }
        val fields = buildMap<String, Any?> {
            put("name", name.trim().ifEmpty { ticker.trim().uppercase() }); put("current_price", price); put("currency", currency); put("target_shares", target)
            // Units and cost are typed only for a holding with no trade log; otherwise the log decides.
            if (existing == null || existing.trades.isEmpty()) { put("shares_held", units ?: 0.0); put("avg_cost", avgCost) }
        }
        val plain = JsonObject((existing?.raw ?: JsonObject(emptyMap())) + jsonOf(*fields.toList().toTypedArray()))
        val row = jsonOf("ticker" to ticker.trim().uppercase(), "asset_class" to assetClass.id, "encrypted_data" to plain.toString())
        if (existing == null) repo.create("investments", row) else repo.update("investments", existing.id, row)
    }

    suspend fun delete(h: Holding): suspend () -> Unit = repo.removeRestorable("investments", h.id)

    private fun withTrades(h: Holding, trades: List<Trade>): JsonObject {
        val after = performanceOf(0.0, 0.0, h.price, trades)
        val arr = JsonArray(trades.map { t ->
            jsonOf("id" to t.id, "date" to t.date, "side" to t.side, "units" to t.units, "price" to t.price,
                "fee" to t.fee.takeIf { it > 0 }, "note" to t.note, "txnId" to t.txnId)
        })
        // Keep the legacy fields in step so anything still reading them agrees.
        return JsonObject(h.raw + mapOf("trades" to arr, "shares_held" to JsonPrimitive(after.units), "avg_cost" to JsonPrimitive(after.avgCost)))
    }

    /**
     * Log a buy or sell. For a cedi holding the cash side can be recorded too —
     * a buy as an "investment" outflow, a sale as an "investment_return"
     * inflow, so neither is counted as spending or earnings.
     */
    suspend fun addTrade(h: Holding, side: String, units: Double, price: Double, fee: Double, date: String, note: String, cashAccount: String?) {
        require(units > 0) { "Units must be above zero." }
        require(price > 0) { "Price must be above zero." }
        require(side == "buy" || units <= h.perf.units + 1e-9) { "You only hold ${h.perf.units} units." }
        val ops = mutableListOf<WriteOp>()
        var txnId: String? = null
        if (cashAccount != null && h.currency == "GHS") {
            val cash = cashOf(side, units, price, fee)
            txnId = UUID.randomUUID().toString()
            val payload = jsonOf(
                "type" to if (side == "buy") "out" else "in",
                "source" to "${if (side == "buy") "Bought" else "Sold"} ${units.toString().removeSuffix(".0")} ${h.ticker.ifBlank { h.name }}",
                "amount" to cash, "account" to cashAccount,
                "kind" to if (side == "buy") Kind.Investment.id else Kind.InvestmentReturn.id, "note" to note.trim(),
            )
            ops += WriteOp.Create("transactions", jsonOf("date" to date, "encrypted_data" to payload.toString()), id = txnId)
            val bal = repo.list("account_balances").firstOrNull { it.str("account") == cashAccount }
            val next = round2((bal?.num("amount") ?: 0.0) + if (side == "buy") -cash else cash)
            ops += bal?.str("id")?.let { WriteOp.Update("account_balances", it, jsonOf("amount" to next)) }
                ?: WriteOp.Create("account_balances", jsonOf("account" to cashAccount, "amount" to next))
        }
        val trade = Trade(UUID.randomUUID().toString(), date, side, units, price, fee, note.trim().ifEmpty { null }, txnId)
        ops += WriteOp.Update("investments", h.id, jsonOf("encrypted_data" to withTrades(h, h.trades + trade).toString()))
        repo.atomic(ops)
    }

    /**
     * Remove a trade from the log. Its cash entry, if any, stays in the ledger
     * (as on the web). Returns an undo that puts the trade back into the
     * holding as it is by then, so a trade logged in the meantime survives.
     */
    suspend fun removeTrade(h: Holding, t: Trade): suspend () -> Unit {
        repo.update("investments", h.id, jsonOf("encrypted_data" to withTrades(h, h.trades.filter { it.id != t.id }).toString()))
        return {
            val now = holdings.first().firstOrNull { it.id == h.id }
            if (now != null && now.trades.none { it.id == t.id }) {
                repo.update("investments", h.id, jsonOf("encrypted_data" to withTrades(now, now.trades + t).toString()))
            }
        }
    }

    suspend fun setPrice(h: Holding, price: Double) =
        repo.update("investments", h.id, jsonOf("encrypted_data" to JsonObject(h.raw + ("current_price" to JsonPrimitive(price))).toString()))

    // ── Prices and exchange rates, from the same public sources the website uses ──

    private suspend fun getJson(url: String): kotlinx.serialization.json.JsonElement? = withContext(Dispatchers.IO) {
        runCatching {
            val c = URL(url).openConnection() as HttpURLConnection
            c.connectTimeout = 6000; c.readTimeout = 8000
            c.setRequestProperty("Accept", "application/json")
            try { if (c.responseCode !in 200..299) null else LifeJson.parseToJsonElement(c.inputStream.bufferedReader().readText()) } finally { c.disconnect() }
        }.getOrNull()
    }

    /**
     * Cedis per unit of each currency, from /api/fx. Offline, the last rates
     * fetched (kept on the phone); null only if none have ever loaded.
     */
    suspend fun fxRates(): Map<String, Double>? {
        val fresh = (getJson("$siteUrl/api/fx") as? JsonObject)?.get("rates") as? JsonObject
        if (fresh != null) cache?.put(Meta(FX_KEY, fresh.toString()))
        val rates = fresh ?: cache?.get(FX_KEY)?.let { runCatching { LifeJson.parseToJsonElement(it).jsonObject }.getOrNull() } ?: return null
        return rates.mapValues { (it.value as? JsonPrimitive)?.content?.toDoubleOrNull() ?: 0.0 }.filterValues { it > 0 }
    }

    /** Refresh live prices for GSE stocks and crypto. Returns how many were updated. */
    suspend fun refreshPrices(holdings: List<Holding>): Int {
        var updated = 0
        val gse = holdings.filter { it.assetClass == AssetClass.LocalStock }
        if (gse.isNotEmpty()) {
            val prices = mutableMapOf<String, Double>()
            // The GSE source blocks Vercel's servers, so ask it directly first, then the site's proxy.
            (getJson("https://dev.kwayisi.org/apis/gse/live") as? JsonArray)?.forEach { q ->
                val o = q as? JsonObject ?: return@forEach
                o.str("name")?.let { prices[it.uppercase()] = o.num("price") }
            }
            if (prices.isEmpty()) ((getJson("$siteUrl/api/stocks/gse") as? JsonObject)?.get("prices") as? JsonObject)?.forEach { (k, v) ->
                prices[k.uppercase()] = (v as? JsonObject)?.num("price") ?: 0.0
            }
            for (h in gse) prices[resolveGseTicker(h.ticker)]?.takeIf { it > 0 }?.let { setPrice(h, it); updated++ }
        }
        for (h in holdings.filter { it.assetClass == AssetClass.Crypto }) {
            val p = (getJson("$siteUrl/api/stocks/crypto/${h.ticker.lowercase()}") as? JsonObject)?.num("price") ?: continue
            if (p > 0) { setPrice(h, p); updated++ }
        }
        return updated
    }
}

private const val FX_KEY = "fx:rates"

/** Value in cedis; a currency with no known rate is left at face value (and flagged by the caller). */
fun toGhs(amount: Double, currency: String, rates: Map<String, Double>?): Double {
    val cur = currency.uppercase()
    if (cur == "GHS") return amount
    val rate = rates?.get(cur) ?: if (cur == "USDT") rates?.get("USD") else null
    return amount * (rate ?: 1.0)
}
