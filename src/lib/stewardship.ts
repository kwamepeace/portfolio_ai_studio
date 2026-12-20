import type { TransactionPlain } from "@/lib/types/finance";
import { isSpending } from "@/lib/money";
import { categoryOf } from "@/lib/budgets";
import { categoryBucket } from "@/lib/categories";

/**
 * Biblical Stewardship & Budgeting Engine.
 *
 * Pure, deterministic calculations for:
 *  - 10 / 20 / 70 baseline income allocation & Season-of-Plenty 60 / 10 / 30 raise rule
 *  - 50% fixed-cost ceiling & 70% living ceiling guardrails
 *  - 6-step Financial Ladder (with smart high-cost mobile debt exception)
 *  - Multi-year Granary vs. Seed compounding trajectory
 *  - Cooling-off purchase windows (48h > 2%, 7d > 10%)
 *  - Rent-advance sinking fund calculator
 *  - 4-cadence review checklists (Weekly / Monthly / Quarterly / Annual)
 */

export interface StewardshipPlan {
  /** Conservative monthly baseline income (GHS) — e.g. 4,000 in 2027. */
  baselineIncome: number;
  /** Next-stage monthly income (GHS) — e.g. 6,500 in 2028+. */
  futureIncome: number;
  /** Baseline giving & margin share (%). Default 10. */
  givingPct: number;
  /** Baseline Granary & Seed share (%). Default 20. */
  savingsPct: number;
  /** Hard cap on all household living costs (%). Default 70. */
  livingCeilingPct: number;
  /** Hard cap on fixed essentials (%). Default 50. */
  fixedCapPct: number;
  /** Share of income ABOVE baseline routed to Seed Capital (%). Default 60. */
  raiseSeedPct: number;
  /** Share of income ABOVE baseline routed to Giving & Margin (%). Default 10. */
  raiseGivingPct: number;
  /** Max share of income ABOVE baseline allowed for Lifestyle (%). Default 30. */
  raiseLifestylePct: number;
  /** Rung 1 starter buffer target in months of core essentials. Default 1. */
  starterMonths: number;
  /** Rung 3 full Granary target in months of living costs. Default 6 (3–6 typical). */
  granaryMonths: number;
  /** Conservative annual yield on liquid Granary / Seed reserves (%). Default 12. */
  annualYieldPct: number;
  /** Optional annual rent amount for sinking fund calculator (GHS). */
  rentAnnual: number;
  /** Years of rent advance required per renewal (1 or 2 typical in Ghana). */
  rentRenewalYears: number;
  /** Months remaining until the next rent renewal. */
  rentMonthsUntilDue: number;
  /** Optional business/side-income tax reserve rate (%). Default 0. */
  taxReservePct: number;
  /** Clear small high-cost mobile loans (e.g. MTN) before finishing Rung 1. */
  highCostDebtFirst: boolean;
  /** Starting year for multi-year projection. */
  startYear: number;
  /** Number of years to project (default 6: e.g. 2027–2032). */
  projectionYears: number;
}

export const DEFAULT_STEWARDSHIP_PLAN: StewardshipPlan = {
  baselineIncome: 4000,
  futureIncome: 6500,
  givingPct: 10,
  savingsPct: 20,
  livingCeilingPct: 70,
  fixedCapPct: 50,
  raiseSeedPct: 60,
  raiseGivingPct: 10,
  raiseLifestylePct: 30,
  starterMonths: 1,
  granaryMonths: 6,
  annualYieldPct: 12,
  rentAnnual: 6000,
  rentRenewalYears: 1,
  rentMonthsUntilDue: 12,
  taxReservePct: 0,
  highCostDebtFirst: true,
  startYear: 2027,
  projectionYears: 6,
};

export interface PaydaySplit {
  grossAmount: number;
  taxReserve: number;
  netAmount: number;
  baseAmount: number;
  excessAmount: number;
  isSeasonOfPlenty: boolean;
  giving: number;
  granaryAndSeed: number;
  livingCeiling: number;
  fixedEssentialsMax: number;
  flexibleLivingMax: number;
  givingPct: number;
  savingsPct: number;
  livingPct: number;
}

