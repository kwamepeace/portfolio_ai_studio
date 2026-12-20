import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_STEWARDSHIP_PLAN,
  calculatePaydaySplit,
  evaluateFixedCostGuardrail,
  evaluateFinancialLadder,
  projectWealthTrajectory,
  coolingOffRule,
  calculateRentSinkingFund,
} from "./stewardship";
import type { TransactionPlain } from "./types/finance";

test("calculatePaydaySplit enforces 10/20/70 baseline and 60/10/30 Season-of-Plenty raise rule", () => {
  // 2027 baseline: GH₵ 4,000 => 400 giving, 800 granary/seed, 2,800 living ceiling (max 2,000 fixed, 800 flexible)
  const base = calculatePaydaySplit(4000, DEFAULT_STEWARDSHIP_PLAN);
  assert.equal(base.isSeasonOfPlenty, false);
  assert.equal(base.giving, 400);
  assert.equal(base.granaryAndSeed, 800);
  assert.equal(base.livingCeiling, 2800);
  assert.equal(base.fixedEssentialsMax, 2000);
  assert.equal(base.flexibleLivingMax, 800);

  // 2028 raise: GH₵ 6,500 (+2,500 above baseline)
  // Excess 2,500 split 10% giving (250), 60% seed (1,500), 30% lifestyle (750)
  // Totals: Giving 650 (10%), Granary & Seed 2,300 (35%), Living 3,550 (55%)
  const raise = calculatePaydaySplit(6500, DEFAULT_STEWARDSHIP_PLAN);
  assert.equal(raise.isSeasonOfPlenty, true);
  assert.equal(raise.baseAmount, 4000);
  assert.equal(raise.excessAmount, 2500);
  assert.equal(raise.giving, 650);
  assert.equal(raise.granaryAndSeed, 2300);
  assert.equal(raise.livingCeiling, 3550);
  assert.equal(raise.giving + raise.granaryAndSeed + raise.livingCeiling, 6500);
});

test("evaluateFixedCostGuardrail flags breaches of the 50% fixed-cost ceiling", () => {
  const txns: { plain: TransactionPlain }[] = [
    { plain: { type: "out", source: "Rent", amount: 1500, account: "bank", kind: "expense", category: "housing" } },
    { plain: { type: "out", source: "Food", amount: 700, account: "momo", kind: "expense", category: "food" } },
    { plain: { type: "out", source: "Temu", amount: 400, account: "momo", kind: "expense", category: "shopping" } },
    { plain: { type: "out", source: "Tithe", amount: 400, account: "momo", kind: "expense", category: "giving" } },
    // Non-expense outflows must NOT inflate fixed or flexible spending
    { plain: { type: "out", source: "Repayment to MTN", amount: 800, account: "momo", kind: "debt_payment" } },
  ];

  const guard = evaluateFixedCostGuardrail(txns, 4000, DEFAULT_STEWARDSHIP_PLAN);
  assert.equal(guard.fixedSpent, 2200); // housing + food
  assert.equal(guard.flexibleSpent, 400); // shopping
  assert.equal(guard.givingSpent, 400); // giving
  assert.equal(guard.fixedPct, 55);
  assert.equal(guard.fixedStatus, "over"); // > 50%
  assert.equal(guard.livingPct, 65);
  assert.equal(guard.livingStatus, "watch"); // within 5% of 70%
});

test("evaluateFinancialLadder triggers high-cost mobile debt exception for GH₵ 1,200 MTN loan", () => {
  const ladder = evaluateFinancialLadder({
    monthlyLivingCost: 2800,
    consumerDebt: 1200,
    granaryBalance: 300,
    sinkingBalance: 0,
    seedCapital: 0,
    monthlyIncome: 4000,
    monthlySetAside: 800,
    monthlyGiving: 400,
  });

  assert.equal(ladder.activeStep, 2); // Smart exception: clear MTN loan before finishing Rung 1
  assert.ok(ladder.debtSprint);
  assert.equal(ladder.debtSprint.recommendDebtFirst, true);
  assert.equal(ladder.debtSprint.standardMonths, 2); // 1200 / 800 => 2 months
  assert.equal(ladder.debtSprint.sprintMonthly, 1000); // 800 + 200
  assert.equal(ladder.debtSprint.sprintWeeks, 6); // ~6-week sprint
});

test("projectWealthTrajectory shows Season-of-Plenty materially outperforming Standard 20%", () => {
  const proj = projectWealthTrajectory({
    startYear: 2027,
    years: 6,
    year1Income: 4000,
    year2PlusIncome: 6500,
    initialGranary: 0,
    initialSeed: 0,
    initialDebt: 1200,
    annualYieldPct: 12,
    granaryTargetMonths: 6,
  });

  assert.equal(proj.points.length, 6);
  assert.equal(proj.debtClearedMonth, 2); // 1200 cleared in month 2 at 800/mo
  assert.ok(proj.finalPlenty > proj.finalStandard + 60000);
  assert.equal(proj.extraWealthTotal, proj.points[5].extraWealth);
});

test("coolingOffRule and rent sinking fund thresholds match rulebook", () => {
  const now = new Date("2027-01-10T10:00:00.000Z");
  assert.equal(coolingOffRule(60, 4000, now).rule, "none"); // 1.5%
  assert.equal(coolingOffRule(150, 4000, now).rule, "48h"); // 3.75% (>2%)
  assert.equal(coolingOffRule(500, 4000, now).rule, "7d");  // 12.5% (>10%)

  const rent = calculateRentSinkingFund(6000, 2, 12, 2400);
  assert.equal(rent.totalNeeded, 12000);
  assert.equal(rent.remaining, 9600);
  assert.equal(rent.monthlySetAside, 800);
  assert.equal(rent.pctFunded, 20);
});
