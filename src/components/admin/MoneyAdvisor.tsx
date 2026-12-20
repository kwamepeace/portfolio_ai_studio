"use client";

import { useState, useCallback } from "react";
import { localList } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { getFxRates, toGhs } from "@/lib/fx";
import { cashFlow } from "@/lib/money";
import type {
  TransactionRow, TransactionPlain, InvestmentRow, InvestmentPlain,
  DebtRow, DebtPlain,
} from "@/lib/types/finance";

interface Advice {
  position: string;
  investable: number;
  priority: "buffer" | "debt" | "invest" | "mixed";
  moves: { move: string; sizing: string; rationale: string }[];
  gse: { ticker: string; note: string }[];
  business: { idea: string; capital: string; why: string; firstStep: string }[];
  risks: string[];
}

const PRIORITY: Record<string, { label: string; color: string; hint: string }> = {
  buffer: { label: "BUILD THE BUFFER", color: "#f59e0b", hint: "Emergency fund comes before new investment" },
  debt:   { label: "CLEAR DEBT FIRST",  color: "#ef4444", hint: "Owed money outranks an uncertain return" },
  invest: { label: "READY TO INVEST",   color: "#10b981", hint: "Buffer and debts are in order" },
  mixed:  { label: "SPLIT FOCUS",       color: "#06b6d4", hint: "More than one thing needs attention" },
};