export interface FixedCostGuardrail {
  referenceIncome: number;
  fixedSpent: number;
  flexibleSpent: number;
  givingSpent: number;
  totalLivingSpent: number;
  fixedPct: number;
  flexiblePct: number;
  livingPct: number;
  givingPct: number;
  fixedCapAmount: number;
  livingCapAmount: number;
  fixedHeadroom: number;
  livingHeadroom: number;
  fixedStatus: "healthy" | "watch" | "over";
  livingStatus: "healthy" | "watch" | "over";
}

export interface LadderRung {
  step: number;
  title: string;
  subtitle: string;
  scripture: string;
  status: "done" | "active" | "upcoming" | "skipped";
  progressPct: number;
  current: number;
  target: number;
  summary: string;
}

export interface DebtSprintPlan {
  debtAmount: number;
  standardMonthly: number;
  standardMonths: number;
  sprintMonthly: number;
  sprintMonths: number;
  sprintWeeks: number;
  recommendDebtFirst: boolean;
}

export interface FinancialLadderStatus {
  activeStep: number;
  rungs: LadderRung[];
  debtSprint: DebtSprintPlan | null;
  starterTarget: number;
  granaryThreeMonthTarget: number;
  granaryFullTarget: number;
  granaryMonthsCovered: number;
}

export interface ProjectionYearPoint {
  year: number;
  monthlyIncome: number;
  standardBalance: number;
  plentyBalance: number;
  plentyGranary: number;
  plentySeed: number;
  extraWealth: number;
}

export interface ProjectionSummary {
  points: ProjectionYearPoint[];
  finalStandard: number;
  finalPlenty: number;
  extraWealthTotal: number;
  debtClearedMonth: number | null;
}

export interface CoolingOffRuleResult {
  rule: "none" | "48h" | "7d";
  hours: number;
  thresholdPct: number;
  unlockAtIso: string | null;
  reason: string;
}

export interface CoolingOffItem {
  id: string;
  title: string;
  amount: number;
  rule: "48h" | "7d";
  createdAt: string;
  unlockAt: string;
  status: "waiting" | "bought" | "skipped";
  note?: string;
}

export interface CountTheCostChecks {
  countedFullCost: boolean;
  within50PctFixed: boolean;
  zeroCosign: boolean;
  separateFromGranary: boolean;
  twoCounselorsConsulted: boolean;
  alignedWithStewardship: boolean;
}

export interface CountTheCostDecision {
  id: string;
  title: string;
  amount: number;
  recurringMonthly?: number;
  counselors: [string, string];
  checks: CountTheCostChecks;
  status: "reviewing" | "approved" | "declined";
  createdAt: string;
  note?: string;
}

export interface RentSinkingFundResult {
  totalNeeded: number;
  remaining: number;
  monthlySetAside: number;
  pctFunded: number;
}

export type ReviewCadence = "weekly" | "monthly" | "quarterly" | "annual";

export interface CadenceSpec {
  id: ReviewCadence;
  label: string;
  duration: string;
  tagline: string;
  checklist: string[];
}

export const REVIEW_CADENCES: CadenceSpec[] = [
  {
    id: "weekly",
    label: "Weekly",
    duration: "10 min",
    tagline: "Catch cash-flow drift before it compounds.",
    checklist: [
      "Log and categorize every transaction across MoMo, Bank, and Cash",
      "Check account balances against real balances and reconcile any gaps",
      "Review weekly spending caps and remaining daily allowance",
      "Confirm upcoming bills, recurring rules, and unpaid receivables",
    ],
  },
  {
    id: "monthly",
    label: "Monthly",
    duration: "30 min",
    tagline: "Assign every cedi a job before routine spending begins.",
    checklist: [
      "Route income through the 10 / 20 / 70 split (or 60 / 10 / 30 on raises)",
      "Audit recurring subscriptions and bank/MoMo fees for silent leaks",
      "Check fixed essentials against the 50% fixed-cost ceiling",
      "Review progress on your active Financial Ladder rung",
      "Map next month's irregular expenses and top up sinking funds (rent, gear)",
    ],
  },
  {
    id: "quarterly",
    label: "Quarterly",
    duration: "60 min",
    tagline: "Rebalance capital, margins, and generosity.",
    checklist: [
      "Review investment diversification across equities, fixed income, and cash",
      "Audit side-income or business profit margins separately from personal cash",
      "Verify tax set-asides are accurate and held in a separate bucket",
      "Evaluate whether giving and gleaning margin match your current priorities",
    ],
  },
  {
    id: "annual",
    label: "Annual",
    duration: "Half-day",
    tagline: "Know the condition of your flocks and protect legacy.",
    checklist: [
      "Calculate total net worth across spendable cash, pots, portfolio, and debts",
      "Recalculate your 3–6 month Granary target against current living costs",
      "Review and update beneficiaries, insurance coverage, and estate/will notes",
      "Raise your savings or generosity percentage before allowing any lifestyle upgrade",
    ],
  },
];

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * Split any incoming pay or windfall according to 10/20/70 baseline +
 * Season-of-Plenty (60/10/30) rule on everything above the baseline.
 */
