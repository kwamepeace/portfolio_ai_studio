"use client";

import { useState } from "react";
import { create as dbCreate, update as dbUpdate, localList } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { parseStatement, newTrades, type ParsedTrade } from "@/lib/statement";
import { positionOf, type Trade } from "@/lib/trades";
import type { InvestmentRow, InvestmentPlain } from "@/lib/types/finance";

interface Props { onImported: () => void }

interface Pending {
  ticker: string;
  trades: ParsedTrade[];
  existingId?: string;
  existingName?: string;
  /** Transfers-in that carry no price on the statement. */
  needPrice: ParsedTrade[];
}

interface Summary {
  broker: string;
  found: number;
  already: number;
  from?: string;
  to?: string;
  unparsed: string[];
  groups: Pending[];
}

/** Pull the text out of a PDF in the browser; nothing leaves the device. */
async function extractText(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url
  ).toString();

  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf }).promise;

  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();

    // Rebuild lines from positioned glyph runs: the statement is a table, and
    // a flat join would merge the date, description and amounts of one row
    // into the next. Group by vertical position instead.
    const rows = new Map<number, { x: number; s: string }[]>();
    for (const item of content.items) {
      if (!("str" in item) || !item.str.trim()) continue;
      const y = Math.round((item.transform?.[5] ?? 0) * 2) / 2;
      const arr = rows.get(y) ?? [];
      arr.push({ x: item.transform?.[4] ?? 0, s: item.str });
      rows.set(y, arr);
    }
    const lines = [...rows.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([, parts]) => parts.sort((a, b) => a.x - b.x).map((p) => p.s).join(" ").replace(/\s+/g, " ").trim());
    pages.push(lines.join("\n"));
  }
  return pages.join("\n");
}

