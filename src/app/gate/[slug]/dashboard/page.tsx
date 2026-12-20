import { createClient } from "@/lib/supabase/server";
import type { Metadata } from "next";
import { fetchGhsRates, toGhsServer } from "@/lib/fx.server";
import { cashFlow, isEarnedIncome, isSpending, transactionKindLabel } from "@/lib/money";
import DashboardCharts from "./DashboardCharts";
import OverviewTabs from "./OverviewTabs";
import SpendingInsights from "./SpendingInsights";
import HomeWord from "@/components/admin/faith/HomeWord";
import { buildSpendingSummary, type SummaryInput, type GoalSnapshot } from "@/lib/insights";
import { CORE_ACCOUNTS, type TransactionPlain } from "@/lib/types/finance";
import { isPotKey, potKey, recoverPotsFromTransactions, type PotPlain } from "@/lib/pots";
import { CATEGORY_BY_ID } from "@/lib/categories";
import {
  DEFAULT_STEWARDSHIP_PLAN,
  evaluateFixedCostGuardrail,
  evaluateFinancialLadder,
  type StewardshipPlan,
} from "@/lib/stewardship";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Home" };

const GHS = (n: number) =>
  "₵" + Math.abs(n).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const SIGNED_GHS = (n: number) =>
  `${n > 0 ? "+" : n < 0 ? "−" : ""}${GHS(n)}`;

const CLASS_LABEL: Record<string, string> = {
  local_stock: "Local Stocks",
  foreign_stock: "Foreign Stocks",
  crypto: "Crypto",
  fund: "Funds",
};
const CLASS_COLOR: Record<string, string> = {
  local_stock: "#06b6d4",
  foreign_stock: "#8b5cf6",
  crypto: "#f59e0b",
  fund: "var(--os-pos)",
};

const PERIODS = [
  { key: "month", label: "This Month" },
  { key: "year",  label: "This Year"  },
  { key: "all",   label: "All Time"   },
] as const;
type Period = (typeof PERIODS)[number]["key"];

const pad2 = (n: number) => String(n).padStart(2, "0");
const localIsoDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** String-prefix comparison avoids UTC midnight timezone shift on ISO date strings. */
function inPeriod(dateStr: string, period: Period, now: Date): boolean {
  if (period === "all") return true;
  if (!dateStr) return false;
  const yearPrefix = String(now.getFullYear());
  if (period === "year") return dateStr.slice(0, 4) === yearPrefix;
  const monthPrefix = `${yearPrefix}-${pad2(now.getMonth() + 1)}`;
  return dateStr.slice(0, 7) === monthPrefix;
}

/** Page past Supabase PostgREST's default 1,000-row cap so Year & All-Time totals never truncate. */
async function fetchAllTransactions(
  supabase: Awaited<ReturnType<typeof createClient>>
): Promise<{ id: string; encrypted_data: string; date: string }[]> {
  const PAGE = 1000;
  const all: { id: string; encrypted_data: string; date: string }[] = [];
  for (let from = 0; from < 20000; from += PAGE) {
    const { data, error } = await supabase
      .from("transactions")
      .select("id, encrypted_data, date")
      .order("date", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error || !data || data.length === 0) break;
    all.push(...data);
    if (data.length < PAGE) break;
  }
  return all;
}