export function calculatePaydaySplit(
  grossAmount: number,
  plan: StewardshipPlan = DEFAULT_STEWARDSHIP_PLAN
): PaydaySplit {
  const gross = Math.max(0, Number(grossAmount) || 0);
  const taxRate = Math.min(Math.max(Number(plan.taxReservePct) || 0, 0), 50) / 100;
  const taxReserve = round(gross * taxRate);
  const netAmount = round(gross - taxReserve);

  const baseline = Math.max(0, Number(plan.baselineIncome) || 0);
  const baseAmount = baseline > 0 ? Math.min(netAmount, baseline) : netAmount;
  const excessAmount = baseline > 0 ? Math.max(0, netAmount - baseline) : 0;

  const baseGiving = baseAmount * (plan.givingPct / 100);
  const baseSavings = baseAmount * (plan.savingsPct / 100);
  const baseLiving = baseAmount - baseGiving - baseSavings;

  const excessGiving = excessAmount * (plan.raiseGivingPct / 100);
  const excessSeed = excessAmount * (plan.raiseSeedPct / 100);
  const excessLiving = excessAmount - excessGiving - excessSeed;

  const giving = round(baseGiving + excessGiving);
  const granaryAndSeed = round(baseSavings + excessSeed);
  const livingCeiling = round(Math.max(0, baseLiving + excessLiving));

  // Fixed essentials cap stays anchored to 50% of net income (never more than livingCeiling).
  const fixedEssentialsMax = round(Math.min(livingCeiling, netAmount * (plan.fixedCapPct / 100)));
  const flexibleLivingMax = round(Math.max(0, livingCeiling - fixedEssentialsMax));

  return {
    grossAmount: round(gross),
    taxReserve,
    netAmount,
    baseAmount: round(baseAmount),
    excessAmount: round(excessAmount),
    isSeasonOfPlenty: excessAmount > 0,
    giving,
    granaryAndSeed,
    livingCeiling,
    fixedEssentialsMax,
    flexibleLivingMax,
    givingPct: netAmount > 0 ? Math.round((giving / netAmount) * 100) : plan.givingPct,
    savingsPct: netAmount > 0 ? Math.round((granaryAndSeed / netAmount) * 100) : plan.savingsPct,
    livingPct: netAmount > 0 ? Math.round((livingCeiling / netAmount) * 100) : plan.livingCeilingPct,
  };
}

/**
 * Evaluate current-month spending against the 50% fixed-cost cap and 70% living ceiling.
 */
