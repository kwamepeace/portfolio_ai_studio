"use client";

import { useState, useEffect, useCallback, useRef, Fragment } from "react";
import { DonutRing } from "@/components/admin/charts";
import { localList, create as dbCreate, update as dbUpdate, remove as dbRemove } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { getFxRates, toGhs, type FxRates } from "@/lib/fx";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import type { InvestmentRow, InvestmentPlain } from "@/lib/types/finance";
import { exportCsv } from "@/lib/exportCsv";
import Sheet from "@/components/admin/Sheet";
import MoneyAdvisor from "@/components/admin/MoneyAdvisor";
import TradeLog from "@/components/admin/TradeLog";
import StatementImport from "@/components/admin/StatementImport";
import { positionOf, performanceOf } from "@/lib/trades";
import {
  GSE_STOCKS, resolveGseTicker, resolveCryptoId,
  ASSET_CLASS_LABELS as CLASS_LABELS, ASSET_CLASS_COLORS as CLASS_COLORS,
} from "@/lib/markets";

type AssetClass = InvestmentRow["asset_class"];

interface InvestmentData {
  row: InvestmentRow;
  plain: InvestmentPlain;
  currentValue: number;
  /** What was paid, where a cost basis is known. Zero means unknown. */
  costBasis: number;
  /** Paper gain on what is still held (currentValue − costBasis), in GHS. */
  unrealised: number;
  /** Return on cost as a percentage, or null when cost is unknown. */
  returnPct: number | null;
  /** Profit already banked from sales, in GHS. */
  realised: number;
  progress: number;
}

const EMPTY_FORM: InvestmentPlain & { asset_class: AssetClass; ticker: string } = {
  asset_class: "local_stock",
  ticker: "",
  name: "",
  current_price: 0,
  avg_cost: 0,
  shares_held: 0,
  target_shares: 0,
  currency: "GHS",
};

