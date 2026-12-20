"use client";

import { useState } from "react";
import type { SpendingSummary, SpendingInsights as Insights } from "@/lib/insights";

const SEVERITY: Record<string, { color: string; icon: string; label: string }> = {
  good:  { color: "#10b981", icon: "fas fa-circle-check",        label: "Healthy" },
  watch: { color: "#f59e0b", icon: "fas fa-triangle-exclamation", label: "Watch" },
  alert: { color: "#ef4444", icon: "fas fa-circle-exclamation",   label: "Alert" },
};

const STANDING: Record<string, { color: string; label: string }> = {
  ahead:    { color: "#10b981", label: "AHEAD" },
  on_track: { color: "#06b6d4", label: "ON TRACK" },
  at_risk:  { color: "#f59e0b", label: "AT RISK" },
  behind:   { color: "#ef4444", label: "BEHIND" },
};

const CACHE_KEY = "lifeos:spending-insights";

interface Cached {
  insights: Insights;
  generatedAt: string;
  fingerprint: string;
}

/** Cheap change-detector so a cached read isn't shown against different numbers. */
function fingerprint(summary: SpendingSummary): string {
  const goals = (summary.goals ?? []).map((g) => g.title).join(",");
  const d = summary.derived;
  return `${summary.totals.income}|${summary.totals.expenses}|${summary.totals.transactionCount}` +
    `|${d?.netWorth ?? 0}|${d?.liquidTotal ?? 0}|${goals}`;
}

function readCache(summary: SpendingSummary): Cached | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Cached;
    return parsed.fingerprint === fingerprint(summary) ? parsed : null;
  } catch {
    return null;
  }
}

export default function SpendingInsights({ summary }: { summary: SpendingSummary }) {
  const [result, setResult] = useState<Cached | null>(() =>
    typeof window === "undefined" ? null : readCache(summary)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const hasData = summary.totals.transactionCount > 0;

  async function generate() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/insights/spending", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ summary }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(json.error || `Request failed (${res.status}).`);
        return;
      }

      const next: Cached = {
        insights: json.insights as Insights,
        generatedAt: json.generatedAt as string,
        fingerprint: fingerprint(summary),
      };
      setResult(next);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch { /* quota — skip cache */ }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate insights.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="glass-card os-insights" style={{ padding: "1.25rem", marginBottom: "1.25rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem", marginBottom: result || error ? "1rem" : 0 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: "1rem" }}>
            <span className="os-ai-badge"><i className="fas fa-wand-magic-sparkles" /></span>
            AI insights
          </h3>
          <p style={{ margin: "0.3rem 0 0", fontSize: "0.78rem", color: "var(--a-muted)" }}>
            {result
              ? `Last ${summary.windowMonths} months · generated ${new Date(result.generatedAt).toLocaleString()}`
              : `The assistant reads your last ${summary.windowMonths} months${summary.goals?.length ? ` and your ${summary.goals.length} goal${summary.goals.length === 1 ? "" : "s"}` : ""}, and advises.`}
          </p>
        </div>
        <button
          className="btn btn-outline"
          style={{ fontSize: "0.82rem", padding: "0.4rem 1rem" }}
          onClick={generate}
          disabled={loading || !hasData}
        >
          {loading
            ? <><i className="fas fa-circle-notch fa-spin" style={{ marginRight: "0.4rem" }} />Analysing…</>
            : <><i className="fas fa-wand-magic-sparkles" style={{ marginRight: "0.4rem" }} />{result ? "Regenerate" : "Analyse spending"}</>}
        </button>
      </div>

      {!hasData && (
        <p style={{ fontSize: "0.85rem", color: "var(--a-muted)", margin: "0.75rem 0 0" }}>
          Log a few transactions first — there&apos;s nothing to read yet.
        </p>
      )}

      {error && (
        <p style={{ color: "var(--os-neg)", fontSize: "0.85rem", margin: 0 }}>
          <i className="fas fa-exclamation-triangle" style={{ marginRight: "0.4rem" }} />{error}
        </p>
      )}

      {result && (
        <>
          <p style={{ fontSize: "0.95rem", fontWeight: 600, margin: "0 0 1rem", lineHeight: 1.5 }}>
            {result.insights.headline}
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
            {result.insights.insights?.map((ins, i) => {
              const sev = SEVERITY[ins.severity] ?? SEVERITY.watch;
              return (
                <div key={i} className="os-insight">
                  <span className="os-insight-icon" style={{ color: sev.color, background: `${sev.color}1f` }}>
                    <i className={sev.icon} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="os-insight-title">{ins.title}</div>
                    <div className="os-insight-detail">{ins.detail}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {result.insights.goals?.length > 0 && (
            <div style={{ marginTop: "1.1rem", paddingTop: "1rem", borderTop: "1px solid var(--a-border)" }}>
              <p style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--a-muted)", fontWeight: 700, margin: "0 0 0.6rem" }}>
                Against your goals
                <span style={{ display: "block", textTransform: "none", letterSpacing: 0, fontWeight: 500, marginTop: "0.2rem" }}>
                  Judged from your actual balances, spending, portfolio and debts — not the progress
                  bars on the goals page.
                </span>
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
                {result.insights.goals.map((g, i) => {
                  const st = STANDING[g.standing] ?? STANDING.on_track;
                  return (
                    <div key={i} style={{ display: "flex", gap: "0.7rem", alignItems: "flex-start" }}>
                      <span
                        style={{
                          flexShrink: 0, marginTop: "0.15rem",
                          fontSize: "0.68rem", fontWeight: 700, letterSpacing: "0.03em",
                          padding: "0.15rem 0.5rem", borderRadius: 100,
                          color: st.color, background: `${st.color}1f`,
                        }}
                      >
                        {st.label}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>{g.goal}</div>
                        <div style={{ fontSize: "0.83rem", color: "var(--a-muted)", lineHeight: 1.55, marginTop: "0.1rem" }}>
                          {g.advice}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {result.insights.actions?.length > 0 && (
            <div style={{ marginTop: "1.1rem", paddingTop: "1rem", borderTop: "1px solid var(--a-border)" }}>
              <p style={{ fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--a-muted)", fontWeight: 700, margin: "0 0 0.6rem" }}>
                Suggested next steps
              </p>
              <ul style={{ margin: 0, paddingLeft: "1.15rem", display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                {result.insights.actions.map((a, i) => (
                  <li key={i} style={{ fontSize: "0.85rem", lineHeight: 1.55 }}>{a}</li>
                ))}
              </ul>
            </div>
          )}

          <p style={{ fontSize: "0.72rem", color: "var(--a-muted)", margin: "1rem 0 0", lineHeight: 1.5 }}>
            Written in an advisor&apos;s voice from your own numbers — guidance, not licensed financial
            advice. Aggregate totals and goals only; no individual transactions, notes, or vault data are sent.
          </p>
        </>
      )}
    </div>
  );
}