export function evaluateFixedCostGuardrail(
  txns: { plain: TransactionPlain }[],
  referenceIncome: number,
  plan: StewardshipPlan = DEFAULT_STEWARDSHIP_PLAN
): FixedCostGuardrail {
  let fixedSpent = 0;
  let flexibleSpent = 0;
  let givingSpent = 0;

  for (const { plain } of txns) {
    if (!isSpending(plain)) continue;
    const amt = Number(plain.amount) || 0;
    if (amt <= 0) continue;
    const bucket = categoryBucket(categoryOf(plain));
    if (bucket === "giving") givingSpent += amt;
    else if (bucket === "fixed") fixedSpent += amt;
    else flexibleSpent += amt;
  }

  fixedSpent = round(fixedSpent);
  flexibleSpent = round(flexibleSpent);
  givingSpent = round(givingSpent);
  const totalLivingSpent = round(fixedSpent + flexibleSpent);

  const ref = Math.max(0, Number(referenceIncome) || plan.baselineIncome);
  const fixedCapAmount = round(ref * (plan.fixedCapPct / 100));
  const livingCapAmount = round(ref * (plan.livingCeilingPct / 100));

  const fixedPct = ref > 0 ? Math.round((fixedSpent / ref) * 100) : 0;
  const flexiblePct = ref > 0 ? Math.round((flexibleSpent / ref) * 100) : 0;
  const livingPct = ref > 0 ? Math.round((totalLivingSpent / ref) * 100) : 0;
  const givingPct = ref > 0 ? Math.round((givingSpent / ref) * 100) : 0;

  const fixedStatus: FixedCostGuardrail["fixedStatus"] =
    fixedSpent > fixedCapAmount ? "over" : fixedPct >= plan.fixedCapPct - 5 ? "watch" : "healthy";
  const livingStatus: FixedCostGuardrail["livingStatus"] =
    totalLivingSpent > livingCapAmount ? "over" : livingPct >= plan.livingCeilingPct - 5 ? "watch" : "healthy";

  return {
    referenceIncome: round(ref),
    fixedSpent,
    flexibleSpent,
    givingSpent,
    totalLivingSpent,
    fixedPct,
    flexiblePct,
    livingPct,
    givingPct,
    fixedCapAmount,
    livingCapAmount,
    fixedHeadroom: round(fixedCapAmount - fixedSpent),
    livingHeadroom: round(livingCapAmount - totalLivingSpent),
    fixedStatus,
    livingStatus,
  };
}

export interface LadderInput {
  /** Monthly bare-bones / living baseline in GHS (falls back to 70% of plan.baselineIncome). */
  monthlyLivingCost: number;
  /** Outstanding consumer debt you owe (GHS). */
  consumerDebt: number;
  /** Total liquid cash earmarked as Granary / emergency rations (GHS). */
  granaryBalance: number;
  /** Total cash in Sinking Fund pots (GHS). */
  sinkingBalance: number;
  /** Total invested portfolio + Seed Reserve pots (GHS). */
  seedCapital: number;
  /** Current monthly earned income (or baseline if none logged yet). */
  monthlyIncome: number;
  /** Amount saved/invested this month. */
  monthlySetAside: number;
  /** Amount given this month. */
  monthlyGiving: number;
  plan?: StewardshipPlan;
}

/**
 * Compute live status across the 6-step Prioritized Order of Operations.
 */