export default function InvestmentsClient() {
  const [data, setData] = useState<InvestmentData[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [editId, setEditId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshStatus, setRefreshStatus] = useState<Record<string, "fetching" | "ok" | "err">>({});
  const [fx, setFx] = useState<FxRates | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    await ensurePulled("investments");
    const rates = await getFxRates();
    setFx(rates);
    const all = await localList<InvestmentRow>("investments");
    const rows = [...all].sort((a, b) => (a.ticker ?? "").localeCompare(b.ticker ?? ""));

    const result: InvestmentData[] = [];
    for (const row of rows) {
      try {
        const raw = JSON.parse(row.encrypted_data) as InvestmentPlain;
        const base: InvestmentPlain = {
          ...raw,
          current_price: Number(raw.current_price) || 0,
          avg_cost: Number(raw.avg_cost) || 0,
          shares_held:   Number(raw.shares_held)   || 0,
          target_shares: Number(raw.target_shares) || 0,
        };
        // Where trades are logged they are the truth; the typed fields are only
        // a fallback for holdings that predate the log.
        const pos = positionOf(base);
        const plain: InvestmentPlain = pos.fromTrades
          ? { ...base, shares_held: pos.units, avg_cost: pos.avgCost }
          : base;

        // Reported in cedis like every other total in the app.
        const currentValue = toGhs(plain.current_price * plain.shares_held, plain.currency, rates);
        const costBasis = toGhs(pos.costBasis, plain.currency, rates);
        const perf = performanceOf(plain);
        const unrealised = currentValue - costBasis;
        const returnPct = costBasis > 0 ? Math.round((unrealised / costBasis) * 1000) / 10 : null;
        const realised = toGhs(perf.realised, plain.currency, rates);
        const progress = plain.target_shares > 0 ? Math.min((plain.shares_held / plain.target_shares) * 100, 100) : 0;
        result.push({ row, plain, currentValue, costBasis, unrealised, returnPct, realised, progress });
      } catch { /* skip bad rows */ }
    }

    setData(result);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["investments"], load);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);

    const plain: InvestmentPlain = {
      name: form.name,
      current_price: Number(form.current_price),
      avg_cost: Number(form.avg_cost) || undefined,
      shares_held: Number(form.shares_held),
      target_shares: Number(form.target_shares),
      currency: form.currency,
    };

    if (editId) {
      await dbUpdate("investments", editId, {
        ticker: form.ticker.toUpperCase(),
        asset_class: form.asset_class,
        encrypted_data: JSON.stringify(plain),
      });
      setEditId(null);
    } else {
      await dbCreate("investments", {
        ticker: form.ticker.toUpperCase(),
        asset_class: form.asset_class,
        encrypted_data: JSON.stringify(plain),
      });
    }

    setForm({ ...EMPTY_FORM });
    setSaving(false);
    setShowForm(false);
    await load();
  }

  function startEdit(item: InvestmentData) {
    setEditId(item.row.id);
    setForm({
      asset_class: item.row.asset_class,
      ticker: item.row.ticker,
      ...item.plain,
    });
    setShowForm(true);
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this investment?")) return;
    await dbRemove("investments", id);
    await load();
  }

  async function refreshPrices() {
    const localStocks = data.filter((d) => d.row.asset_class === "local_stock");
    if (localStocks.length === 0) return;
    setRefreshing(true);
    const status: Record<string, "fetching" | "ok" | "err"> = {};
    for (const item of localStocks) status[item.row.ticker] = "fetching";
    setRefreshStatus({ ...status });

    try {
      let json: { prices?: Record<string, { price: number }> } | null = null;
      try {
        // Kwayisi API blocks Vercel IPs, so try client-side fetch directly first
        const rawRes = await fetch("https://dev.kwayisi.org/apis/gse/live", { signal: AbortSignal.timeout(5000) });
        if (rawRes.ok) {
          const rawData: { name?: string; price?: number }[] = await rawRes.json();
          const prices: Record<string, { price: number }> = {};
          for (const q of rawData) {
            if (q.name) prices[q.name.toUpperCase()] = { price: q.price || 0 };
          }
          json = { prices };
        } else {
          throw new Error("Direct Kwayisi fetch failed");
        }
      } catch (err) {
        console.warn("Direct Kwayisi fetch failed, falling back to Vercel API proxy", err);
        const res = await fetch("/api/stocks/gse");
        const proxyJson = await res.json();
        if (!res.ok || !proxyJson.prices) throw new Error(proxyJson.error || "no data from proxy");
        json = proxyJson;
      }

      if (!json || !json.prices) throw new Error("no data");

      const quotes = Object.entries(json.prices).map(([name, v]) => ({
        name,
        price: (v as { price: number }).price,
      }));

      if (!quotes.length) throw new Error("no data");

      // Build lookup map
      const priceMap: Record<string, number> = {};
      for (const q of quotes) priceMap[q.name.toUpperCase()] = q.price;

      for (const item of localStocks) {
        const canonical = resolveGseTicker(item.row.ticker);
        const price = priceMap[canonical];
        if (price != null && price > 0) {
          const updatedPlain: InvestmentPlain = { ...item.plain, current_price: price };
          await dbUpdate("investments", item.row.id, {
            encrypted_data: JSON.stringify(updatedPlain),
          });
          status[item.row.ticker] = "ok";
        } else {
          status[item.row.ticker] = "err";
        }
        setRefreshStatus({ ...status });
      }
    } catch {
      for (const item of localStocks) status[item.row.ticker] = "err";
      setRefreshStatus({ ...status });
    }

    setRefreshing(false);
    await load();
  }

  async function refreshCryptoPrices() {
    const cryptos = data.filter((d) => d.row.asset_class === "crypto");
    if (cryptos.length === 0) return;
    setRefreshing(true);
    const status: Record<string, "fetching" | "ok" | "err"> = {};
    for (const item of cryptos) status[item.row.ticker] = "fetching";
    setRefreshStatus({ ...status });

    try {
      // Build CoinGecko ID list and ticker→id mapping
      const tickerToId: Record<string, string> = {};
      for (const item of cryptos) {
        tickerToId[item.row.ticker] = resolveCryptoId(item.row.ticker);
      }
      const uniqueIds = [...new Set(Object.values(tickerToId))];

      // Fetch each crypto price via the serverless route
      const prices: Record<string, { usd?: number }> = {};
      for (const id of uniqueIds) {
        try {
          const res = await fetch(`/api/stocks/crypto/${id}`);
          const json = await res.json();
          if (res.ok && json.price) prices[id] = { usd: json.price };
        } catch { /* skip */ }
      }

      for (const item of cryptos) {
        const cgId = tickerToId[item.row.ticker];
        const price = prices[cgId]?.usd;
        if (price != null && price > 0) {
          const updatedPlain: InvestmentPlain = { ...item.plain, current_price: price };
          await dbUpdate("investments", item.row.id, {
            encrypted_data: JSON.stringify(updatedPlain),
          });
          status[item.row.ticker] = "ok";
        } else {
          status[item.row.ticker] = "err";
        }
        setRefreshStatus({ ...status });
      }
    } catch {
      for (const item of cryptos) status[item.row.ticker] = "err";
      setRefreshStatus({ ...status });
    }

    setRefreshing(false);
    await load();
  }

  const refreshPricesRef = useRef(refreshPrices);
  const refreshCryptoPricesRef = useRef(refreshCryptoPrices);

  useEffect(() => {
    refreshPricesRef.current = refreshPrices;
    refreshCryptoPricesRef.current = refreshCryptoPrices;
  });

  useEffect(() => {
    const timer = setInterval(() => {
      refreshPricesRef.current();
      refreshCryptoPricesRef.current();
    }, 3600000); // 1 hour
    return () => clearInterval(timer);
  }, []);

  const totalPortfolioValue = data.reduce((s, d) => s + (isNaN(d.currentValue) ? 0 : d.currentValue), 0);

  const pieData = Object.entries(CLASS_LABELS).map(([k, label]) => ({
    name: label,
    value: data.filter((d) => d.row.asset_class === k).reduce((s, d) => s + d.currentValue, 0),
    color: CLASS_COLORS[k],
  })).filter((d) => d.value > 0);

  const byClass = (cls: AssetClass) => data.filter((d) => d.row.asset_class === cls);

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Investments</h1>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem" }}>
          <p className="admin-page-sub" style={{ margin: 0 }}>Track: Local Stocks · Foreign Stocks · Crypto · Funds</p>
          <button
            className="btn btn-outline"
            style={{ fontSize: "0.82rem", padding: "0.4rem 1rem" }}
            disabled={data.length === 0}
            onClick={() => exportCsv(
              `investments-${new Date().toISOString().split("T")[0]}`,
              ["Class", "Ticker", "Name", "Price", "Held", "Target", "Currency", "Value"],
              data.map((d) => [
                CLASS_LABELS[d.row.asset_class] ?? d.row.asset_class ?? "",
                d.row.ticker ?? "",
                d.plain.name ?? "",
                d.plain.current_price,
                d.plain.shares_held,
                d.plain.target_shares,
                d.plain.currency ?? "",
                d.currentValue,
              ])
            )}
          >
            <i className="fas fa-download" style={{ marginRight: "0.4rem" }} />Export CSV
          </button>
        </div>
      </div>

      <StatementImport onImported={load} />

      <MoneyAdvisor />

      {/* Summary + Pie */}
      <div className="admin-section-grid" style={{ marginBottom: "2rem" }}>
        <div className="glass-card" style={{ padding: "1.5rem" }}>
          <h3 style={{ marginBottom: "1rem", fontSize: "1rem", color: "var(--text-muted)" }}>PORTFOLIO BREAKDOWN</h3>
          <DonutRing data={pieData} centerLabel="Portfolio" />
        </div>

        <div className="glass-card" style={{ padding: "1.5rem" }}>
          <h3 style={{ marginBottom: "1.5rem", fontSize: "1rem", color: "var(--text-muted)" }}>TOTAL PORTFOLIO VALUE</h3>
          <div className="stat-value text-gradient" style={{ fontSize: "2.5rem", marginBottom: "1.5rem" }}>
            ₵{totalPortfolioValue.toLocaleString(undefined, { maximumFractionDigits: 2 })}
          </div>
          {(() => {
            const invested = data.reduce((sum, d) => sum + d.costBasis, 0);
            if (invested <= 0) return null;
            // Only holdings with a known cost basis can be compared fairly.
            const worth = data.filter((d) => d.costBasis > 0).reduce((sum, d) => sum + d.currentValue, 0);
            const gain = worth - invested;
            const pct = Math.round((gain / invested) * 100);
            const color = gain >= 0 ? "#10b981" : "#ef4444";
            return (
              <p style={{ fontSize: "0.85rem", margin: "-1rem 0 1.25rem", color }}>
                <i className={`fas fa-arrow-trend-${gain >= 0 ? "up" : "down"}`} style={{ marginRight: "0.4rem" }} />
                {gain >= 0 ? "+" : "−"}₵{Math.abs(gain).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                {" "}({gain >= 0 ? "+" : "−"}{Math.abs(pct)}%) on ₵{invested.toLocaleString(undefined, { maximumFractionDigits: 2 })} invested
              </p>
            );
          })()}

          {fx && fx.rates.USD && (
            <p style={{ fontSize: "0.75rem", color: "var(--a-muted, var(--text-muted))", margin: "-1rem 0 1.25rem" }}>
              <i className="fas fa-arrow-right-arrow-left" style={{ marginRight: "0.35rem" }} />
              Foreign holdings converted at ₵{fx.rates.USD.toFixed(2)}/$
              {fx.stale && " · rate may be out of date"}
            </p>
          )}
          {Object.entries(CLASS_LABELS).map(([k, label]) => {
            const val = byClass(k as AssetClass).reduce((s, d) => s + d.currentValue, 0);
            const pct = totalPortfolioValue > 0 ? (val / totalPortfolioValue) * 100 : 0;
            return (
              <div key={k} style={{ marginBottom: "0.75rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.3rem", fontSize: "0.85rem" }}>
                  <span style={{ color: CLASS_COLORS[k] }}>{label}</span>
                  <span style={{ color: "var(--text-muted)" }}>₵{val.toLocaleString()} · {pct.toFixed(1)}%</span>
                </div>
                <div className="progress-bar-wrap">
                  <div className="progress-bar-fill" style={{ width: `${pct}%`, background: CLASS_COLORS[k] }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Add / Edit form lives in the FAB bottom-sheet */}
      <Sheet open={showForm} onClose={() => { setShowForm(false); setEditId(null); setForm({ ...EMPTY_FORM }); }} title={editId ? "Edit Asset" : "Add Asset"}>
        <form onSubmit={handleSave} style={{ display: "grid", gridTemplateColumns: "1fr", gap: "0.85rem" }}>
          <select className="form-control" value={form.asset_class} onChange={(e) => {
            const cls = e.target.value as AssetClass;
            setForm((f) => ({ ...f, asset_class: cls, ticker: "", name: "", currency: cls === "crypto" ? "USDT" : cls === "foreign_stock" ? "USD" : "GHS" }));
          }}>
            <option value="local_stock">Local Stock (GSE)</option>
            <option value="foreign_stock">Foreign Stock</option>
            <option value="crypto">Crypto</option>
            <option value="fund">Fund / Other</option>
          </select>
          {form.asset_class === "local_stock" ? (
            <select
              className="form-control"
              value={form.ticker}
              onChange={(e) => {
                const stock = GSE_STOCKS.find((s) => s.ticker === e.target.value);
                setForm((f) => ({ ...f, ticker: e.target.value, name: stock?.name ?? f.name }));
              }}
              required
            >
              <option value="">— Select GSE stock —</option>
              {GSE_STOCKS.map((s) => (
                <option key={s.ticker} value={s.ticker}>{s.ticker} · {s.name}</option>
              ))}
            </select>
          ) : (
            <input className="form-control" placeholder="Ticker (e.g. AAPL)" value={form.ticker} onChange={(e) => setForm((f) => ({ ...f, ticker: e.target.value }))} required />
          )}
          <input className="form-control" placeholder="Full Name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} required />
          <input type="number" className="form-control" placeholder="Current Price" min="0" step="0.0001" value={form.current_price || ""} onChange={(e) => setForm((f) => ({ ...f, current_price: Number(e.target.value) }))} required />
          <input type="number" className="form-control" placeholder="Avg cost per unit (optional)" min="0" step="0.0001" value={form.avg_cost || ""} onChange={(e) => setForm((f) => ({ ...f, avg_cost: Number(e.target.value) }))} title="What you paid on average — enables gain/loss" />
          <input type="number" className="form-control" placeholder="Shares Held" min="0" step="0.0001" value={form.shares_held || ""} onChange={(e) => setForm((f) => ({ ...f, shares_held: Number(e.target.value) }))} required />
          <input type="number" className="form-control" placeholder="Target Shares" min="0" step="1" value={form.target_shares || ""} onChange={(e) => setForm((f) => ({ ...f, target_shares: Number(e.target.value) }))} required />
          <select className="form-control" value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}>
            <option value="GHS">GHS (₵)</option>
            <option value="USD">USD ($)</option>
            <option value="USDT">USDT</option>
          </select>
          <button type="submit" className="btn btn-primary" disabled={saving} style={{ marginTop: "0.25rem" }}>
            {saving ? <i className="fas fa-circle-notch fa-spin" /> : editId ? "Update Asset" : "Add Asset"}
          </button>
        </form>
      </Sheet>

      {/* Asset tables by class */}
      {(["local_stock", "foreign_stock", "crypto", "fund"] as AssetClass[]).map((cls) => {
        const items = byClass(cls);
        if (items.length === 0) return null;
        return (
          <div key={cls} style={{ marginBottom: "1.5rem" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "0.75rem" }}>
              <h3 style={{ color: CLASS_COLORS[cls], margin: 0 }}>
                <i className="fas fa-circle" style={{ fontSize: "0.6rem", marginRight: "0.6rem" }} />
                {CLASS_LABELS[cls]}
              </h3>
              {cls === "local_stock" && (
                <button
                  type="button"
                  onClick={refreshPrices}
                  disabled={refreshing}
                  style={{ display: "flex", alignItems: "center", gap: "0.4rem", padding: "0.4rem 0.9rem", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-card)", color: "var(--text-muted)", fontSize: "0.82rem", cursor: refreshing ? "not-allowed" : "pointer", opacity: refreshing ? 0.65 : 1 }}
                >
                  <i className={`fas fa-${refreshing ? "circle-notch fa-spin" : "rotate"}`} />
                  {refreshing ? "Refreshing…" : "Refresh GSE Prices"}
                </button>
              )}
              {cls === "crypto" && (
                <button
                  type="button"
                  onClick={refreshCryptoPrices}
                  disabled={refreshing}
                  style={{ display: "flex", alignItems: "center", gap: "0.4rem", padding: "0.4rem 0.9rem", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-card)", color: "var(--text-muted)", fontSize: "0.82rem", cursor: refreshing ? "not-allowed" : "pointer", opacity: refreshing ? 0.65 : 1 }}
                >
                  <i className={`fas fa-${refreshing ? "circle-notch fa-spin" : "rotate"}`} />
                  {refreshing ? "Refreshing…" : "Refresh Crypto Prices"}
                </button>
              )}
            </div>
            {loading ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", padding: "0.5rem 0" }}>
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="skeleton sk-line" style={{ width: `${90 - i * 10}%` }} />
                ))}
              </div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Ticker</th>
                      <th>Name</th>
                      <th>Price</th>
                      <th>Held</th>
                      <th>Target</th>
                      <th>Progress</th>
                      <th style={{ textAlign: "right" }}>Value</th>
                      <th style={{ textAlign: "right" }}>Gain / Loss</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map(({ row, plain, currentValue, costBasis, unrealised, returnPct, realised, progress }) => (
                      <Fragment key={row.id}>
                      <tr>
                        <td data-label="Ticker" style={{ fontWeight: 700, color: CLASS_COLORS[cls] }}>{row.ticker}</td>
                        <td data-label="Name">{plain.name}</td>
                        <td data-label="Price">
                          <span style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
                            {plain.currency === "GHS" ? "₵" : plain.currency === "USD" ? "$" : ""}{plain.current_price.toLocaleString()}
                            {(cls === "local_stock" || cls === "crypto") && refreshStatus[row.ticker] === "fetching" && (
                              <i className="fas fa-circle-notch fa-spin" style={{ fontSize: "0.7rem", color: "var(--primary)" }} />
                            )}
                            {(cls === "local_stock" || cls === "crypto") && refreshStatus[row.ticker] === "ok" && (
                              <i className="fas fa-check" style={{ fontSize: "0.7rem", color: "#10b981" }} />
                            )}
                            {(cls === "local_stock" || cls === "crypto") && refreshStatus[row.ticker] === "err" && (
                              <i className="fas fa-triangle-exclamation" style={{ fontSize: "0.7rem", color: "#f59e0b" }} title="Could not fetch price" />
                            )}
                          </span>
                        </td>
                        <td data-label="Held">{plain.shares_held}</td>
                        <td data-label="Target">{plain.target_shares}</td>
                        <td data-label="Progress" style={{ minWidth: 120 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                            <div className="progress-bar-wrap" style={{ flex: 1 }}>
                              <div className="progress-bar-fill" style={{ width: `${progress}%`, background: CLASS_COLORS[cls] }} />
                            </div>
                            <span style={{ fontSize: "0.8rem", color: "var(--text-muted)", minWidth: 36 }}>{progress.toFixed(0)}%</span>
                          </div>
                        </td>
                        <td data-label="Value" style={{ textAlign: "right", fontWeight: 600 }}>
                          {plain.currency === "GHS" ? "₵" : plain.currency === "USD" ? "$" : ""}{currentValue.toLocaleString()}
                        </td>
                        <td data-label="Gain / Loss" style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          {costBasis > 0 ? (
                            <div style={{ lineHeight: 1.3 }}>
                              <div style={{ fontWeight: 600, color: unrealised >= 0 ? "#10b981" : "#ef4444" }}>
                                {unrealised >= 0 ? "+" : "−"}₵{Math.abs(unrealised).toLocaleString(undefined, { maximumFractionDigits: 2 })}
                                {returnPct !== null && (
                                  <span style={{ fontSize: "0.78rem", marginLeft: "0.3rem" }}>
                                    ({unrealised >= 0 ? "+" : "−"}{Math.abs(returnPct)}%)
                                  </span>
                                )}
                              </div>
                              {realised !== 0 && (
                                <div style={{ fontSize: "0.72rem", color: "var(--text-muted)" }}>
                                  {realised >= 0 ? "+" : "−"}₵{Math.abs(realised).toLocaleString(undefined, { maximumFractionDigits: 2 })} banked
                                </div>
                              )}
                            </div>
                          ) : (
                            <span style={{ color: "var(--text-muted)", fontSize: "0.8rem" }}>—</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "0.5rem" }}>
                            <button onClick={() => startEdit({ row, plain, currentValue, costBasis, unrealised, returnPct, realised, progress })} style={{ color: "var(--primary)", background: "none", border: "none", cursor: "pointer" }}>
                              <i className="fas fa-pen" />
                            </button>
                            <button onClick={() => handleDelete(row.id)} style={{ color: "var(--text-muted)", background: "none", border: "none", cursor: "pointer" }}>
                              <i className="fas fa-trash-can" />
                            </button>
                          </div>
                        </td>
                      </tr>
                      <tr className="trade-row">
                        <td colSpan={9}>
                          <TradeLog row={row} plain={plain} onChange={load} />
                        </td>
                      </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}

      <button className="lg-fab" onClick={() => { setEditId(null); setForm({ ...EMPTY_FORM }); setShowForm(true); }} aria-label="Add asset">
        <i className="fas fa-plus" />
      </button>
    </div>
  );
}
