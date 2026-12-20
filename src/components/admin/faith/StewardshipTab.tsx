"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AreaTrend, ChartCard, ghs } from "@/components/admin/charts";
import { localList } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import { parseRows } from "@/lib/data/rows";
import { categoryOf } from "@/lib/budgets";
import { CATEGORY_BY_ID } from "@/lib/categories";
import { isSpending, kindOf } from "@/lib/money";
import type { TransactionPlain, TransactionRow } from "@/lib/types/finance";
import type { FaithStore } from "@/lib/faith/store";

/**
 * Stewardship from your own ledger: giving against income, month by month,
 * and a coach that reads the numbers and answers them with Scripture.
 *
 * Giving is whatever you logged under the "Giving & Tithe" category. Income
 * follows the Overview's rule — money in, excluding transfers and investment
 * returns — so the two pages never disagree about what you earned.
 */

interface Month {
  key: string;
  label: string;
  income: number;
  given: number;
  spent: number;
  saved: number;
  debtPaid: number;
  byCategory: Record<string, number>;
}

interface Tip {
  tone: "good" | "watch" | "act";
  icon: string;
  title: string;
  body: string;
  verse: string;
}

const MONTHS = 6;

export default function StewardshipTab({ store }: { store: FaithStore }) {
  const { settings, saveSettings } = store;
  const [txns, setTxns] = useState<{ date: string; plain: TransactionPlain }[] | null>(null);
  const [rateDraft, setRateDraft] = useState(String(Math.round(settings.titheRate * 100)));

  const load = useCallback(async () => {
    await ensurePulled("transactions");
    const rows = await localList<TransactionRow>("transactions");
    setTxns(parseRows<TransactionRow, TransactionPlain>(rows).map(({ row, plain }) => ({ date: row.date, plain })));
  }, []);
  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["transactions"], load);
  useEffect(() => setRateDraft(String(Math.round(settings.titheRate * 100))), [settings.titheRate]);

  const months = useMemo<Month[]>(() => {
    const now = new Date();
    const list: Month[] = [];
    for (let i = MONTHS - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      list.push({
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
        label: d.toLocaleDateString("en-GH", { month: "short" }),
        income: 0, given: 0, spent: 0, saved: 0, debtPaid: 0, byCategory: {},
      });
    }
    const byKey = new Map(list.map((m) => [m.key, m]));
    for (const { date, plain } of txns ?? []) {
      const m = byKey.get(date?.slice(0, 7));
      if (!m || plain.transfer) continue;
      const amt = Number(plain.amount) || 0;
      if (plain.type === "in") {
        if (plain.kind !== "investment_return") m.income += amt;
        continue;
      }
      const kind = kindOf(plain);
      if (kind === "saving" || kind === "investment") m.saved += amt;
      else if (kind === "debt_payment") m.debtPaid += amt;
      if (isSpending(plain)) {
        const cat = categoryOf(plain);
        if (cat === "giving") m.given += amt;
        else {
          m.spent += amt;
          m.byCategory[cat] = (m.byCategory[cat] ?? 0) + amt;
        }
      }
    }
    return list;
  }, [txns]);

  const rate = settings.titheRate;
  const cur = months.at(-1)!;
  const target = cur.income * rate;
  const gap = Math.max(0, target - cur.given);
  const totals = months.reduce((a, m) => ({ income: a.income + m.income, given: a.given + m.given, saved: a.saved + m.saved, spent: a.spent + m.spent }), { income: 0, given: 0, saved: 0, spent: 0 });
  const givingRate = totals.income > 0 ? totals.given / totals.income : 0;
  const saveRate = totals.income > 0 ? totals.saved / totals.income : 0;

  // Consecutive months, ending with the latest complete one or this one, with any giving.
  let givingStreak = 0;
  for (let i = months.length - 1; i >= 0; i--) {
    if (months[i].given > 0) givingStreak++;
    else if (i === months.length - 1) continue;
    else break;
  }

  const chart = months.map((m) => ({ month: m.label, given: Math.round(m.given), target: Math.round(m.income * rate) }));

  const tips = useMemo<Tip[]>(() => {
    const out: Tip[] = [];
    if (cur.income > 0 && cur.given >= target) {
      out.push({ tone: "good", icon: "fa-seedling", title: "You honoured God first this month", body: `You have given ${ghs(cur.given)} — ${Math.round((cur.given / cur.income) * 100)}% of ${ghs(cur.income)} income. Keep it first, not left over.`, verse: "Honour the LORD with thy substance, and with the firstfruits of all thine increase. — Proverbs 3:9" });
    } else if (cur.income > 0) {
      out.push({ tone: "act", icon: "fa-hand-holding-heart", title: `${ghs(gap)} to reach your ${Math.round(rate * 100)}%`, body: `You have received ${ghs(cur.income)} this month and given ${ghs(cur.given)}. Set the rest aside now, before it is spent — giving from what's left rarely happens.`, verse: "Bring ye all the tithes into the storehouse… and prove me now herewith. — Malachi 3:10" });
    }
    if (totals.income > 0 && saveRate < 0.1) {
      out.push({ tone: "watch", icon: "fa-piggy-bank", title: `You're saving ${Math.round(saveRate * 100)}% of income`, body: "Aim for at least 10% saved or invested. Start with a fixed amount on payday, even if it's small.", verse: "There is treasure to be desired and oil in the dwelling of the wise; but a foolish man spendeth it up. — Proverbs 21:20" });
    } else if (totals.income > 0) {
      out.push({ tone: "good", icon: "fa-piggy-bank", title: `Saving ${Math.round(saveRate * 100)}% — like the ant`, body: "You are putting money aside steadily. Give each pot a purpose, so saving becomes building rather than hoarding.", verse: "Go to the ant… which provideth her meat in the summer. — Proverbs 6:6–8" });
    }
    if (cur.income > 0 && cur.spent > cur.income) {
      out.push({ tone: "act", icon: "fa-triangle-exclamation", title: "Spending is ahead of income", body: `This month you've spent ${ghs(cur.spent)} against ${ghs(cur.income)} in. Count the cost before the next purchase: list what must be paid before the month ends.`, verse: "For which of you, intending to build a tower, sitteth not down first, and counteth the cost? — Luke 14:28" });
    }
    const top = Object.entries(cur.byCategory).sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] > 0) {
      const label = CATEGORY_BY_ID[top[0]]?.label ?? top[0];
      out.push({ tone: top[1] > cur.given * 3 && cur.given > 0 ? "watch" : "good", icon: CATEGORY_BY_ID[top[0]]?.icon?.replace("fas ", "") ?? "fa-receipt", title: `${label} is where most money went`, body: `${ghs(top[1])} on ${label.toLowerCase()} this month, ${ghs(cur.given)} given. Your spending shows what your heart is treasuring — is this the ratio you want?`, verse: "For where your treasure is, there will your heart be also. — Matthew 6:21" });
    }
    if (months.some((m) => m.debtPaid > 0)) {
      out.push({ tone: "good", icon: "fa-link-slash", title: "You're paying debt down", body: `${ghs(months.reduce((s, m) => s + m.debtPaid, 0))} repaid over ${MONTHS} months. Every payment is a step toward freedom; avoid new debt while you finish.`, verse: "Owe no man any thing, but to love one another. — Romans 13:8" });
    }
    if (givingStreak >= 3) {
      out.push({ tone: "good", icon: "fa-fire", title: `${givingStreak} months of giving in a row`, body: "Consistency is the mark of a cheerful giver. Consider one extra act of generosity this month — to someone who cannot repay.", verse: "God loveth a cheerful giver. — 2 Corinthians 9:7" });
    }
    if (out.length === 0) {
      out.push({ tone: "watch", icon: "fa-pen", title: "Log a month of income and giving", body: "Record income and use the Giving & Tithe category on offerings, so the coach can read your stewardship.", verse: "It is required in stewards, that a man be found faithful. — 1 Corinthians 4:2" });
    }
    return out;
  }, [cur, target, gap, rate, totals.income, saveRate, months, givingStreak]);

  if (txns === null) return <div className="glass-card os-faith-card"><div className="os-reader-skel"><span /><span /><span /></div></div>;

  return (
    <div className="os-steward">
      <section className="os-hero os-hero-card os-steward-hero">
        <div className="os-hero-top">
          <span className="os-hero-label">Given this month</span>
          <span className="os-hero-chip"><i className="fas fa-hand-holding-heart" />{Math.round(rate * 100)}% goal</span>
        </div>
        <div className="os-hero-amount">{ghs(cur.given)}</div>
        <div className="os-progress light"><span style={{ width: `${target > 0 ? Math.min(100, (cur.given / target) * 100) : 0}%` }} /></div>
        <div className="os-hero-split os-hero-split--three" style={{ marginTop: ".9rem" }}>
          <div><span>Income</span><strong>{ghs(cur.income)}</strong></div>
          <div><span>Tithe goal</span><strong>{ghs(target)}</strong></div>
          <div><span>{gap > 0 ? "To go" : "Beyond goal"}</span><strong>{ghs(gap > 0 ? gap : cur.given - target)}</strong></div>
        </div>
      </section>

      <div className="os-kpis" style={{ marginTop: "1rem" }}>
        <div className="os-kpi"><span><i className="fas fa-percent" style={{ color: "var(--os-c3)" }} />Giving rate · {MONTHS}m</span><strong>{(givingRate * 100).toFixed(1)}%</strong></div>
        <div className="os-kpi"><span><i className="fas fa-piggy-bank" style={{ color: "var(--os-pos)" }} />Saving rate · {MONTHS}m</span><strong>{(saveRate * 100).toFixed(1)}%</strong></div>
        <div className="os-kpi"><span><i className="fas fa-fire" style={{ color: "var(--os-warn)" }} />Giving streak</span><strong>{givingStreak} mo</strong></div>
        <div className="os-kpi"><span><i className="fas fa-gift" style={{ color: "var(--os-c5)" }} />Given · {MONTHS}m</span><strong>{ghs(totals.given)}</strong></div>
      </div>

      <div className="os-chart-grid">
        <ChartCard title="Giving vs. your goal" subtitle={`Last ${MONTHS} months, against ${Math.round(rate * 100)}% of income`}>
          <AreaTrend
            data={chart}
            xKey="month"
            height={220}
            series={[
              { key: "given", name: "Given", color: "var(--os-c3)" },
              { key: "target", name: "Goal", color: "var(--os-gold)" },
            ]}
          />
          <div className="os-legend">
            <span><i style={{ background: "var(--os-c3)" }} />Given</span>
            <span><i style={{ background: "var(--os-gold)" }} />{Math.round(rate * 100)}% goal</span>
          </div>
        </ChartCard>

        <section className="glass-card os-faith-card">
          <h3 className="os-chart-title"><i className="fas fa-sliders" /> Your giving goal</h3>
          <p className="os-chart-sub">The tithe is 10%. Some give more as they grow; set what you have purposed in your heart.</p>
          <div className="os-rate">
            {[10, 12, 15, 20].map((r) => (
              <button key={r} type="button" className={`os-chip${Math.round(rate * 100) === r ? " active" : ""}`} onClick={() => saveSettings({ titheRate: r / 100 })}>{r}%</button>
            ))}
            <label className="os-rate-custom">
              <input
                className="form-control"
                type="number"
                min={1}
                max={90}
                value={rateDraft}
                onChange={(e) => setRateDraft(e.target.value)}
                onBlur={() => {
                  const n = Number(rateDraft);
                  if (n >= 1 && n <= 90 && n / 100 !== rate) saveSettings({ titheRate: n / 100 });
                  else setRateDraft(String(Math.round(rate * 100)));
                }}
              />%
            </label>
          </div>
          <p className="os-chart-sub" style={{ marginTop: ".8rem" }}>
            Log offerings, tithes and seeds under <strong>Giving &amp; Tithe</strong> in Wallet and they count here automatically.
          </p>
        </section>
      </div>

      <div className="os-section-head"><h2>Stewardship coach</h2></div>
      <div className="os-coach">
        {tips.map((t, i) => (
          <article key={i} className={`os-coach-card ${t.tone}`}>
            <span className="os-insight-icon"><i className={`fas ${t.icon}`} /></span>
            <div>
              <div className="os-insight-title">{t.title}</div>
              <div className="os-insight-detail">{t.body}</div>
              <blockquote className="os-coach-verse">{t.verse}</blockquote>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