export function evaluateFinancialLadder(input: LadderInput): FinancialLadderStatus {
  const plan = input.plan ?? DEFAULT_STEWARDSHIP_PLAN;
  const living = Math.max(
    1,
    input.monthlyLivingCost > 0
      ? input.monthlyLivingCost
      : Math.round(plan.baselineIncome * (plan.livingCeilingPct / 100))
  );
  const starterTarget = round(living * Math.max(1, plan.starterMonths));
  const granaryThreeMonthTarget = round(living * 3);
  const granaryFullTarget = round(living * Math.max(3, plan.granaryMonths));
  const granary = Math.max(0, input.granaryBalance);
  const debt = Math.max(0, input.consumerDebt);
  const granaryMonthsCovered = round(granary / living);

  // Smart Exception: when consumer debt is small relative to monthly essentials (e.g. GH₵ 1,200 MTN loan),
  // clear the high-cost mobile loan before building the full starter buffer.
  const baseSurplus = Math.max(200, round(plan.baselineIncome * (plan.savingsPct / 100)));
  const sprintExtra = Math.min(round(plan.baselineIncome * 0.05), 300);
  const sprintMonthly = round(baseSurplus + sprintExtra);
  const debtSprint: DebtSprintPlan | null = debt > 0
    ? {
        debtAmount: round(debt),
        standardMonthly: baseSurplus,
        standardMonths: Math.max(1, Math.ceil(debt / baseSurplus)),
        sprintMonthly,
        sprintMonths: Math.max(1, Math.ceil(debt / sprintMonthly)),
        sprintWeeks: Math.max(1, Math.ceil((debt / sprintMonthly) * 4.33)),
        recommendDebtFirst: plan.highCostDebtFirst && debt <= starterTarget,
      }
    : null;

  const refIncome = input.monthlyIncome > 0 ? input.monthlyIncome : plan.baselineIncome;
  const seedRatePct = refIncome > 0 ? Math.round((input.monthlySetAside / refIncome) * 100) : 0;
  const givingRatePct = refIncome > 0 ? Math.round((input.monthlyGiving / refIncome) * 100) : 0;

  const step1Done = granary >= starterTarget;
  const step2Done = debt <= 0;
  const step3Done = granary >= granaryThreeMonthTarget;
  const step4Done = input.seedCapital > 0 && seedRatePct >= 15;
  const step5Done = input.sinkingBalance > 0;
  const step6Done = step3Done && step4Done && givingRatePct > plan.givingPct;

  // Determine the single active rung (respecting the high-cost mobile debt exception)
  let activeStep = 6;
  if (debtSprint?.recommendDebtFirst && !step2Done) {
    activeStep = 2;
  } else if (!step1Done) {
    activeStep = 1;
  } else if (!step2Done) {
    activeStep = 2;
  } else if (!step3Done) {
    activeStep = 3;
  } else if (!step4Done) {
    activeStep = 4;
  } else if (!step5Done) {
    activeStep = 5;
  }

  const pct = (cur: number, tgt: number) =>
    tgt <= 0 ? 100 : Math.min(100, Math.max(0, Math.round((cur / tgt) * 100)));

  const statusFor = (step: number, done: boolean, skipped = false): LadderRung["status"] => {
    if (skipped) return "skipped";
    if (done && step !== activeStep) return "done";
    if (step === activeStep) return "active";
    return done ? "done" : "upcoming";
  };

  const rungs: LadderRung[] = [
    {
      step: 1,
      title: "Starter Buffer",
      subtitle: `${plan.starterMonths} month of bare-bones living costs`,
      scripture: "1 Timothy 5:8",
      status: statusFor(1, step1Done),
      progressPct: pct(granary, starterTarget),
      current: round(granary),
      target: starterTarget,
      summary: step1Done
        ? `Starter buffer covered (${granaryMonthsCovered.toFixed(1)} mo liquid).`
        : `Need ₵${round(starterTarget - granary).toLocaleString()} more in your Granary pot.`,
    },
    {
      step: 2,
      title: "Eliminate Consumer Debt",
      subtitle: debtSprint?.recommendDebtFirst
        ? "Smart exception: clear high-cost mobile debt first"
        : "Pause aggressive investing until cleared",
      scripture: "Proverbs 22:7",
      status: statusFor(2, step2Done, debt <= 0 && activeStep > 2),
      progressPct: debt <= 0 ? 100 : 0,
      current: 0,
      target: round(debt),
      summary: debt <= 0
        ? "Debt-free — zero interest drain."
        : `₵${round(debt).toLocaleString()} remaining · ~${debtSprint!.sprintWeeks} weeks on sprint pace (₵${sprintMonthly.toLocaleString()}/mo).`,
    },
    {
      step: 3,
      title: "Fill the Full Granary",
      subtitle: `3 to ${plan.granaryMonths} months of living costs in liquid reserves`,
      scripture: "Genesis 41:35 · Proverbs 6:6–8",
      status: statusFor(3, step3Done),
      progressPct: pct(granary, granaryFullTarget),
      current: round(granary),
      target: granaryFullTarget,
      summary: granary >= granaryFullTarget
        ? `Full ${plan.granaryMonths}-month Granary funded (${granaryMonthsCovered.toFixed(1)} mo).`
        : `${granaryMonthsCovered.toFixed(1)} of ${plan.granaryMonths} months funded (3-mo floor: ₵${granaryThreeMonthTarget.toLocaleString()}).`,
    },
    {
      step: 4,
      title: "Deploy Diversified Seed Capital",
      subtitle: "Invest ≥15% of net income into productive assets",
      scripture: "Matthew 25:14–30 · Ecclesiastes 11:1–2",
      status: statusFor(4, step4Done),
      progressPct: Math.min(100, Math.round((seedRatePct / 15) * 100)),
      current: round(input.seedCapital),
      target: round(refIncome * 0.15),
      summary: `₵${round(input.seedCapital).toLocaleString()} deployed · ${seedRatePct}% of income set aside this month (target ≥15%).`,
    },
    {
      step: 5,
      title: "Fund Planned Milestones",
      subtitle: "1–5 year sinking funds kept outside long-term investments",
      scripture: "Luke 14:28–30",
      status: statusFor(5, step5Done),
      progressPct: input.sinkingBalance > 0 ? 100 : 0,
      current: round(input.sinkingBalance),
      target: round(plan.rentAnnual * plan.rentRenewalYears),
      summary: input.sinkingBalance > 0
        ? `₵${round(input.sinkingBalance).toLocaleString()} earmarked in sinking fund pots.`
        : "Create a Sinking Fund pot for rent advances, equipment, or planned goals.",
    },
    {
      step: 6,
      title: "Scale Generosity & Legacy",
      subtitle: `Lift giving beyond ${plan.givingPct}% and put legacy structures in place`,
      scripture: "Proverbs 13:22 · 2 Corinthians 9:7",
      status: statusFor(6, step6Done),
      progressPct: Math.min(100, Math.round((givingRatePct / Math.max(1, plan.givingPct + 5)) * 100)),
      current: round(input.monthlyGiving),
      target: round(refIncome * ((plan.givingPct + 5) / 100)),
      summary: `Giving ${givingRatePct}% this month · keep wills, beneficiaries, and gleaning margin current.`,
    },
  ];

  return {
    activeStep,
    rungs,
    debtSprint,
    starterTarget,
    granaryThreeMonthTarget,
    granaryFullTarget,
    granaryMonthsCovered,
  };
}