export default function StatementImport({ onImported }: Props) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";                       // let the same file be picked again
    if (!file) return;

    setBusy(true); setError(""); setDone(""); setSummary(null);
    try {
      const text = await extractText(file);
      const parsed = parseStatement(text);
      if (parsed.trades.length === 0) {
        setError("No trades found. Expected an IC Securities or Black Star statement PDF.");
        return;
      }

      await ensurePulled("investments");
      const rows = await localList<InvestmentRow>("investments");

      const groups: Pending[] = [];
      let already = 0;

      for (const ticker of [...new Set(parsed.trades.map((t) => t.ticker))].sort()) {
        const mine = parsed.trades.filter((t) => t.ticker === ticker);
        const row = rows.find((r) => (r.ticker ?? "").trim().toUpperCase() === ticker);

        let existing: Trade[] = [];
        let name: string | undefined;
        if (row) {
          try {
            const plain = JSON.parse(row.encrypted_data) as InvestmentPlain;
            existing = plain.trades ?? [];
            name = plain.name;
          } catch { /* treat as empty */ }
        }

        const fresh = newTrades(mine, existing);
        already += mine.length - fresh.length;
        if (fresh.length === 0) continue;

        groups.push({
          ticker, trades: fresh, existingId: row?.id, existingName: name,
          needPrice: fresh.filter((t) => t.needsPrice),
        });
      }

      setSummary({
        broker: parsed.broker,
        found: parsed.trades.length, already,
        from: parsed.from, to: parsed.to,
        unparsed: parsed.unparsed, groups,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read that PDF.");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!summary) return;
    setBusy(true); setError("");
    try {
      let written = 0;

      for (const g of summary.groups) {
        const incoming: Trade[] = g.trades.map((t) => ({
          id: crypto.randomUUID(),
          date: t.date,
          side: t.side,
          units: t.units,
          price: t.needsPrice ? Number(prices[`${g.ticker}:${t.date}:${t.units}`]) || 0 : t.price,
          ...(t.fee ? { fee: t.fee } : {}),
          ...(t.needsPrice
            ? { note: "Transferred in — the statement carries no price, so this was entered by hand." }
            : {}),
        }));

        if (g.existingId) {
          const rows = await localList<InvestmentRow>("investments");
          const row = rows.find((r) => r.id === g.existingId);
          if (!row) continue;
          const plain = JSON.parse(row.encrypted_data) as InvestmentPlain;
          const merged: InvestmentPlain = { ...plain, trades: [...(plain.trades ?? []), ...incoming] };
          const pos = positionOf(merged);
          merged.shares_held = pos.units;
          merged.avg_cost = pos.avgCost;
          await dbUpdate("investments", g.existingId, { encrypted_data: JSON.stringify(merged) });
        } else {
          const plain: InvestmentPlain = {
            name: g.ticker, current_price: 0, shares_held: 0,
            target_shares: 0, currency: "GHS", avg_cost: 0, trades: incoming,
          };
          const pos = positionOf(plain);
          plain.shares_held = pos.units;
          plain.avg_cost = pos.avgCost;
          await dbCreate("investments", {
            ticker: g.ticker,
            asset_class: g.trades[0]?.assetClass ?? "local_stock",
            encrypted_data: JSON.stringify(plain),
          });
        }
        written += incoming.length;
      }

      setDone(`Imported ${written} trade${written === 1 ? "" : "s"}.`);
      setSummary(null);
      setPrices({});
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the trades.");
    } finally {
      setBusy(false);
    }
  }

  const totalNew = summary?.groups.reduce((n, g) => n + g.trades.length, 0) ?? 0;
  const missingPrice = summary?.groups.some((g) =>
    g.needPrice.some((t) => !Number(prices[`${g.ticker}:${t.date}:${t.units}`]))) ?? false;

  return (
    <div className="glass-card stmt-card">
      <div className="stmt-head">
        <div>
          <h3>
            <i className="fas fa-file-arrow-up" style={{ color: "var(--a-primary)", marginRight: "0.5rem" }} />
            Import from statement
          </h3>
          <p>
            Drop in an IC Securities or Black Star PDF and every buy and sell is read off it.
            Trades already logged are skipped, so re-importing the same file changes nothing.
          </p>
        </div>
        <label className="btn btn-outline stmt-pick">
          <i className="fas fa-file-pdf" /> Choose PDF
          <input type="file" accept="application/pdf,.pdf" onChange={onFile} hidden disabled={busy} />
        </label>
      </div>

      {busy && !summary && (
        <p className="stmt-status"><i className="fas fa-circle-notch fa-spin" /> Reading the statement…</p>
      )}
      {error && <p className="stmt-error"><i className="fas fa-triangle-exclamation" /> {error}</p>}
      {done && <p className="stmt-done"><i className="fas fa-check" /> {done}</p>}

      {summary && (
        <div className="stmt-review">
          <p className="stmt-summary">
            <strong>{summary.broker}</strong> · <strong>{summary.found}</strong> trades
            {summary.from && <> · {summary.from} to {summary.to}</>}
            {summary.already > 0 && <> · <strong>{summary.already}</strong> already logged</>}
            {" · "}<strong>{totalNew}</strong> new
          </p>

          {totalNew === 0 ? (
            <p className="stmt-status">Everything in this statement is already logged. Nothing to do.</p>
          ) : (
            <>
              <div className="stmt-groups">
                {summary.groups.map((g) => (
                  <div key={g.ticker} className="stmt-group">
                    <div className="stmt-group-head">
                      <strong>{g.ticker}</strong>
                      <span>
                        {g.trades.length} new
                        {g.existingId
                          ? ` · adding to ${g.existingName ?? g.ticker}`
                          : " · a new holding will be created"}
                      </span>
                    </div>

                    {g.needPrice.map((t) => {
                      const key = `${g.ticker}:${t.date}:${t.units}`;
                      return (
                        <div key={key} className="stmt-needprice">
                          <span>
                            {t.units} units transferred in on {t.date}. The statement carries no
                            price — what did they cost you per share?
                          </span>
                          <input
                            type="number" step="any" min="0" className="form-control"
                            placeholder="₵ per share"
                            value={prices[key] ?? ""}
                            onChange={(ev) => setPrices((p) => ({ ...p, [key]: ev.target.value }))}
                          />
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>

              {summary.unparsed.length > 0 && (
                <p className="stmt-warn">
                  <i className="fas fa-circle-info" /> {summary.unparsed.length} line
                  {summary.unparsed.length === 1 ? "" : "s"} looked like activity but weren&apos;t
                  understood, so they were left out rather than guessed at.
                </p>
              )}

              <div className="stmt-actions">
                <button className="btn btn-primary" onClick={apply} disabled={busy || missingPrice}>
                  {busy ? <i className="fas fa-circle-notch fa-spin" /> : `Import ${totalNew} trades`}
                </button>
                <button className="btn btn-outline" onClick={() => { setSummary(null); setPrices({}); }}>
                  Cancel
                </button>
                {missingPrice && (
                  <span className="stmt-hint">Fill in the transfer prices above first.</span>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