export default async function DashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ period?: string }>;
}) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const period: Period =
    (["month", "year", "all"] as Period[]).includes(sp.period as Period)
      ? (sp.period as Period)
      : "month";
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const now = new Date();
  const today = localIsoDate(now);
  const currentMonthKey = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;

  const [txnRows, invRes, debtRes, taskRes, journalRes, earningsRes, vaultRes, balRes, savingsRes, goalRes, potsRes, budgetsRes] = await Promise.all([
    fetchAllTransactions(supabase),
    supabase.from("investments").select("encrypted_data, asset_class, ticker"),
    supabase.from("debts").select("id, encrypted_data, due_date, is_closed, created_at").eq("is_closed", false).order("created_at", { ascending: false }),
    supabase.from("tasks").select("encrypted_data").eq("date", today).maybeSingle(),
    supabase.from("journal").select("date, encrypted_data").order("date", { ascending: false }).limit(30),
    supabase.from("earnings").select("encrypted_data"),
    supabase.from("vault_items").select("id", { count: "exact", head: true }),
    supabase.from("account_balances").select("account, amount"),
    supabase.from("savings_transfers").select("id, pot_id, direction, account, amount, date"),
    supabase.from("goals").select("encrypted_data"),
    supabase.from("pots").select("id, encrypted_data"),
    supabase.from("budgets").select("encrypted_data"),
  ]);

  // ── Stewardship plan (if configured) ─────────────────────────────────
  let plan: StewardshipPlan = { ...DEFAULT_STEWARDSHIP_PLAN };
  for (const row of budgetsRes.data ?? []) {
    try {
      const p = JSON.parse(row.encrypted_data);
      if (p?.recordType === "stewardship_plan") {
        const { recordType: _rt, ...rest } = p;
        void _rt;
        plan = { ...DEFAULT_STEWARDSHIP_PLAN, ...rest };
        break;
      }
    } catch { /* skip */ }
  }

  // ── Account balances & active savings pots ───────────────────────────
  const byAccount: Record<string, number> = { momo: 0, bank: 0, cash: 0 };
  for (const row of balRes.data ?? []) {
    byAccount[row.account] = Number(row.amount) || 0;
  }
  const spendableCash = CORE_ACCOUNTS.reduce((sum, account) => sum + (byAccount[account] || 0), 0);

  // Exclude archived pots from active savings cash & net worth.
  const potMetaById = new Map<string, PotPlain>();
  for (const row of potsRes.data ?? []) {
    try {
      const plain = JSON.parse(row.encrypted_data) as PotPlain;
      if (plain?.label) potMetaById.set(row.id, plain);
    } catch { /* skip */ }
  }

  const savingsByAccount = new Map<string, number>();
  for (const [account, amount] of Object.entries(byAccount)) {
    if (!isPotKey(account)) continue;
    const potId = account.slice(4);
    const meta = potMetaById.get(potId);
    if (meta?.archived) continue;
    savingsByAccount.set(account, amount);
  }
  // Fallback to ledger-derived balances only when no balance cache row exists yet.
  for (const pot of recoverPotsFromTransactions(txnRows, savingsRes.data ?? [])) {
    const meta = potMetaById.get(pot.id);
    if (meta?.archived) continue;
    if (!savingsByAccount.has(potKey(pot.id))) {
      savingsByAccount.set(potKey(pot.id), pot.balance);
    }
  }
  const savingsCash = Math.round([...savingsByAccount.values()].reduce((sum, amount) => sum + amount, 0) * 100) / 100;
  const liquidCash = Math.round((spendableCash + savingsCash) * 100) / 100;

  let granaryBalance = 0;
  let sinkingBalance = 0;
  let seedPotBalance = 0;
  for (const [account, amount] of savingsByAccount.entries()) {
    const meta = potMetaById.get(account.slice(4));
    const role = meta?.role ?? "granary";
    if (role === "sinking") sinkingBalance += amount;
    else if (role === "seed") seedPotBalance += amount;
    else granaryBalance += amount;
  }

  // ── Transactions parsed once, fed into the canonical cashFlow() engine ─
  const parsedTxns: { date: string; plain: TransactionPlain }[] = [];
  const recentTxns: { date: string; plain: TransactionPlain }[] = [];
  for (const row of txnRows) {
    try {
      const plain = JSON.parse(row.encrypted_data) as TransactionPlain;
      parsedTxns.push({ date: row.date, plain });
      if (recentTxns.length < 5) recentTxns.push({ date: row.date, plain });
    } catch { /* skip */ }
  }

  const periodTxns = parsedTxns.filter(({ date }) => inPeriod(date, period, now));
  const periodFlow = cashFlow(periodTxns);
  const monthTxns = parsedTxns.filter(({ date }) => inPeriod(date, "month", now));
  const monthFlow = cashFlow(monthTxns);

  // ── Investments ───────────────────────────────────────────────────────
  const portfolioByClass: Record<string, { value: number; count: number }> = {};
  const fxRates = (await fetchGhsRates())?.rates ?? null;
  let portfolioTotal = 0;
  for (const row of invRes.data ?? []) {
    try {
      const p = JSON.parse(row.encrypted_data);
      const val = toGhsServer(
        (Number(p.current_price) || 0) * (Number(p.shares_held) || 0),
        p.currency,
        fxRates
      );
      const cls = row.asset_class as string;
      if (!portfolioByClass[cls]) portfolioByClass[cls] = { value: 0, count: 0 };
      portfolioByClass[cls].value += val;
      portfolioByClass[cls].count += 1;
      portfolioTotal += val;
    } catch { /* skip */ }
  }
  const assetCount = invRes.data?.length ?? 0;

  // ── Debts ─────────────────────────────────────────────────────────────
  interface DebtItem { id: string; label: string; direction: string; counterparty: string; totalAmt: number; paidAmt: number; remaining: number; pct: number; dueDate: string | null; isOverdue: boolean }
  const debtItems: DebtItem[] = [];
  let totalOwed = 0, totalLent = 0;
  for (const row of debtRes.data ?? []) {
    try {
      const p = JSON.parse(row.encrypted_data);
      const total = Number(p.total_amount) || 0;
      const paid = Number(p.paid_amount) || 0;
      const rem = Math.max(0, total - paid);
      const pct = total > 0 ? Math.min(100, Math.round((paid / total) * 100)) : 0;
      const dueDate = p.due_date || row.due_date || null;
      const isOverdue = dueDate ? dueDate < today : false;
      if (p.direction === "owe") totalOwed += rem; else totalLent += rem;
      debtItems.push({ id: row.id, label: p.label || "Untitled", direction: p.direction, counterparty: p.counterparty || "—", totalAmt: total, paidAmt: paid, remaining: rem, pct, dueDate, isOverdue });
    } catch { /* skip */ }
  }
  debtItems.sort((a, b) => {
    if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
    return b.remaining - a.remaining;
  });

  // ── Stewardship Ladder & 50% Fixed-Cost Guardrail ─────────────────────
  const refIncome = monthFlow.income > 0 ? monthFlow.income : plan.baselineIncome;
  const fixedGuardrail = evaluateFixedCostGuardrail(monthTxns, refIncome, plan);
  const ladder = evaluateFinancialLadder({
    monthlyLivingCost: Math.round(plan.baselineIncome * (plan.livingCeilingPct / 100)),
    consumerDebt: totalOwed,
    granaryBalance,
    sinkingBalance,
    seedCapital: portfolioTotal + seedPotBalance,
    monthlyIncome: monthFlow.income,
    monthlySetAside: monthFlow.totalSetAside,
    monthlyGiving: fixedGuardrail.givingSpent,
    plan,
  });
  const activeRung = ladder.rungs.find((r) => r.step === ladder.activeStep) ?? ladder.rungs[0];

  // ── Tasks ─────────────────────────────────────────────────────────────
  let tasksDone = 0, tasksTotal = 0;
  if (taskRes.data) {
    try {
      const tasks = JSON.parse(taskRes.data.encrypted_data).tasks ?? [];
      tasksTotal = tasks.length;
      tasksDone = tasks.filter((t: { done: boolean }) => t.done).length;
    } catch { /* no tasks */ }
  }

  // ── Journal ───────────────────────────────────────────────────────────
  const journalDates = new Set((journalRes.data ?? []).map((r) => r.date));
  let streak = 0;
  for (let i = 0; i < 30; i++) {
    const d = new Date(now); d.setDate(d.getDate() - i);
    if (journalDates.has(localIsoDate(d))) streak++;
    else if (i > 0) break;
  }
  let lastEntryTitle = "—";
  if ((journalRes.data ?? []).length > 0) {
    try {
      const p = JSON.parse(journalRes.data![0].encrypted_data);
      lastEntryTitle = p.title || journalRes.data![0].date;
    } catch { lastEntryTitle = journalRes.data![0].date; }
  }

  // ── Earnings ──────────────────────────────────────────────────────────
  let totalEarnings = 0;
  const earningsBySource: Record<string, number> = {};
  for (const row of earningsRes.data ?? []) {
    try {
      const p = JSON.parse(row.encrypted_data);
      const amt = Number(p.amount) || 0;
      const dateField = p.date || p.created_at || today;
      if (!inPeriod(dateField, period, now)) continue;
      totalEarnings += amt;
      const src = p.source || p.category || "Other";
      earningsBySource[src] = (earningsBySource[src] || 0) + amt;
    } catch { /* skip */ }
  }
  const topEarnings = Object.entries(earningsBySource)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  const taskPct = tasksTotal > 0 ? Math.round((tasksDone / tasksTotal) * 100) : 0;
  const netDebts = Math.round((totalLent - totalOwed) * 100) / 100;
  const netWorth = Math.round((liquidCash + portfolioTotal + netDebts) * 100) / 100;
  const vaultCount = vaultRes.count ?? 0;

  // ── Prepare Data for Recharts (strict earned income vs consumption) ───
  const cashFlowByMonth: Record<string, { income: number; expenses: number }> = {};
  for (const { date, plain } of parsedTxns) {
    if (!date || plain.transfer) continue;
    const amt = Number(plain.amount) || 0;
    if (amt <= 0) continue;
    const monthKey = date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(monthKey)) continue;
    if (!cashFlowByMonth[monthKey]) cashFlowByMonth[monthKey] = { income: 0, expenses: 0 };
    if (isEarnedIncome(plain)) cashFlowByMonth[monthKey].income += amt;
    else if (isSpending(plain)) cashFlowByMonth[monthKey].expenses += amt;
  }
  const cashFlowData = Object.entries(cashFlowByMonth)
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-6)
    .map(([month, data]) => {
      const [y, m] = month.split("-").map(Number);
      const label = new Date(y, (m || 1) - 1, 1).toLocaleDateString("en-US", { month: "short" });
      return {
        month: label,
        income: Math.round(data.income * 100) / 100,
        expenses: Math.round(data.expenses * 100) / 100,
      };
    });

  // ── Last 7 days of spending, and the 7 before for comparison ──────────
  const spendByDay: Record<string, number> = {};
  for (const { date, plain } of parsedTxns) {
    if (!date || !isSpending(plain)) continue;
    spendByDay[date] = (spendByDay[date] ?? 0) + (Number(plain.amount) || 0);
  }
  const weekData: { day: string; spent: number }[] = [];
  let weekSpent = 0, prevWeekSpent = 0;
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now); d.setDate(d.getDate() - i);
    const v = spendByDay[localIsoDate(d)] ?? 0;
    if (i < 7) {
      weekSpent += v;
      weekData.push({ day: d.toLocaleDateString("en-GH", { weekday: "short" }), spent: Math.round(v * 100) / 100 });
    } else prevWeekSpent += v;
  }
  const weekDelta = prevWeekSpent > 0 ? ((weekSpent - prevWeekSpent) / prevWeekSpent) * 100 : null;

  const portfolioData = Object.entries(portfolioByClass).map(([cls, data]) => ({
    name: CLASS_LABEL[cls] ?? cls,
    value: data.value,
  }));

  // ── Spending summary for the AI insight card (aggregates only) ───────
  const summaryInput: SummaryInput[] = parsedTxns;
  const activeBalances: Record<string, number> = {
    momo: byAccount.momo ?? 0,
    bank: byAccount.bank ?? 0,
    cash: byAccount.cash ?? 0,
  };
  for (const [k, v] of savingsByAccount.entries()) activeBalances[k] = v;

  const goalSnapshots: GoalSnapshot[] = [];
  for (const row of goalRes.data ?? []) {
    try {
      const g = JSON.parse(row.encrypted_data);
      if (!g?.title) continue;
      const deadline: string | undefined = g.deadline || undefined;
      goalSnapshots.push({
        title: String(g.title),
        type: String(g.type ?? "monthly"),
        selfReportedProgressPct: Number(g.progress) || 0,
        selfReportedStatus: String(g.status ?? "on_track"),
        deadline,
        daysLeft: deadline
          ? Math.round((new Date(deadline).getTime() - now.getTime()) / 86400000)
          : undefined,
      });
    } catch { /* skip */ }
  }

  const spendingSummary = buildSpendingSummary(summaryInput, activeBalances, {
    windowMonths: 6,
    debts: { owed: totalOwed, lent: totalLent },
    goals: goalSnapshots,
    portfolio: {
      total: portfolioTotal,
      byClass: Object.entries(portfolioByClass).map(([assetClass, v]) => ({
        assetClass: CLASS_LABEL[assetClass] ?? assetClass,
        value: v.value,
        holdings: v.count,
      })),
    },
  });

  const base = `/gate/${slug}/dashboard`;
  const rawName =
    (user?.user_metadata?.display_name as string | undefined) ||
    (user?.user_metadata?.full_name as string | undefined);
  const firstName = rawName?.trim().split(/\s+/)[0] || (user?.email?.split("@")[0] ?? "friend");
  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const hasMonthActivity = monthFlow.income > 0 || monthFlow.spending > 0;

  const quick = [
    { icon: "fa-plus", label: "Log", href: `${base}/finance?add=1` },
    { icon: "fa-compass", label: "Plan", href: `${base}/plan` },
    { icon: "fa-chart-line", label: "Invest", href: `${base}/investments` },
    { icon: "fa-hand-holding-dollar", label: "Debts", href: `${base}/debts` },
    { icon: "fa-book-open", label: "Journal", href: `${base}/journal` },
    { icon: "fa-calendar-check", label: "Planner", href: `${base}/planner` },
    { icon: "fa-bullseye", label: "Goals", href: `${base}/goals` },
    { icon: "fa-hands-praying", label: "Pray", href: `${base}/faith?tab=prayer` },
  ];

  const accounts = [
    { label: "MoMo", value: byAccount.momo ?? 0, icon: "fa-mobile-screen", tint: "#f5b301" },
    { label: "Bank", value: byAccount.bank ?? 0, icon: "fa-building-columns", tint: "var(--os-accent)" },
    { label: "Cash", value: byAccount.cash ?? 0, icon: "fa-wallet", tint: "var(--os-pos)" },
    { label: "Savings", value: savingsCash, icon: "fa-piggy-bank", tint: "var(--os-c2)" },
  ];

  // Build concise reconciliation footnote whenever non-operating flows exist in the period
  const flowNotes: string[] = [];
  if (periodFlow.adjustmentsIn > 0 || periodFlow.adjustmentsOut > 0) {
    flowNotes.push(`Adjustments ${SIGNED_GHS(periodFlow.adjustments)}`);
  }
  if (periodFlow.debtRepaid > 0) flowNotes.push(`Debt paid ${GHS(periodFlow.debtRepaid)}`);
  if (periodFlow.loansReceived > 0) flowNotes.push(`Loans in ${GHS(periodFlow.loansReceived)}`);
  if (periodFlow.lentOut > 0) flowNotes.push(`Lent ${GHS(periodFlow.lentOut)}`);
  if (periodFlow.debtPaybacks > 0) flowNotes.push(`Paybacks ${GHS(periodFlow.debtPaybacks)}`);
  if (periodFlow.investmentReturns > 0) flowNotes.push(`Returns ${GHS(periodFlow.investmentReturns)}`);

  void currentMonthKey;

  return (
    <div className="admin-page os-home">
      {/* ── Greeting ─────────────────────────────────────────────── */}
      <header className="os-greet">
        <div className="os-avatar" aria-hidden>{firstName.charAt(0).toUpperCase()}</div>
        <div>
          <p>{greeting},</p>
          <h1>{firstName.charAt(0).toUpperCase() + firstName.slice(1)}</h1>
        </div>
        <span className="os-greet-date">
          {now.toLocaleDateString("en-GH", { weekday: "short", day: "numeric", month: "short" })}
        </span>
      </header>

      {/* ── ① Net worth card ─────────────────────────────────────── */}
      <section className="os-hero os-hero-card">
        <div className="os-hero-top">
          <span className="os-hero-label">Net worth</span>
          {hasMonthActivity && (
            <span className="os-hero-chip" title="Earned income minus consumption expenses this month">
              <i className={`fas fa-arrow-trend-${monthFlow.surplus >= 0 ? "up" : "down"}`} />
              {SIGNED_GHS(monthFlow.surplus)} surplus this mo
            </span>
          )}
        </div>
        <div className="os-hero-amount">{netWorth < 0 ? "−" : ""}{GHS(netWorth)}</div>
        <div className="os-hero-split">
          <div>
            <span>Spendable</span>
            <strong>{spendableCash < 0 ? "−" : ""}{GHS(spendableCash)}</strong>
          </div>
          <div>
            <span>Savings pots</span>
            <strong>{GHS(savingsCash)}</strong>
          </div>
          <div>
            <span>Portfolio</span>
            <strong>{GHS(portfolioTotal)}</strong>
          </div>
          <div>
            <span>Debts (net)</span>
            <strong>{SIGNED_GHS(netDebts)}</strong>
          </div>
        </div>
        <div className="os-hero-actions">
          <a className="os-hero-btn solid" href={`${base}/finance?add=1`}><i className="fas fa-plus" />Add transaction</a>
          <a className="os-hero-btn ghost" href={`${base}/plan`}><i className="fas fa-compass" />Budget &amp; Plan</a>
        </div>
      </section>

      {/* ── ② Quick actions ──────────────────────────────────────── */}
      <nav className="os-actions os-actions--eight" aria-label="Quick actions">
        {quick.map((q) => (
          <a key={q.label} href={q.href} className="os-action">
            <span className="os-action-icon"><i className={`fas ${q.icon}`} /></span>
            {q.label}
          </a>
        ))}
      </nav>

      {/* ── Daily Word ───────────────────────────────────────────── */}
      <HomeWord href={`${base}/faith`} />

      {/* ── Stewardship Snapshot (active rung + 50% fixed cap) ──── */}
      <section className="glass-card os-steward-strip">
        <div className="os-steward-strip-main">
          <span className="os-steward-eyebrow">
            Step {activeRung.step} of 6 · {activeRung.scripture}
          </span>
          <h3>{activeRung.title}</h3>
          <p>{activeRung.summary}</p>
        </div>
        <div className="os-steward-strip-metrics">
          <div>
            <span>Fixed costs</span>
            <strong style={{
              color: fixedGuardrail.fixedStatus === "over"
                ? "var(--os-neg)"
                : fixedGuardrail.fixedStatus === "watch"
                  ? "#f59e0b"
                  : "var(--os-pos)",
            }}>
              {fixedGuardrail.fixedPct}% <small>/ {plan.fixedCapPct}% cap</small>
            </strong>
          </div>
          <div>
            <span>Granary</span>
            <strong>{ladder.granaryMonthsCovered.toFixed(1)} <small>of {plan.granaryMonths} mo</small></strong>
          </div>
          <a href={`${base}/plan`} className="btn btn-outline os-steward-link">
            Open plan <i className="fas fa-arrow-right" />
          </a>
        </div>
      </section>

      {/* ── ③ Accounts ───────────────────────────────────────────── */}
      <div className="os-section-head">
        <h2>Accounts</h2>
        <a href={`${base}/finance`}>Manage</a>
      </div>
      <div className="os-accounts">
        {accounts.map((a) => (
          <div key={a.label} className="os-account">
            <span className="os-account-icon" style={{ color: a.tint }}><i className={`fas ${a.icon}`} /></span>
            <span className="os-account-label">{a.label}</span>
            <strong className={`os-amount${a.value < 0 ? " neg" : ""}`}>{a.value < 0 ? "−" : ""}{GHS(a.value)}</strong>
          </div>
        ))}
      </div>

      {/* ── ④ This period (unified cashFlow identity) ────────────── */}
      <div className="os-section-head">
        <h2>
          {period === "month" && now.toLocaleDateString("en-GH", { month: "long" })}
          {period === "year" && now.getFullYear()}
          {period === "all" && "All time"}
        </h2>
        <div className="os-segment">
          {PERIODS.map(({ key, label }) => (
            <a key={key} href={`${base}?period=${key}`} className={period === key ? "active" : undefined}>
              {label.replace("This ", "")}
            </a>
          ))}
        </div>
      </div>
      <div className="os-kpis">
        <div className="os-kpi">
          <span><i className="fas fa-arrow-down" style={{ color: "var(--os-pos)" }} />Income</span>
          <strong className="os-amount" style={{ color: "var(--os-pos)" }}>{GHS(periodFlow.income)}</strong>
          {totalEarnings > 0 && (
            <small className="os-kpi-note">{GHS(totalEarnings)} logged in earnings</small>
          )}
        </div>
        <div className="os-kpi">
          <span><i className="fas fa-arrow-up" style={{ color: "var(--os-neg)" }} />Spent</span>
          <strong className="os-amount">{GHS(periodFlow.spending)}</strong>
          <small className="os-kpi-note">Consumption only</small>
        </div>
        <div className="os-kpi">
          <span><i className="fas fa-piggy-bank" style={{ color: "var(--os-c2)" }} />Set aside</span>
          <strong className="os-amount" style={{ color: "var(--os-c2)" }}>{GHS(periodFlow.totalSetAside)}</strong>
          <small className="os-kpi-note">
            {periodFlow.savingsRatePct != null ? `${periodFlow.savingsRatePct}% of income` : "Saved + invested"}
          </small>
        </div>
        <div className="os-kpi">
          <span><i className="fas fa-scale-balanced" style={{ color: "var(--os-accent)" }} />Surplus</span>
          <strong className="os-amount" style={{ color: periodFlow.surplus >= 0 ? "var(--os-pos)" : "var(--os-neg)" }}>
            {SIGNED_GHS(periodFlow.surplus)}
          </strong>
          <small className="os-kpi-note">
            Net cash Δ {SIGNED_GHS(periodFlow.netLiquidChange)}
          </small>
        </div>
      </div>
      {flowNotes.length > 0 && (
        <p className="os-flow-footnote">
          <i className="fas fa-circle-info" /> Excluded from income &amp; spending: {flowNotes.join(" · ")}.
        </p>
      )}

      {/* ── ⑤ Charts ─────────────────────────────────────────────── */}
      <DashboardCharts
        cashFlowData={cashFlowData}
        portfolioData={portfolioData}
        weekData={weekData}
        weekSpent={weekSpent}
        weekDelta={weekDelta}
      />

      {/* ── ⑥ AI insights ────────────────────────────────────────── */}
      <SpendingInsights summary={spendingSummary} />

      {/* ── ⑦ Recent transactions ────────────────────────────────── */}
      <div className="os-section-head">
        <h2>Recent transactions</h2>
        <a href={`${base}/finance`}>See all</a>
      </div>
      {recentTxns.length === 0 ? (
        <p className="os-empty">No transactions yet.</p>
      ) : (
        <div className="os-list">
          {recentTxns.map(({ date, plain: t }, i) => {
            const cat = isSpending(t) && t.category ? CATEGORY_BY_ID[t.category] : undefined;
            const kindLabel = cat?.label ?? transactionKindLabel(t);
            const icon = t.transfer ? "fas fa-right-left" : t.type === "in" ? "fas fa-arrow-down" : cat?.icon ?? "fas fa-receipt";
            const tint = t.transfer ? "var(--os-muted)" : t.type === "in" ? "var(--os-pos)" : cat?.color ?? "var(--os-accent)";
            return (
              <div key={i} className="os-row">
                <span className="os-row-icon" style={{ color: tint, background: `color-mix(in srgb, ${tint} 14%, transparent)` }}>
                  <i className={icon} />
                </span>
                <div className="os-row-main">
                  <div className="os-row-title">{t.source || "—"}</div>
                  <div className="os-row-meta">
                    {kindLabel}
                    {" · "}
                    {new Date(`${date}T00:00:00`).toLocaleDateString("en-GH", { day: "numeric", month: "short" })}
                    {t.account ? ` · ${isPotKey(t.account) ? (potMetaById.get(t.account.slice(4))?.label ?? "Pot") : t.account.charAt(0).toUpperCase() + t.account.slice(1)}` : ""}
                  </div>
                </div>
                <span className={`os-row-amt ${t.transfer ? "muted" : t.type === "in" ? "pos" : "neg"}`}>
                  {t.transfer ? "" : t.type === "in" ? "+" : "−"}{GHS(t.amount)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* ── ⑧ Deeper detail ──────────────────────────────────────── */}
      <OverviewTabs
        portfolio={
          <div className="glass-card" style={{ padding: "1.5rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
              <h3 style={{ margin: 0, fontSize: "0.9rem" }}>
                <i className="fas fa-chart-pie" style={{ color: "#8b5cf6", marginRight: "0.5rem" }} />Portfolio
              </h3>
              <a href={`/gate/${slug}/dashboard/investments`} style={{ fontSize: "0.78rem", color: "var(--a-primary)", textDecoration: "none" }}>View all →</a>
            </div>
            <div style={{ marginBottom: "1rem" }}>
              <div style={{ fontSize: "1.6rem", fontWeight: 800, letterSpacing: "-0.02em", color: "var(--a-text)" }}>{GHS(portfolioTotal)}</div>
              <div style={{ fontSize: "0.78rem", color: "var(--a-muted)" }}>{assetCount} asset{assetCount !== 1 ? "s" : ""} across {Object.keys(portfolioByClass).length} class{Object.keys(portfolioByClass).length !== 1 ? "es" : ""}</div>
            </div>
            {Object.entries(portfolioByClass).map(([cls, { value, count }]) => (
              <div key={cls} style={{ marginBottom: "0.6rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.82rem", marginBottom: "0.25rem" }}>
                  <span style={{ color: CLASS_COLOR[cls] ?? "#6b7280", fontWeight: 600 }}>{CLASS_LABEL[cls] ?? cls}</span>
                  <span style={{ color: "var(--a-muted)" }}>{count} · {GHS(value)}</span>
                </div>
                <div style={{ height: 5, borderRadius: 3, background: "var(--a-border)" }}>
                  <div style={{ height: "100%", borderRadius: 3, background: CLASS_COLOR[cls] ?? "#6b7280", width: portfolioTotal > 0 ? `${(value / portfolioTotal) * 100}%` : "0%" }} />
                </div>
              </div>
            ))}
            {Object.keys(portfolioByClass).length === 0 && (
              <p style={{ color: "var(--a-muted)", fontSize: "0.875rem" }}>No investments yet.</p>
            )}
          </div>
        }
        debts={
          <div className="glass-card" style={{ padding: "1.5rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.25rem" }}>
              <h3 style={{ margin: 0, fontSize: "0.9rem" }}>
                <i className="fas fa-hand-holding-dollar" style={{ color: "var(--os-neg)", marginRight: "0.5rem" }} />Debts &amp; Payback
              </h3>
              <a href={`/gate/${slug}/dashboard/debts`} style={{ fontSize: "0.78rem", color: "var(--a-primary)", textDecoration: "none" }}>View all →</a>
            </div>
            {debtItems.length === 0 ? (
              <p style={{ color: "var(--a-muted)", fontSize: "0.875rem" }}>No active debts.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                {debtItems.map((d) => (
                  <div key={d.id} style={{ padding: "0.6rem 0", borderBottom: "1px solid var(--a-border)" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.35rem" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                        <span style={{ fontSize: "0.85rem", fontWeight: 600 }}>{d.label}</span>
                        <span className={d.direction === "owe" ? "badge-out" : "badge-in"}>
                          {d.direction === "owe" ? "OWE" : "LENT"}
                        </span>
                        {d.isOverdue && (
                          <span style={{ fontSize: "0.68rem", color: "var(--os-neg)", background: "rgba(239,68,68,0.1)", padding: "0.1rem 0.4rem", borderRadius: 100, fontWeight: 700 }}>OVERDUE</span>
                        )}
                      </div>
                      <span style={{ fontSize: "0.78rem", color: "var(--a-muted)" }}>{d.counterparty}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <div className="progress-bar-wrap" style={{ flex: 1 }}>
                        <div className="progress-bar-fill" style={{ width: `${d.pct}%`, background: d.direction === "owe" ? "var(--os-neg)" : "var(--os-pos)" }} />
                      </div>
                      <span style={{ fontSize: "0.78rem", color: "var(--a-muted)", whiteSpace: "nowrap" }}>
                        {GHS(d.paidAmt)} / {GHS(d.totalAmt)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div style={{ marginTop: "1rem", paddingTop: "0.75rem", borderTop: "1px solid var(--a-border)", display: "flex", justifyContent: "space-between", fontSize: "0.78rem", color: "var(--a-muted)" }}>
              <span>{debtItems.length} active debt{debtItems.length !== 1 ? "s" : ""} · Lent {GHS(totalLent)} · Owed {GHS(totalOwed)}</span>
              <span style={{ fontWeight: 600, color: netDebts >= 0 ? "var(--os-pos)" : "var(--os-neg)" }}>
                Net: {SIGNED_GHS(netDebts)}
              </span>
            </div>
          </div>
        }
        productivity={
          <div className="glass-card" style={{ padding: "1.5rem" }}>
            <h3 style={{ margin: "0 0 1.25rem", fontSize: "0.9rem" }}>
              <i className="fas fa-gauge-high" style={{ color: "#f59e0b", marginRight: "0.5rem" }} />Productivity
            </h3>

            {/* Tasks */}
            <div style={{ marginBottom: "1.25rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
                <span className="card-section-label" style={{ marginBottom: 0 }}>Today&apos;s Tasks</span>
                <a href={`/gate/${slug}/dashboard/planner`} style={{ fontSize: "0.78rem", color: "var(--a-primary)", textDecoration: "none" }}>Open →</a>
              </div>
              {tasksTotal === 0 ? (
                <p style={{ fontSize: "0.875rem", color: "var(--a-muted)" }}>No tasks planned today.</p>
              ) : (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", marginBottom: "0.4rem" }}>
                    <span style={{ fontWeight: 600 }}>{tasksDone} of {tasksTotal} done</span>
                    <span style={{ color: taskPct === 100 ? "var(--os-pos)" : "var(--a-muted)", fontWeight: 600 }}>{taskPct}%</span>
                  </div>
                  <div style={{ height: 8, borderRadius: 4, background: "var(--a-border)" }}>
                    <div style={{ height: "100%", borderRadius: 4, background: taskPct === 100 ? "var(--os-pos)" : "var(--a-primary)", width: `${taskPct}%`, transition: "width 0.4s ease" }} />
                  </div>
                </>
              )}
            </div>

            {/* Journal */}
            <div style={{ marginBottom: "1.25rem", paddingTop: "1rem", borderTop: "1px solid var(--a-border)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem" }}>
                <span className="card-section-label" style={{ marginBottom: 0 }}>Journal</span>
                <a href={`/gate/${slug}/dashboard/journal`} style={{ fontSize: "0.78rem", color: "var(--a-primary)", textDecoration: "none" }}>Open →</a>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                <span style={{ fontSize: "1.4rem" }}>{streak > 2 ? "🔥" : "📓"}</span>
                <div>
                  <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                    {streak > 0 ? `${streak}-day streak` : "No streak"}
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "var(--a-muted)" }}>
                    {journalDates.size} entries · last: {lastEntryTitle}
                  </div>
                </div>
              </div>
            </div>

            {/* Top earnings */}
            {topEarnings.length > 0 && (
              <div style={{ paddingTop: "1rem", borderTop: "1px solid var(--a-border)" }}>
                <div className="card-section-label" style={{ marginBottom: "0.6rem" }}>Top Income Sources</div>
                {topEarnings.map(([src, amt]) => (
                  <div key={src} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.85rem", marginBottom: "0.35rem" }}>
                    <span style={{ color: "var(--a-text)" }}>{src}</span>
                    <span style={{ fontWeight: 600, color: "var(--os-pos)" }}>{GHS(amt)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        }
        accountInfo={
          <div className="glass-card admin-info-panel">
            <h3 style={{ marginBottom: "1.25rem" }}>
              <i className="fas fa-circle-info" style={{ color: "var(--a-primary)", marginRight: "0.5rem" }} />Account
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.9rem" }}>
              {[
                { label: "Signed in as", val: user?.email ?? "—", color: undefined },
                { label: "Transactions", val: `${txnRows.length} records`, color: undefined },
                { label: "Active debts", val: `${debtItems.length} open`, color: debtItems.length > 0 ? "var(--os-neg)" : "var(--os-pos)" },
                { label: "Vault items", val: `${vaultCount} item${vaultCount !== 1 ? "s" : ""}`, color: undefined },
                { label: "Journal streak", val: streak > 0 ? `🔥 ${streak} day${streak > 1 ? "s" : ""}` : "No entry today", color: streak > 0 ? "#f59e0b" : undefined },
                { label: "Auth", val: "✓ Verified", color: "var(--os-pos)" },
              ].map(({ label, val, color }) => (
                <div key={label} className="admin-info-row">
                  <span className="admin-info-label">{label}</span>
                  <span className="admin-info-val" style={color ? { color } : undefined}>{val}</span>
                </div>
              ))}
            </div>
          </div>
        }
      />
    </div>
  );
}