export interface ProjectionParams {
  startYear: number;
  years: number;
  year1Income: number;
  year2PlusIncome: number;
  initialGranary: number;
  initialSeed: number;
  initialDebt: number;
  annualYieldPct: number;
  granaryTargetMonths: number;
  plan?: StewardshipPlan;
}

/**
 * Multi-year (e.g. 2027–2032) Granary & Seed projection comparing:
 *  - Standard 20% saving across every year
 *  - Season-of-Plenty rule (20% on baseline + 60% of every raise above baseline)
 * Deducts initial consumer debt first before compounding begins.
 */
export function projectWealthTrajectory(params: ProjectionParams): ProjectionSummary {
  const plan = params.plan ?? DEFAULT_STEWARDSHIP_PLAN;
  const years = Math.max(1, Math.min(15, Math.round(params.years || 6)));
  const monthlyRate = Math.max(0, Number(params.annualYieldPct) || 0) / 100 / 12;

  let stdDebt = Math.max(0, Number(params.initialDebt) || 0);
  let plentyDebt = stdDebt;
  let stdTotal = Math.max(0, Number(params.initialGranary) || 0) + Math.max(0, Number(params.initialSeed) || 0);
  let plentyGranary = Math.max(0, Number(params.initialGranary) || 0);
  let plentySeed = Math.max(0, Number(params.initialSeed) || 0);

  let debtClearedMonth: number | null = plentyDebt <= 0 ? 0 : null;
  const points: ProjectionYearPoint[] = [];

  for (let y = 0; y < years; y++) {
    const year = params.startYear + y;
    const income = y === 0 ? Math.max(0, params.year1Income) : Math.max(0, params.year2PlusIncome);

    // Standard 20% contribution
    const stdMonthlySave = income * (plan.savingsPct / 100);

    // Season-of-Plenty contribution: baseline at savingsPct, excess above year1Income at raiseSeedPct
    const basePart = Math.min(income, params.year1Income);
    const excessPart = Math.max(0, income - params.year1Income);
    const plentyMonthlySave =
      basePart * (plan.savingsPct / 100) + excessPart * (plan.raiseSeedPct / 100);

    // Target Granary size tracks the lifestyle ceiling in each year
    const plentyLiving =
      basePart * (plan.livingCeilingPct / 100) + excessPart * (plan.raiseLifestylePct / 100);
    const granaryCap = plentyLiving * Math.max(3, params.granaryTargetMonths);

    for (let m = 0; m < 12; m++) {
      const monthIndex = y * 12 + m + 1;

      // Standard trajectory
      stdTotal = stdTotal * (1 + monthlyRate);
      let stdContrib = stdMonthlySave;
      if (stdDebt > 0) {
        const pay = Math.min(stdDebt, stdContrib);
        stdDebt -= pay;
        stdContrib -= pay;
      }
      stdTotal += stdContrib;

      // Season-of-Plenty trajectory
      plentyGranary = plentyGranary * (1 + monthlyRate);
      plentySeed = plentySeed * (1 + monthlyRate);
      let plentyContrib = plentyMonthlySave;
      if (plentyDebt > 0) {
        const pay = Math.min(plentyDebt, plentyContrib);
        plentyDebt -= pay;
        plentyContrib -= pay;
        if (plentyDebt <= 0 && debtClearedMonth === null) {
          debtClearedMonth = monthIndex;
        }
      }
      if (plentyGranary < granaryCap) {
        const toGranary = Math.min(granaryCap - plentyGranary, plentyContrib);
        plentyGranary += toGranary;
        plentyContrib -= toGranary;
      }
      plentySeed += plentyContrib;
    }

    const plentyBalance = plentyGranary + plentySeed;
    points.push({
      year,
      monthlyIncome: round(income),
      standardBalance: round(stdTotal),
      plentyBalance: round(plentyBalance),
      plentyGranary: round(plentyGranary),
      plentySeed: round(plentySeed),
      extraWealth: round(plentyBalance - stdTotal),
    });
  }

  const last = points[points.length - 1];
  return {
    points,
    finalStandard: last?.standardBalance ?? 0,
    finalPlenty: last?.plentyBalance ?? 0,
    extraWealthTotal: last?.extraWealth ?? 0,
    debtClearedMonth,
  };
}

