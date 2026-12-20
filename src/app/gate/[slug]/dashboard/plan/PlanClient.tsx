"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid,
} from "recharts";
import { localList, create as dbCreate } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import { parseRows } from "@/lib/data/rows";
import { cashFlow } from "@/lib/money";
import { loadPots, moveSavings, type Pot } from "@/lib/pots";
import { getFxRates, toGhs } from "@/lib/fx";
import { adjustAccountBalance } from "@/lib/supabase/utils";
import { useSaveFlash } from "@/lib/useSaveFlash";
import {
  DEFAULT_STEWARDSHIP_PLAN,
  calculatePaydaySplit,
  evaluateFixedCostGuardrail,
  evaluateFinancialLadder,
  projectWealthTrajectory,
  coolingOffRule,
  calculateRentSinkingFund,
  type StewardshipPlan,
  type CoolingOffItem,
  type CountTheCostDecision,
  type CountTheCostChecks,
} from "@/lib/stewardship";
import {
  loadStewardshipData,
  saveStewardshipPlan,
  addCoolingOffItem,
  updateCoolingOffItem,
  removeStewardshipRecord,
  addDecisionRecord,
  updateDecisionRecord,
} from "@/lib/stewardshipStore";
import type {
  TransactionRow, TransactionPlain, DebtRow, DebtPlain,
  InvestmentRow, InvestmentPlain, CoreAccount,
} from "@/lib/types/finance";

type PlanTab = "payday" | "ladder" | "forecast" | "guardrails";