const GHS = (n: number) => `₵${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

export default function MoneyAdvisor() {
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [meta, setMeta] = useState<{ at: string; prices: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  /** Assemble the real position from local data before asking. */
  const buildPosition = useCallback(async () => {
    await Promise.all([
      ensurePulled("transactions"), ensurePulled("investments"),
      ensurePulled("debts"), ensurePulled("account_balances"), ensurePulled("goals"),
    ]);

    const [txnRows, invRows, debtRows, balRows, goalRows] = await Promise.all([
      localList<TransactionRow>("transactions"),
      localList<InvestmentRow>("investments"),
      localList<DebtRow>("debts"),
      localList<{ account: string; amount: number }>("account_balances"),
      localList<{ encrypted_data: string }>("goals"),
    ]);

    const balances: Record<string, number> = { momo: 0, bank: 0, cash: 0 };
    for (const b of balRows) balances[b.account] = Number(b.amount) || 0;
    const liquidTotal = Object.values(balances).reduce((s, v) => s + v, 0);

    // Six months of real cash flow, transfers excluded.
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - 6);
    const cutoffIso = cutoff.toISOString().split("T")[0];

    const recent: { plain: TransactionPlain }[] = [];
    const months = new Set<string>();
    for (const row of txnRows) {
      if (!row.date || row.date < cutoffIso) continue;
      try {
        const p = JSON.parse(row.encrypted_data) as TransactionPlain;
        if (p.transfer) continue;
        months.add(row.date.slice(0, 7));
        recent.push({ plain: p });
      } catch { /* skip */ }
    }
    // The buffer rule is "three months of expenses", so expenses here must mean
    // consumption — not money moved into savings, which is the buffer itself.
    const flow = cashFlow(recent);
    const span = Math.max(months.size, 1);

    const fx = await getFxRates();
    const holdings = [];
    let portfolioValue = 0;
    for (const row of invRows) {
      try {
        const p = JSON.parse(row.encrypted_data) as InvestmentPlain;
        const price = Number(p.current_price) || 0;
        const units = Number(p.shares_held) || 0;
        // Everything the advisor reasons about is in cedis, so convert here.
        const valueGhs = toGhs(price * units, p.currency, fx);
        portfolioValue += valueGhs;
        holdings.push({
          ticker: row.ticker ?? "", name: p.name ?? "", assetClass: row.asset_class,
          units, price, currency: p.currency ?? "GHS",
          value: Math.round(valueGhs * 100) / 100,
        });
      } catch { /* skip */ }
    }

    let owed = 0, lent = 0;
    for (const row of debtRows) {
      if (row.is_closed) continue;
      try {
        const p = JSON.parse(row.encrypted_data) as DebtPlain;
        const remaining = (Number(p.total_amount) || 0) - (Number(p.paid_amount) || 0);
        if (p.direction === "owe") owed += remaining; else lent += remaining;
      } catch { /* skip */ }
    }

    const goals: { title: string; deadline?: string }[] = [];
    for (const row of goalRows) {
      try {
        const g = JSON.parse(row.encrypted_data);
        if (g?.title) goals.push({ title: String(g.title), deadline: g.deadline });
      } catch { /* skip */ }
    }

    const round = (n: number) => Math.round(n * 100) / 100;
    return {
      balances, liquidTotal: round(liquidTotal),
      holdings, portfolioValue: round(portfolioValue),
      debts: { owed: round(owed), lent: round(lent) },
      monthly: {
        income: round(flow.income / span),
        expenses: round(flow.spending / span),
        saved: round((flow.saved + flow.invested) / span),
        debtRepaid: round(flow.debtRepaid / span),
        net: round(flow.netLiquidChange / span),
      },
      goals,
    };
  }, []);

  async function generate() {
    setLoading(true);
    setError("");
    try {
      const position = await buildPosition();
      const res = await fetch("/api/insights/advisor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ position }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) { setError(json.error || `Request failed (${res.status}).`); return; }

      setAdvice(json.advice as Advice);
      setMeta({ at: json.generatedAt as string, prices: Number(json.pricesUsed) || 0 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reach the advisor.");
    } finally {
      setLoading(false);
    }
  }

  const priority = advice ? PRIORITY[advice.priority] ?? PRIORITY.mixed : null;

  return (
    <div className="glass-card" style={{ padding: "1.5rem", marginBottom: "2rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
        <div>
          <h3 style={{ margin: 0, fontSize: "1rem" }}>
            <i className="fas fa-chess" style={{ color: "var(--a-primary)", marginRight: "0.5rem" }} />
            What to do with your money
          </h3>
          <p style={{ margin: "0.3rem 0 0", fontSize: "0.78rem", color: "var(--a-muted)" }}>
            {meta
              ? `${new Date(meta.at).toLocaleString()} · ${meta.prices > 0 ? `${meta.prices} live GSE prices` : "GSE prices unavailable"}`
              : "Reads your balances, holdings, debts and cash flow against today's GSE prices."}
          </p>
        </div>
        <button
          className="btn btn-outline"
          style={{ fontSize: "0.82rem", padding: "0.4rem 1rem" }}
          onClick={generate}
          disabled={loading}
        >
          {loading
            ? <><i className="fas fa-circle-notch fa-spin" style={{ marginRight: "0.4rem" }} />Working…</>
            : <><i className="fas fa-chess" style={{ marginRight: "0.4rem" }} />{advice ? "Refresh advice" : "Advise me"}</>}
        </button>
      </div>

      {error && (
        <p style={{ color: "#ef4444", fontSize: "0.85rem", margin: "1rem 0 0" }}>
          <i className="fas fa-exclamation-triangle" style={{ marginRight: "0.4rem" }} />{error}
        </p>
      )}

      {advice && priority && (
        <div style={{ marginTop: "1.25rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
            <span style={{
              fontSize: "0.68rem", fontWeight: 700, letterSpacing: "0.04em",
              padding: "0.2rem 0.6rem", borderRadius: 100,
              color: priority.color, background: `${priority.color}1f`,
            }}>
              {priority.label}
            </span>
            <span style={{ fontSize: "0.76rem", color: "var(--a-muted)" }}>{priority.hint}</span>
          </div>

          <p style={{ fontSize: "0.92rem", lineHeight: 1.6, margin: "0 0 0.75rem" }}>{advice.position}</p>

          <p style={{ fontSize: "0.85rem", color: "var(--a-muted)", margin: "0 0 1.25rem" }}>
            Realistically investable right now:{" "}
            <strong style={{ color: "var(--a-text)" }}>{GHS(advice.investable)}</strong>
          </p>

          {advice.moves?.length > 0 && (
            <div className="review-group">
              <p className="review-group-label" style={{ color: "var(--a-primary)" }}>Moves</p>
              {advice.moves.map((m, i) => (
                <div key={i} className="review-item">
                  <i className="fas fa-arrow-right-long" style={{ color: "var(--a-primary)" }} />
                  <div>
                    <div className="review-item-title">{m.move}</div>
                    <div className="review-item-detail"><strong>{m.sizing}</strong> — {m.rationale}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {advice.gse?.length > 0 && (
            <div className="review-group">
              <p className="review-group-label" style={{ color: "#06b6d4" }}>On the GSE today</p>
              {advice.gse.map((g, i) => (
                <div key={i} className="review-item">
                  <span style={{
                    fontSize: "0.7rem", fontWeight: 700, padding: "0.15rem 0.5rem",
                    borderRadius: 6, background: "rgba(6,182,212,0.14)", color: "#06b6d4",
                    flexShrink: 0, marginTop: "0.1rem",
                  }}>
                    {g.ticker}
                  </span>
                  <div><div className="review-item-detail" style={{ marginTop: 0 }}>{g.note}</div></div>
                </div>
              ))}
            </div>
          )}

          {advice.business?.length > 0 && (
            <div className="review-group">
              <p className="review-group-label" style={{ color: "#10b981" }}>Ventures worth your capital</p>
              {advice.business.map((b, i) => (
                <div key={i} className="review-item">
                  <i className="fas fa-lightbulb" style={{ color: "#10b981" }} />
                  <div>
                    <div className="review-item-title">{b.idea} <span style={{ fontWeight: 500, color: "var(--a-muted)" }}>· {b.capital}</span></div>
                    <div className="review-item-detail">{b.why}</div>
                    <div className="review-item-detail" style={{ marginTop: "0.25rem" }}>
                      <strong>This week:</strong> {b.firstStep}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {advice.risks?.length > 0 && (
            <div className="review-group">
              <p className="review-group-label" style={{ color: "#f59e0b" }}>What could go wrong</p>
              <ul style={{ margin: 0, paddingLeft: "1.15rem", display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                {advice.risks.map((r, i) => (
                  <li key={i} style={{ fontSize: "0.85rem", lineHeight: 1.55 }}>{r}</li>
                ))}
              </ul>
            </div>
          )}

          <p style={{ fontSize: "0.72rem", color: "var(--a-muted)", lineHeight: 1.55, margin: "1rem 0 0" }}>
            Generated from your own figures and today&apos;s quoted prices. It has no forward-looking
            information about any company and cannot predict returns — this is a starting point for
            your own judgement, not licensed investment advice.
          </p>
        </div>
      )}
    </div>
  );
}