/**
 * Cooling-off window guardrail:
 *  - >10% of monthly baseline income => 7-day wait
 *  - >2%  of monthly baseline income => 48-hour wait
 *  - <=2% => no mandatory wait
 */
export function coolingOffRule(
  amount: number,
  baselineIncome: number,
  now = new Date()
): CoolingOffRuleResult {
  const amt = Math.max(0, Number(amount) || 0);
  const base = Math.max(1, Number(baselineIncome) || DEFAULT_STEWARDSHIP_PLAN.baselineIncome);
  const pct = (amt / base) * 100;

  if (pct > 10) {
    const unlock = new Date(now.getTime() + 7 * 24 * 3600 * 1000);
    return {
      rule: "7d",
      hours: 168,
      thresholdPct: Math.round(pct * 10) / 10,
      unlockAtIso: unlock.toISOString(),
      reason: `Exceeds 10% of baseline income (₵${round(base * 0.1).toLocaleString()}): wait 7 days and count the cost.`,
    };
  }
  if (pct > 2) {
    const unlock = new Date(now.getTime() + 48 * 3600 * 1000);
    return {
      rule: "48h",
      hours: 48,
      thresholdPct: Math.round(pct * 10) / 10,
      unlockAtIso: unlock.toISOString(),
      reason: `Exceeds 2% of baseline income (₵${round(base * 0.02).toLocaleString()}): wait 48 hours before buying.`,
    };
  }
  return {
    rule: "none",
    hours: 0,
    thresholdPct: Math.round(pct * 10) / 10,
    unlockAtIso: null,
    reason: "Within 2% of baseline income — no mandatory waiting period.",
  };
}

/**
 * Dedicated rent-advance sinking fund math so 1-to-2-year renewals never drain the Granary.
 */
export function calculateRentSinkingFund(
  annualRent: number,
  renewalYears: number,
  monthsUntilDue: number,
  currentSaved = 0
): RentSinkingFundResult {
  const totalNeeded = round(Math.max(0, annualRent) * Math.max(1, renewalYears));
  const saved = Math.max(0, currentSaved);
  const remaining = round(Math.max(0, totalNeeded - saved));
  const months = Math.max(1, Math.round(monthsUntilDue || 1));
  const monthlySetAside = round(remaining / months);
  const pctFunded = totalNeeded > 0 ? Math.min(100, Math.round((saved / totalNeeded) * 100)) : 100;
  return { totalNeeded, remaining, monthlySetAside, pctFunded };
}