const GHS = (n: number) =>
  `₵${Math.abs(n).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const GHS0 = (n: number) =>
  `₵${Math.round(Math.abs(n)).toLocaleString("en-GH")}`;

const localToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const EMPTY_CHECKS: CountTheCostChecks = {
  countedFullCost: false,
  within50PctFixed: false,
  zeroCosign: false,
  separateFromGranary: false,
  twoCounselorsConsulted: false,
  alignedWithStewardship: false,
};

const CHECK_LABELS: { key: keyof CountTheCostChecks; label: string; ref: string }[] = [
  { key: "countedFullCost", label: "Counted full upfront + ongoing maintenance cost", ref: "Luke 14:28–30" },
  { key: "within50PctFixed", label: "Keeps total fixed obligations ≤ 50% of baseline income", ref: "Proverbs 21:20" },
  { key: "zeroCosign", label: "Zero co-signing or acting as surety for another's debt", ref: "Proverbs 22:26–27" },
  { key: "separateFromGranary", label: "Does not touch Granary rations or long-term Seed capital", ref: "Genesis 47:23–24" },
  { key: "twoCounselorsConsulted", label: "Stress-tested with two experienced, independent counselors", ref: "Proverbs 15:22" },
  { key: "alignedWithStewardship", label: "Clean ethics, honest terms, and aligned with long-term calling", ref: "Proverbs 11:1" },
];

export default function PlanClient() {
  const [tab, setTab] = useState<PlanTab>("payday");
  const [loading, setLoading] = useState(true);

  const [planId, setPlanId] = useState<string | null>(null);
  const [plan, setPlan] = useState<StewardshipPlan>({ ...DEFAULT_STEWARDSHIP_PLAN });
  const [coolingOff, setCoolingOff] = useState<CoolingOffItem[]>([]);
  const [decisions, setDecisions] = useState<CountTheCostDecision[]>([]);
  const [showConfig, setShowConfig] = useState(false);
  const planFlash = useSaveFlash();

  // Live financial snapshot
  const [monthTxns, setMonthTxns] = useState<{ date: string; plain: TransactionPlain }[]>([]);
  const [pots, setPots] = useState<Pot[]>([]);
  const [consumerDebt, setConsumerDebt] = useState(0);
  const [portfolioTotal, setPortfolioTotal] = useState(0);

  // Payday allocator state
  const [paydayAmount, setPaydayAmount] = useState("4000");
  const [paydayAccount, setPaydayAccount] = useState<CoreAccount>("bank");
  const [routeBusy, setRouteBusy] = useState(false);
  const [routeNotice, setRouteNotice] = useState("");
  const [routeError, setRouteError] = useState("");

  // Projection interactive sliders
  const [simYear1, setSimYear1] = useState(4000);
  const [simYear2, setSimYear2] = useState(6500);
  const [simYield, setSimYield] = useState(12);
  const [simGranaryMonths, setSimGranaryMonths] = useState(6);
  const [simDebt, setSimDebt] = useState(1200);
  const [simSeeded, setSimSeeded] = useState(false);

  // Cooling-off form
  const [coolTitle, setCoolTitle] = useState("");
  const [coolAmount, setCoolAmount] = useState("");
  const [coolNote, setCoolNote] = useState("");

  // Count-the-Cost decision form
  const [decTitle, setDecTitle] = useState("");
  const [decAmount, setDecAmount] = useState("");
  const [decRecurring, setDecRecurring] = useState("");
  const [decC1, setDecC1] = useState("");
  const [decC2, setDecC2] = useState("");
  const [decChecks, setDecChecks] = useState<CountTheCostChecks>({ ...EMPTY_CHECKS });

  const load = useCallback(async () => {
    setLoading(true);
    await Promise.all([
      ensurePulled("budgets"),
      ensurePulled("transactions"),
      ensurePulled("debts"),
      ensurePulled("investments"),
      ensurePulled("pots"),
      ensurePulled("account_balances"),
      ensurePulled("savings_transfers"),
    ]);

    const [steward, txnRows, debtRows, invRows, potsList, fx] = await Promise.all([
      loadStewardshipData(),
      localList<TransactionRow>("transactions"),
      localList<DebtRow>("debts"),
      localList<InvestmentRow>("investments"),
      loadPots(),
      getFxRates(),
    ]);

    setPlanId(steward.planId);
    setPlan(steward.plan);
    setCoolingOff(steward.coolingOff);
    setDecisions(steward.decisions);

    const now = new Date();
    const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const parsedTxns = parseRows<TransactionRow, TransactionPlain>(txnRows)
      .map(({ row, plain }) => ({ date: row.date, plain }))
      .filter(({ date }) => date.startsWith(monthPrefix));
    setMonthTxns(parsedTxns);
    setPots(potsList.filter((p) => !p.archived));

    let owed = 0;
    for (const { row, plain } of parseRows<DebtRow, DebtPlain>(debtRows)) {
      if (row.is_closed) continue;
      if (plain.direction === "owe") {
        owed += Math.max(0, (Number(plain.total_amount) || 0) - (Number(plain.paid_amount) || 0));
      }
    }
    setConsumerDebt(Math.round(owed * 100) / 100);

    let portfolio = 0;
    for (const { plain } of parseRows<InvestmentRow, InvestmentPlain>(invRows)) {
      const native = (Number(plain.current_price) || 0) * (Number(plain.shares_held) || 0);
      portfolio += toGhs(native, plain.currency, fx);
    }
    setPortfolioTotal(Math.round(portfolio * 100) / 100);

    if (!simSeeded) {
      setPaydayAmount(String(steward.plan.baselineIncome));
      setSimYear1(steward.plan.baselineIncome);
      setSimYear2(steward.plan.futureIncome);
      setSimYield(steward.plan.annualYieldPct);
      setSimGranaryMonths(steward.plan.granaryMonths);
      setSimDebt(owed > 0 ? Math.round(owed) : 0);
      setSimSeeded(true);
    }

    setLoading(false);
  }, [simSeeded]);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh(["budgets", "transactions", "debts", "investments", "pots", "account_balances"], load);

  const monthFlow = useMemo(() => cashFlow(monthTxns), [monthTxns]);

  const granaryBalance = useMemo(
    () => pots.filter((p) => (p.role ?? "granary") === "granary").reduce((s, p) => s + p.balance, 0),
    [pots]
  );
  const sinkingBalance = useMemo(
    () => pots.filter((p) => p.role === "sinking").reduce((s, p) => s + p.balance, 0),
    [pots]
  );
  const seedPotBalance = useMemo(
    () => pots.filter((p) => p.role === "seed").reduce((s, p) => s + p.balance, 0),
    [pots]
  );

  const paydaySplit = useMemo(
    () => calculatePaydaySplit(Number(paydayAmount) || 0, plan),
    [paydayAmount, plan]
  );

  const refIncome = monthFlow.income > 0 ? monthFlow.income : plan.baselineIncome;
  const guardrail = useMemo(
    () => evaluateFixedCostGuardrail(monthTxns, refIncome, plan),
    [monthTxns, refIncome, plan]
  );

  const ladder = useMemo(
    () => evaluateFinancialLadder({
      monthlyLivingCost: Math.round(plan.baselineIncome * (plan.livingCeilingPct / 100)),
      consumerDebt,
      granaryBalance,
      sinkingBalance,
      seedCapital: portfolioTotal + seedPotBalance,
      monthlyIncome: monthFlow.income,
      monthlySetAside: monthFlow.totalSetAside,
      monthlyGiving: guardrail.givingSpent,
      plan,
    }),
    [plan, consumerDebt, granaryBalance, sinkingBalance, portfolioTotal, seedPotBalance, monthFlow, guardrail.givingSpent]
  );

  const projection = useMemo(
    () => projectWealthTrajectory({
      startYear: plan.startYear,
      years: plan.projectionYears,
      year1Income: simYear1,
      year2PlusIncome: simYear2,
      initialGranary: granaryBalance,
      initialSeed: portfolioTotal + seedPotBalance,
      initialDebt: simDebt,
      annualYieldPct: simYield,
      granaryTargetMonths: simGranaryMonths,
      plan,
    }),
    [plan, simYear1, simYear2, granaryBalance, portfolioTotal, seedPotBalance, simDebt, simYield, simGranaryMonths]
  );

  const rentCalc = useMemo(
    () => calculateRentSinkingFund(plan.rentAnnual, plan.rentRenewalYears, plan.rentMonthsUntilDue, sinkingBalance),
    [plan.rentAnnual, plan.rentRenewalYears, plan.rentMonthsUntilDue, sinkingBalance]
  );

  const coolingPreview = useMemo(
    () => coolingOffRule(Number(coolAmount) || 0, plan.baselineIncome),
    [coolAmount, plan.baselineIncome]
  );

  async function handleSavePlan(e: React.FormEvent) {
    e.preventDefault();
    const id = await saveStewardshipPlan(planId, plan);
    setPlanId(id);
    planFlash.flash();
    setShowConfig(false);
  }

  async function handleQuickLogGiving() {
    if (paydaySplit.giving <= 0) return;
    setRouteBusy(true);
    setRouteError("");
    setRouteNotice("");
    try {
      const plain: TransactionPlain = {
        type: "out",
        source: "Planned Giving & Margin (10%)",
        amount: paydaySplit.giving,
        account: paydayAccount,
        kind: "expense",
        category: "giving",
        note: `Payday split on ${GHS(paydaySplit.grossAmount)}`,
      };
      await dbCreate("transactions", {
        date: localToday(),
        encrypted_data: JSON.stringify(plain),
      });
      await adjustAccountBalance(paydayAccount, -paydaySplit.giving);
      setRouteNotice(`Logged ${GHS(paydaySplit.giving)} to Giving & Tithe from ${paydayAccount.toUpperCase()}.`);
      await load();
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : "Could not log giving.");
    } finally {
      setRouteBusy(false);
    }
  }

  async function handleQuickRouteGranary() {
    if (paydaySplit.granaryAndSeed <= 0) return;
    const targetPot =
      pots.find((p) => (p.role ?? "granary") === "granary") ??
      pots.find((p) => p.role === "seed") ??
      pots[0];
    if (!targetPot) {
      setRouteError("Create a Granary or Seed pot in Wallet first to route savings with one tap.");
      return;
    }
    setRouteBusy(true);
    setRouteError("");
    setRouteNotice("");
    try {
      await moveSavings({
        pot: targetPot,
        direction: "in",
        account: paydayAccount,
        amount: paydaySplit.granaryAndSeed,
        date: localToday(),
      });
      setRouteNotice(`Moved ${GHS(paydaySplit.granaryAndSeed)} into "${targetPot.label}".`);
      await load();
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : "Could not move savings.");
    } finally {
      setRouteBusy(false);
    }
  }

  async function handleAddCoolingOff(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(coolAmount);
    if (!coolTitle.trim() || !(amt > 0)) return;
    const now = new Date();
    const res = coolingOffRule(amt, plan.baselineIncome, now);
    const rule: "48h" | "7d" = res.rule === "7d" ? "7d" : "48h";
    const unlockAt = res.unlockAtIso ?? new Date(now.getTime() + 48 * 3600 * 1000).toISOString();
    await addCoolingOffItem({
      title: coolTitle.trim(),
      amount: amt,
      rule,
      createdAt: now.toISOString(),
      unlockAt,
      status: "waiting",
      note: coolNote.trim() || undefined,
    });
    setCoolTitle("");
    setCoolAmount("");
    setCoolNote("");
    await load();
  }

  async function handleCoolingStatus(item: CoolingOffItem, status: CoolingOffItem["status"]) {
    await updateCoolingOffItem({ ...item, status });
    await load();
  }

  async function handleAddDecision(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(decAmount);
    if (!decTitle.trim() || !(amt > 0)) return;
    await addDecisionRecord({
      title: decTitle.trim(),
      amount: amt,
      recurringMonthly: Number(decRecurring) || undefined,
      counselors: [decC1.trim(), decC2.trim()],
      checks: decChecks,
      status: "reviewing",
      createdAt: new Date().toISOString(),
    });
    setDecTitle("");
    setDecAmount("");
    setDecRecurring("");
    setDecC1("");
    setDecC2("");
    setDecChecks({ ...EMPTY_CHECKS });
    await load();
  }

  async function handleToggleDecisionCheck(d: CountTheCostDecision, key: keyof CountTheCostChecks) {
    await updateDecisionRecord({
      ...d,
      checks: { ...d.checks, [key]: !d.checks[key] },
    });
    await load();
  }

  async function handleDecisionStatus(d: CountTheCostDecision, status: CountTheCostDecision["status"]) {
    await updateDecisionRecord({ ...d, status });
    await load();
  }

  const skippedSavingsTotal = coolingOff
    .filter((i) => i.status === "skipped")
    .reduce((sum, i) => sum + i.amount, 0);

  return (
    <div className="admin-page os-plan-page">
      <div className="admin-page-header">
        <div className="os-plan-head">
          <div>
            <h1 className="lg-large-title">Budget &amp; Plan</h1>
            <p className="admin-page-sub">
              10/20/70 stewardship split, Season-of-Plenty 60/10/30 raise rule, 6-step financial ladder, and decision guardrails.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => setShowConfig((v) => !v)}
          >
            <i className={`fas fa-${showConfig ? "xmark" : "sliders"}`} style={{ marginRight: "0.4rem" }} />
            {showConfig ? "Close rulebook" : "Edit rulebook"}
          </button>
        </div>
      </div>

      {/* ── Editable Stewardship Rulebook Drawer ────────────────── */}
      {showConfig && (
        <form className="glass-card os-plan-config" onSubmit={handleSavePlan}>
          <div className="os-chart-head">
            <div>
              <h3 className="os-chart-title">Personal Financial Rulebook</h3>
              <p className="os-chart-sub">Synced across devices. Ratios apply to after-tax net income.</p>
            </div>
          </div>
          <div className="os-plan-config-grid">
            <label>
              <span>Baseline monthly income (₵)</span>
              <input
                type="number" className="form-control" min="100" step="50"
                value={plan.baselineIncome}
                onChange={(e) => setPlan((p) => ({ ...p, baselineIncome: Number(e.target.value) || 0 }))}
              />
            </label>
            <label>
              <span>Next-stage / raise income (₵)</span>
              <input
                type="number" className="form-control" min="100" step="50"
                value={plan.futureIncome}
                onChange={(e) => setPlan((p) => ({ ...p, futureIncome: Number(e.target.value) || 0 }))}
              />
            </label>
            <label>
              <span>Baseline Giving (%)</span>
              <input
                type="number" className="form-control" min="0" max="50"
                value={plan.givingPct}
                onChange={(e) => {
                  const givingPct = Number(e.target.value) || 0;
                  setPlan((p) => ({ ...p, givingPct, livingCeilingPct: Math.max(0, 100 - givingPct - p.savingsPct) }));
                }}
              />
            </label>
            <label>
              <span>Baseline Granary &amp; Seed (%)</span>
              <input
                type="number" className="form-control" min="0" max="80"
                value={plan.savingsPct}
                onChange={(e) => {
                  const savingsPct = Number(e.target.value) || 0;
                  setPlan((p) => ({ ...p, savingsPct, livingCeilingPct: Math.max(0, 100 - p.givingPct - savingsPct) }));
                }}
              />
            </label>
            <label>
              <span>Fixed-cost ceiling (%)</span>
              <input
                type="number" className="form-control" min="20" max="70"
                value={plan.fixedCapPct}
                onChange={(e) => setPlan((p) => ({ ...p, fixedCapPct: Number(e.target.value) || 50 }))}
              />
            </label>
            <label>
              <span>Raise rule → Seed (%)</span>
              <input
                type="number" className="form-control" min="0" max="90"
                value={plan.raiseSeedPct}
                onChange={(e) => {
                  const raiseSeedPct = Number(e.target.value) || 0;
                  setPlan((p) => ({
                    ...p,
                    raiseSeedPct,
                    raiseLifestylePct: Math.max(0, 100 - raiseSeedPct - p.raiseGivingPct),
                  }));
                }}
              />
            </label>
            <label>
              <span>Full Granary target (months)</span>
              <input
                type="number" className="form-control" min="3" max="12"
                value={plan.granaryMonths}
                onChange={(e) => setPlan((p) => ({ ...p, granaryMonths: Number(e.target.value) || 6 }))}
              />
            </label>
            <label>
              <span>Expected annual yield (%)</span>
              <input
                type="number" className="form-control" min="0" max="35" step="0.5"
                value={plan.annualYieldPct}
                onChange={(e) => setPlan((p) => ({ ...p, annualYieldPct: Number(e.target.value) || 0 }))}
              />
            </label>
            <label>
              <span>Business/side tax reserve (%)</span>
              <input
                type="number" className="form-control" min="0" max="40" step="1"
                value={plan.taxReservePct}
                onChange={(e) => setPlan((p) => ({ ...p, taxReservePct: Number(e.target.value) || 0 }))}
              />
            </label>
            <label>
              <span>Annual rent (₵, for sinking fund)</span>
              <input
                type="number" className="form-control" min="0" step="100"
                value={plan.rentAnnual}
                onChange={(e) => setPlan((p) => ({ ...p, rentAnnual: Number(e.target.value) || 0 }))}
              />
            </label>
            <label>
              <span>Rent renewal term (years)</span>
              <select
                className="form-control"
                value={plan.rentRenewalYears}
                onChange={(e) => setPlan((p) => ({ ...p, rentRenewalYears: Number(e.target.value) || 1 }))}
              >
                <option value={1}>1 year advance</option>
                <option value={2}>2 years advance</option>
              </select>
            </label>
            <label>
              <span>Months until rent due</span>
              <input
                type="number" className="form-control" min="1" max="24"
                value={plan.rentMonthsUntilDue}
                onChange={(e) => setPlan((p) => ({ ...p, rentMonthsUntilDue: Number(e.target.value) || 12 }))}
              />
            </label>
          </div>
          <label className="os-plan-check-inline">
            <input
              type="checkbox"
              checked={plan.highCostDebtFirst}
              onChange={(e) => setPlan((p) => ({ ...p, highCostDebtFirst: e.target.checked }))}
            />
            <span>Smart Exception: Clear small high-cost mobile loans (e.g. MTN) before finishing Step 1 Starter Buffer</span>
          </label>
          <div style={{ display: "flex", gap: "0.65rem", marginTop: "1rem" }}>
            <button type="submit" className="btn btn-primary">
              {planFlash.saved ? "Saved" : "Save rulebook"}
            </button>
            <button type="button" className="btn btn-outline" onClick={() => setShowConfig(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* ── Section Switcher ─────────────────────────────────────── */}
      <div className="os-segment os-plan-tabs" role="tablist">
        {([
          { id: "payday", label: "Payday 10/20/70" },
          { id: "ladder", label: "6-Step Ladder" },
          { id: "forecast", label: "2027–2032 Forecast" },
          { id: "guardrails", label: "Guardrails" },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? "active" : ""}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="skeleton sk-card" style={{ minHeight: 220 }} />
      ) : (
        <>
          {/* ════════════════════════════════════════════════════════
              TAB 1: PAYDAY ROUTER + 50% FIXED-COST CEILING
              ════════════════════════════════════════════════════════ */}
          {tab === "payday" && (
            <div className="os-plan-stack">
              <section className="glass-card os-plan-card">
                <div className="os-chart-head">
                  <div>
                    <h3 className="os-chart-title">Payday Router</h3>
                    <p className="os-chart-sub">
                      Assign every cedi a job the day it lands. Income up to {GHS0(plan.baselineIncome)} uses {plan.givingPct}/{plan.savingsPct}/{plan.livingCeilingPct}; everything above uses the Season-of-Plenty {plan.raiseSeedPct}/{plan.raiseGivingPct}/{plan.raiseLifestylePct} rule.
                    </p>
                  </div>
                </div>

                <div className="os-payday-input-row">
                  <div className="os-payday-field">
                    <label htmlFor="payday-amt">Incoming amount (₵)</label>
                    <input
                      id="payday-amt"
                      type="number"
                      className="form-control"
                      min="0"
                      step="50"
                      value={paydayAmount}
                      onChange={(e) => setPaydayAmount(e.target.value)}
                    />
                  </div>
                  <div className="os-payday-field">
                    <label htmlFor="payday-acct">Landing account</label>
                    <select
                      id="payday-acct"
                      className="form-control"
                      value={paydayAccount}
                      onChange={(e) => setPaydayAccount(e.target.value as CoreAccount)}
                    >
                      <option value="bank">Bank</option>
                      <option value="momo">MoMo</option>
                      <option value="cash">Cash</option>
                    </select>
                  </div>
                  <div className="os-payday-presets">
                    <button type="button" className="btn btn-outline" onClick={() => setPaydayAmount(String(plan.baselineIncome))}>
                      Baseline {GHS0(plan.baselineIncome)}
                    </button>
                    <button type="button" className="btn btn-outline" onClick={() => setPaydayAmount(String(plan.futureIncome))}>
                      Raise {GHS0(plan.futureIncome)}
                    </button>
                    {monthFlow.income > 0 && (
                      <button type="button" className="btn btn-outline" onClick={() => setPaydayAmount(String(Math.round(monthFlow.income)))}>
                        This mo {GHS0(monthFlow.income)}
                      </button>
                    )}
                  </div>
                </div>

                {paydaySplit.isSeasonOfPlenty && (
                  <p className="os-plenty-banner">
                    <i className="fas fa-seedling" />
                    <strong>Season-of-Plenty active:</strong> {GHS(paydaySplit.excessAmount)} above your {GHS0(plan.baselineIncome)} baseline is routed {plan.raiseSeedPct}% Seed / {plan.raiseGivingPct}% Giving / {plan.raiseLifestylePct}% max Lifestyle.
                  </p>
                )}

                {paydaySplit.taxReserve > 0 && (
                  <p className="os-flow-footnote" style={{ marginTop: "0.75rem" }}>
                    <i className="fas fa-landmark" /> Tax set-aside ({plan.taxReservePct}%): <strong>{GHS(paydaySplit.taxReserve)}</strong> carved out first → net distributable income: <strong>{GHS(paydaySplit.netAmount)}</strong>.
                  </p>
                )}

                <div className="os-split-grid">
                  <div className="os-split-box">
                    <span className="os-split-label">1. Giving &amp; Margin ({paydaySplit.givingPct}%)</span>
                    <strong className="os-amount" style={{ color: "var(--os-pos)" }}>{GHS(paydaySplit.giving)}</strong>
                    <small>Firstfruits + gleaning line (Prov 3:9 · Lev 19:9)</small>
                    <button
                      type="button"
                      className="btn btn-outline os-split-cta"
                      disabled={routeBusy || paydaySplit.giving <= 0}
                      onClick={handleQuickLogGiving}
                    >
                      <i className="fas fa-hand-holding-heart" /> Log giving now
                    </button>
                  </div>

                  <div className="os-split-box">
                    <span className="os-split-label">2. Granary &amp; Seed ({paydaySplit.savingsPct}%)</span>
                    <strong className="os-amount" style={{ color: "var(--os-accent)" }}>{GHS(paydaySplit.granaryAndSeed)}</strong>
                    <small>Rung {ladder.activeStep} priority (Gen 41:34 · Eccl 11:2)</small>
                    <button
                      type="button"
                      className="btn btn-primary os-split-cta"
                      disabled={routeBusy || paydaySplit.granaryAndSeed <= 0}
                      onClick={handleQuickRouteGranary}
                    >
                      <i className="fas fa-piggy-bank" /> Route to pot
                    </button>
                  </div>

                  <div className="os-split-box">
                    <span className="os-split-label">3. Living Ceiling ({paydaySplit.livingPct}% max)</span>
                    <strong className="os-amount">{GHS(paydaySplit.livingCeiling)}</strong>
                    <small>
                      Fixed ≤ {GHS(paydaySplit.fixedEssentialsMax)} ({plan.fixedCapPct}%) · Flexible ≤ {GHS(paydaySplit.flexibleLivingMax)}
                    </small>
                  </div>
                </div>

                {routeNotice && <p className="os-route-msg ok"><i className="fas fa-check-circle" /> {routeNotice}</p>}
                {routeError && <p className="os-route-msg err"><i className="fas fa-triangle-exclamation" /> {routeError}</p>}
              </section>

              {/* 50% Fixed-Cost Ceiling vs Live Ledger */}
              <section className="glass-card os-plan-card">
                <div className="os-chart-head">
                  <div>
                    <h3 className="os-chart-title">This Month vs. Guardrails</h3>
                    <p className="os-chart-sub">
                      Measured against {monthFlow.income > 0 ? `this month's earned income (${GHS0(refIncome)})` : `your baseline (${GHS0(refIncome)})`}. Only consumption spending counts.
                    </p>
                  </div>
                </div>

                <div className="os-guardrail-bars">
                  <div className="os-gbar-item">
                    <div className="os-gbar-top">
                      <span>Fixed Essentials (Housing, Food, Transport, Data, Health, Education)</span>
                      <strong className="os-amount">
                        {GHS(guardrail.fixedSpent)} / {GHS(guardrail.fixedCapAmount)} ({guardrail.fixedPct}%)
                      </strong>
                    </div>
                    <div className="budget-bar">
                      <div
                        className="budget-bar-fill"
                        style={{
                          width: `${Math.min(100, Math.round((guardrail.fixedPct / Math.max(1, plan.fixedCapPct)) * 100))}%`,
                          background: guardrail.fixedStatus === "over" ? "var(--os-neg)" : guardrail.fixedStatus === "watch" ? "#f59e0b" : "var(--os-pos)",
                        }}
                      />
                    </div>
                    <small>
                      {guardrail.fixedHeadroom >= 0
                        ? `${GHS(guardrail.fixedHeadroom)} below your ${plan.fixedCapPct}% fixed-cost ceiling.`
                        : `${GHS(Math.abs(guardrail.fixedHeadroom))} over your ${plan.fixedCapPct}% fixed-cost cap — trim fixed bills to keep autonomy.`}
                    </small>
                  </div>

                  <div className="os-gbar-item">
                    <div className="os-gbar-top">
                      <span>Total Living (Fixed + Flexible)</span>
                      <strong className="os-amount">
                        {GHS(guardrail.totalLivingSpent)} / {GHS(guardrail.livingCapAmount)} ({guardrail.livingPct}%)
                      </strong>
                    </div>
                    <div className="budget-bar">
                      <div
                        className="budget-bar-fill"
                        style={{
                          width: `${Math.min(100, Math.round((guardrail.livingPct / Math.max(1, plan.livingCeilingPct)) * 100))}%`,
                          background: guardrail.livingStatus === "over" ? "var(--os-neg)" : guardrail.livingStatus === "watch" ? "#f59e0b" : "var(--os-accent)",
                        }}
                      />
                    </div>
                    <small>
                      Flexible spending this month: {GHS(guardrail.flexibleSpent)} ({guardrail.flexiblePct}%) · Giving logged: {GHS(guardrail.givingSpent)} ({guardrail.givingPct}%).
                    </small>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* ════════════════════════════════════════════════════════
              TAB 2: 6-STEP FINANCIAL LADDER + DEBT SPRINT + RENT FUND
              ════════════════════════════════════════════════════════ */}
          {tab === "ladder" && (
            <div className="os-plan-stack">
              {ladder.debtSprint && (
                <section className="glass-card os-plan-card os-sprint-card">
                  <div className="os-chart-head">
                    <div>
                      <h3 className="os-chart-title">
                        <i className="fas fa-bolt" style={{ color: "#f59e0b", marginRight: "0.45rem" }} />
                        {ladder.debtSprint.recommendDebtFirst
                          ? "Smart Exception: Wipe Out Consumer Debt First"
                          : "Consumer Debt Clearance Plan"}
                      </h3>
                      <p className="os-chart-sub">
                        {GHS(ladder.debtSprint.debtAmount)} owed across active debts. Short-term mobile loan fees cost far more than savings yield — knock it out first, then lock out borrowing permanently.
                      </p>
                    </div>
                  </div>
                  <div className="os-sprint-grid">
                    <div className="os-split-box">
                      <span className="os-split-label">Option A · Standard Pace</span>
                      <strong className="os-amount">{GHS0(ladder.debtSprint.standardMonthly)} / mo</strong>
                      <small>Uses your 20% surplus only · cleared in ~{ladder.debtSprint.standardMonths} month{ladder.debtSprint.standardMonths === 1 ? "" : "s"}.</small>
                    </div>
                    <div className="os-split-box">
                      <span className="os-split-label">Option B · Sprint Pace</span>
                      <strong className="os-amount" style={{ color: "var(--os-pos)" }}>{GHS0(ladder.debtSprint.sprintMonthly)} / mo</strong>
                      <small>Trim {GHS0(ladder.debtSprint.sprintMonthly - ladder.debtSprint.standardMonthly)} from flexible spending · debt-free in ~{ladder.debtSprint.sprintWeeks} weeks.</small>
                    </div>
                  </div>
                </section>
              )}

              <section className="glass-card os-plan-card">
                <div className="os-chart-head">
                  <div>
                    <h3 className="os-chart-title">Prioritized Order of Operations</h3>
                    <p className="os-chart-sub">
                      Direct your entire 20% Granary &amp; Seed allocation down this ladder one rung at a time.
                    </p>
                  </div>
                </div>
                <div className="os-ladder-list">
                  {ladder.rungs.map((r) => (
                    <div key={r.step} className={`os-ladder-item status-${r.status}`}>
                      <div className="os-ladder-num" aria-hidden>
                        {r.status === "done" || r.status === "skipped" ? (
                          <i className="fas fa-check" />
                        ) : (
                          r.step
                        )}
                      </div>
                      <div className="os-ladder-body">
                        <div className="os-ladder-top">
                          <div>
                            <strong>{r.title}</strong>
                            <span className="os-ladder-ref">{r.scripture}</span>
                          </div>
                          <span className={`os-ladder-status st-${r.status}`}>
                            {r.status === "active" ? "Current focus" : r.status === "done" ? "Complete" : r.status === "skipped" ? "Debt-free" : "Next"}
                          </span>
                        </div>
                        <p className="os-ladder-sub">{r.subtitle}</p>
                        <div className="budget-bar" style={{ margin: "0.45rem 0" }}>
                          <div
                            className="budget-bar-fill"
                            style={{
                              width: `${r.progressPct}%`,
                              background: r.status === "done" || r.status === "skipped" ? "var(--os-pos)" : "var(--os-accent)",
                            }}
                          />
                        </div>
                        <small>{r.summary}</small>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Rent-Advance Sinking Fund Calculator */}
              <section className="glass-card os-plan-card">
                <div className="os-chart-head">
                  <div>
                    <h3 className="os-chart-title">Rent-Advance Sinking Fund</h3>
                    <p className="os-chart-sub">
                      Keep rent renewal in a dedicated Sinking Fund pot so a 1–2 year advance never raids your Granary.
                    </p>
                  </div>
                </div>
                <div className="os-rent-grid">
                  <div>
                    <span>Total needed ({plan.rentRenewalYears} yr)</span>
                    <strong className="os-amount">{GHS(rentCalc.totalNeeded)}</strong>
                  </div>
                  <div>
                    <span>In Sinking pots</span>
                    <strong className="os-amount" style={{ color: "var(--os-pos)" }}>{GHS(sinkingBalance)}</strong>
                  </div>
                  <div>
                    <span>Monthly set-aside ({plan.rentMonthsUntilDue} mo left)</span>
                    <strong className="os-amount" style={{ color: "var(--os-accent)" }}>{GHS(rentCalc.monthlySetAside)}/mo</strong>
                  </div>
                </div>
                <div className="budget-bar" style={{ marginTop: "0.75rem" }}>
                  <div className="budget-bar-fill" style={{ width: `${rentCalc.pctFunded}%`, background: "var(--os-pos)" }} />
                </div>
              </section>
            </div>
          )}

          {/* ════════════════════════════════════════════════════════
              TAB 3: 2027–2032 MULTI-YEAR COMPOUNDING FORECAST
              ════════════════════════════════════════════════════════ */}
          {tab === "forecast" && (
            <div className="os-plan-stack">
              <section className="glass-card os-plan-card">
                <div className="os-chart-head">
                  <div>
                    <h3 className="os-chart-title">Multi-Year Granary &amp; Seed Trajectory</h3>
                    <p className="os-chart-sub">
                      Compare saving a flat {plan.savingsPct}% against capturing raises with the Season-of-Plenty {plan.raiseSeedPct}/{plan.raiseGivingPct}/{plan.raiseLifestylePct} rule.
                    </p>
                  </div>
                </div>

                <div className="os-sim-sliders">
                  <label>
                    <span>Year 1 income ({plan.startYear}): <strong>{GHS0(simYear1)}/mo</strong></span>
                    <input type="range" min="1500" max="15000" step="250" value={simYear1} onChange={(e) => setSimYear1(Number(e.target.value))} />
                  </label>
                  <label>
                    <span>Year 2+ income ({plan.startYear + 1}+): <strong>{GHS0(simYear2)}/mo</strong></span>
                    <input type="range" min="2000" max="25000" step="250" value={simYear2} onChange={(e) => setSimYear2(Number(e.target.value))} />
                  </label>
                  <label>
                    <span>Annual yield (T-bills / MMF / Equities): <strong>{simYield}%</strong></span>
                    <input type="range" min="0" max="24" step="1" value={simYield} onChange={(e) => setSimYield(Number(e.target.value))} />
                  </label>
                  <label>
                    <span>Starting consumer debt: <strong>{GHS0(simDebt)}</strong></span>
                    <input type="range" min="0" max="15000" step="200" value={simDebt} onChange={(e) => setSimDebt(Number(e.target.value))} />
                  </label>
                </div>

                <div className="os-kpis" style={{ marginTop: "1rem" }}>
                  <div className="os-kpi">
                    <span>Standard {plan.savingsPct}% ({plan.startYear + plan.projectionYears - 1})</span>
                    <strong className="os-amount">{GHS0(projection.finalStandard)}</strong>
                  </div>
                  <div className="os-kpi">
                    <span>Season-of-Plenty ({plan.startYear + plan.projectionYears - 1})</span>
                    <strong className="os-amount" style={{ color: "var(--os-pos)" }}>{GHS0(projection.finalPlenty)}</strong>
                  </div>
                  <div className="os-kpi">
                    <span>Extra wealth captured</span>
                    <strong className="os-amount" style={{ color: "var(--os-accent)" }}>+{GHS0(projection.extraWealthTotal)}</strong>
                  </div>
                  <div className="os-kpi">
                    <span>Debt cleared</span>
                    <strong className="os-amount">
                      {simDebt <= 0 ? "Day 1" : projection.debtClearedMonth ? `Month ${projection.debtClearedMonth}` : "In progress"}
                    </strong>
                  </div>
                </div>

                <div style={{ width: "100%", height: 280, marginTop: "1rem" }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={projection.points} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--os-rule)" />
                      <XAxis dataKey="year" stroke="var(--os-muted)" fontSize={12} />
                      <YAxis
                        stroke="var(--os-muted)"
                        fontSize={12}
                        tickFormatter={(v) => `₵${Math.round(Number(v) / 1000)}k`}
                      />
                      <Tooltip
                        formatter={(value: number | string | Array<number | string> | undefined, name: string | undefined) => [
                          GHS0(Number(value) || 0),
                          name === "plentyBalance" ? "Season-of-Plenty" : "Standard 20%",
                        ]}
                        contentStyle={{
                          background: "var(--os-surface)",
                          border: "1px solid var(--os-rule)",
                          borderRadius: 12,
                          fontSize: "0.8rem",
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="plentyBalance"
                        stroke="#10b981"
                        fill="#10b981"
                        fillOpacity={0.18}
                        strokeWidth={2.5}
                      />
                      <Area
                        type="monotone"
                        dataKey="standardBalance"
                        stroke="#64748b"
                        fill="#64748b"
                        fillOpacity={0.08}
                        strokeWidth={2}
                        strokeDasharray="4 4"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                <div className="admin-table-wrap" style={{ marginTop: "1.25rem" }}>
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Year</th>
                        <th style={{ textAlign: "right" }}>Income / mo</th>
                        <th style={{ textAlign: "right" }}>Granary</th>
                        <th style={{ textAlign: "right" }}>Seed Capital</th>
                        <th style={{ textAlign: "right" }}>Standard 20%</th>
                        <th style={{ textAlign: "right" }}>Season-of-Plenty</th>
                      </tr>
                    </thead>
                    <tbody>
                      {projection.points.map((pt) => (
                        <tr key={pt.year}>
                          <td><strong>{pt.year}</strong></td>
                          <td style={{ textAlign: "right" }}>{GHS0(pt.monthlyIncome)}</td>
                          <td style={{ textAlign: "right" }}>{GHS0(pt.plentyGranary)}</td>
                          <td style={{ textAlign: "right", color: "var(--os-accent)", fontWeight: 600 }}>{GHS0(pt.plentySeed)}</td>
                          <td style={{ textAlign: "right", color: "var(--os-muted)" }}>{GHS0(pt.standardBalance)}</td>
                          <td style={{ textAlign: "right", color: "var(--os-pos)", fontWeight: 700 }}>{GHS0(pt.plentyBalance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* ════════════════════════════════════════════════════════
              TAB 4: COOLING-OFF QUEUE + COUNT-THE-COST CHECKLIST
              ════════════════════════════════════════════════════════ */}
          {tab === "guardrails" && (
            <div className="os-plan-stack">
              {/* Cooling-off queue */}
              <section className="glass-card os-plan-card">
                <div className="os-chart-head">
                  <div>
                    <h3 className="os-chart-title">Cooling-Off Queue (48h / 7d)</h3>
                    <p className="os-chart-sub">
                      Wait 48 hours on unplanned buys &gt;2% ({GHS0(plan.baselineIncome * 0.02)}) and 7 days on commitments &gt;10% ({GHS0(plan.baselineIncome * 0.10)}).
                      {skippedSavingsTotal > 0 && ` You have already saved ${GHS(skippedSavingsTotal)} by pausing.`}
                    </p>
                  </div>
                </div>

                <form className="os-cool-form" onSubmit={handleAddCoolingOff}>
                  <input
                    className="form-control"
                    placeholder="What are you tempted to buy?"
                    value={coolTitle}
                    onChange={(e) => setCoolTitle(e.target.value)}
                    required
                  />
                  <input
                    type="number"
                    className="form-control"
                    placeholder="Amount (₵)"
                    min="1"
                    step="1"
                    value={coolAmount}
                    onChange={(e) => setCoolAmount(e.target.value)}
                    required
                  />
                  <input
                    className="form-control"
                    placeholder="Why now? (optional)"
                    value={coolNote}
                    onChange={(e) => setCoolNote(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary">Park item</button>
                </form>

                {Number(coolAmount) > 0 && (
                  <p className="os-flow-footnote" style={{ marginTop: "0.5rem" }}>
                    <i className="fas fa-hourglass-half" /> {coolingPreview.reason}
                  </p>
                )}

                {coolingOff.length === 0 ? (
                  <p className="os-empty" style={{ marginTop: "0.9rem" }}>
                    Nothing waiting in the cooling-off queue. Park any unplanned purchase here before paying.
                  </p>
                ) : (
                  <div className="os-cool-list">
                    {coolingOff.map((item) => {
                      const msLeft = new Date(item.unlockAt).getTime() - Date.now();
                      const ready = msLeft <= 0;
                      const hrsLeft = Math.max(1, Math.ceil(msLeft / 3600000));
                      return (
                        <div key={item.id} className={`os-cool-row st-${item.status}`}>
                          <div className="os-cool-main">
                            <div className="os-cool-title">
                              <strong>{item.title}</strong>
                              <span className="os-amount">{GHS(item.amount)}</span>
                            </div>
                            <div className="os-cool-meta">
                              {item.rule === "7d" ? "7-day hold" : "48-hour hold"}
                              {" · "}
                              {item.status === "waiting"
                                ? ready ? "Wait complete — decide with a clear head" : `${hrsLeft}h remaining`
                                : item.status === "skipped" ? "Skipped & saved" : "Purchased"}
                              {item.note ? ` · ${item.note}` : ""}
                            </div>
                          </div>
                          <div className="os-cool-actions">
                            {item.status === "waiting" && (
                              <>
                                <button type="button" className="btn btn-outline" onClick={() => handleCoolingStatus(item, "skipped")}>
                                  Skip &amp; save
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-outline"
                                  disabled={!ready}
                                  title={ready ? "Mark purchased" : "Wait until the cooling-off window finishes"}
                                  onClick={() => handleCoolingStatus(item, "bought")}
                                >
                                  Buy
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              className="os-icon-del"
                              aria-label="Remove item"
                              onClick={async () => { await removeStewardshipRecord(item.id); await load(); }}
                            >
                              <i className="fas fa-trash-can" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Count-the-Cost & Two-Counselor Decision Gate */}
              <section className="glass-card os-plan-card">
                <div className="os-chart-head">
                  <div>
                    <h3 className="os-chart-title">Count-the-Cost &amp; Two-Counselor Gate</h3>
                    <p className="os-chart-sub">
                      Never sign a lease, partnership, or major outlay without stress-testing all six boundaries with two independent advisors.
                    </p>
                  </div>
                </div>

                <form className="os-dec-form" onSubmit={handleAddDecision}>
                  <div className="os-plan-config-grid">
                    <input className="form-control" placeholder="Major move (e.g. Pharmacy lease, Equipment)" value={decTitle} onChange={(e) => setDecTitle(e.target.value)} required />
                    <input type="number" className="form-control" placeholder="Total cost (₵)" min="1" value={decAmount} onChange={(e) => setDecAmount(e.target.value)} required />
                    <input type="number" className="form-control" placeholder="Monthly ongoing cost (₵, optional)" min="0" value={decRecurring} onChange={(e) => setDecRecurring(e.target.value)} />
                    <input className="form-control" placeholder="Independent Counselor #1" value={decC1} onChange={(e) => setDecC1(e.target.value)} />
                    <input className="form-control" placeholder="Independent Counselor #2" value={decC2} onChange={(e) => setDecC2(e.target.value)} />
                  </div>
                  <div className="os-dec-checks">
                    {CHECK_LABELS.map((c) => (
                      <label key={c.key} className="os-plan-check-inline">
                        <input
                          type="checkbox"
                          checked={decChecks[c.key]}
                          onChange={(e) => setDecChecks((prev) => ({ ...prev, [c.key]: e.target.checked }))}
                        />
                        <span>{c.label} <small>({c.ref})</small></span>
                      </label>
                    ))}
                  </div>
                  <button type="submit" className="btn btn-primary" style={{ marginTop: "0.85rem" }}>
                    Save decision worksheet
                  </button>
                </form>

                {decisions.length > 0 && (
                  <div className="os-dec-list">
                    {decisions.map((d) => {
                      const passedCount = CHECK_LABELS.filter((c) => d.checks[c.key]).length;
                      const allPassed = passedCount === CHECK_LABELS.length;
                      return (
                        <div key={d.id} className="os-dec-card">
                          <div className="os-dec-head">
                            <div>
                              <strong>{d.title}</strong>
                              <span className="os-amount" style={{ marginLeft: "0.6rem" }}>{GHS(d.amount)}</span>
                              {d.recurringMonthly ? <small> · {GHS(d.recurringMonthly)}/mo</small> : null}
                            </div>
                            <span className={`os-ladder-status st-${d.status === "approved" ? "done" : d.status === "declined" ? "skipped" : "active"}`}>
                              {passedCount}/{CHECK_LABELS.length} checks · {d.status}
                            </span>
                          </div>
                          {(d.counselors[0] || d.counselors[1]) && (
                            <p className="os-cool-meta" style={{ margin: "0.35rem 0 0.6rem" }}>
                              Counselors: {[d.counselors[0], d.counselors[1]].filter(Boolean).join(" & ")}
                            </p>
                          )}
                          <div className="os-dec-checks">
                            {CHECK_LABELS.map((c) => (
                              <label key={c.key} className="os-plan-check-inline">
                                <input
                                  type="checkbox"
                                  checked={d.checks[c.key]}
                                  onChange={() => handleToggleDecisionCheck(d, c.key)}
                                />
                                <span>{c.label}</span>
                              </label>
                            ))}
                          </div>
                          <div className="os-cool-actions" style={{ marginTop: "0.75rem" }}>
                            <button
                              type="button"
                              className="btn btn-outline"
                              disabled={!allPassed}
                              title={allPassed ? "Approve move" : "Complete all 6 checks before approving"}
                              onClick={() => handleDecisionStatus(d, "approved")}
                            >
                              Approve
                            </button>
                            <button type="button" className="btn btn-outline" onClick={() => handleDecisionStatus(d, "declined")}>
                              Walk away
                            </button>
                            <button
                              type="button"
                              className="os-icon-del"
                              aria-label="Delete decision"
                              onClick={async () => { await removeStewardshipRecord(d.id); await load(); }}
                            >
                              <i className="fas fa-trash-can" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Non-Negotiable Standing Boundaries */}
              <section className="glass-card os-plan-card">
                <h3 className="os-chart-title" style={{ marginBottom: "0.75rem" }}>Non-Negotiable Boundaries</h3>
                <ul className="os-boundaries-list">
                  <li><strong>Zero Co-Signing (Prov 6:1–5; 22:26–27):</strong> Never guarantee another person&apos;s loan. Gift only what you can lose permanently.</li>
                  <li><strong>Hard Wall Between Rations &amp; Seed (Gen 47:23–24):</strong> Emergency Granary stays liquid and boring; investment Seed stays compounding for 3–5+ years.</li>
                  <li><strong>Clean Hands &amp; Separation (Prov 11:1; Rom 13:7):</strong> Separate personal and business accounts, reserve taxes automatically as revenue arrives, pay people on time, and reject guaranteed quick-return pitches.</li>
                </ul>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}
