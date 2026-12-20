import test from "node:test";
import assert from "node:assert/strict";
import { cashFlow, isEarnedIncome, isSpending, kindOf, inflowKindOf } from "./money";
import type { TransactionPlain } from "./types/finance";

const wrap = (plain: TransactionPlain) => ({ plain });

test("cashFlow keeps earned income, spending, adjustments, debts, and pot transfers strictly separate", () => {
  const txns: { plain: TransactionPlain }[] = [
    // Real earned income
    wrap({ type: "in", source: "Salary", amount: 4000, account: "bank" }),
    // Real consumption expense
    wrap({ type: "out", source: "Groceries", amount: 1200, account: "momo", kind: "expense", category: "food" }),
    // Direct investment outflow
    wrap({ type: "out", source: "T-Bill", amount: 400, account: "bank", kind: "investment" }),
    // Pot deposit transfer (both legs present — must count pot savings ONCE and leave netLiquidChange unchanged)
    wrap({
      type: "out", source: "Bank → Granary", amount: 400, account: "bank", kind: "saving",
      transfer: { id: "t1", role: "from", counter: "pot:granary" },
    }),
    wrap({
      type: "in", source: "Bank → Granary", amount: 400, account: "pot:granary", kind: "saving",
      transfer: { id: "t1", role: "to", counter: "bank" },
    }),
    // Core-to-core transfer (must NOT affect income, spending, savings, or liquid change)
    wrap({
      type: "out", source: "Bank → MoMo", amount: 500, account: "bank",
      transfer: { id: "t2", role: "from", counter: "momo" },
    }),
    wrap({
      type: "in", source: "Bank → MoMo", amount: 500, account: "momo",
      transfer: { id: "t2", role: "to", counter: "bank" },
    }),
    // Adjustments (inflow and outflow) — MUST NOT count as income or spending
    wrap({ type: "in", source: "Opening balance correction", amount: 300, account: "cash", kind: "adjustment" }),
    wrap({ type: "out", source: "Reconciliation shortfall", amount: 100, account: "momo", kind: "adjustment" }),
    // Explicit debt flows — MUST NOT count as income or spending
    wrap({ type: "in", source: "Loan from MTN", amount: 1200, account: "momo", kind: "loan_received" }),
    wrap({ type: "out", source: "Repayment to MTN", amount: 600, account: "momo", kind: "debt_payment" }),
    wrap({ type: "out", source: "Lent to Kwame", amount: 250, account: "momo", kind: "lending" }),
    wrap({ type: "in", source: "Payback from Kwame", amount: 150, account: "momo", kind: "debt_payback" }),
    // Investment return — real cash inflow, not earned income
    wrap({ type: "in", source: "Dividend", amount: 50, account: "bank", kind: "investment_return" }),
  ];

  const flow = cashFlow(txns);

  assert.equal(flow.income, 4000);
  assert.equal(flow.spending, 1200);
  assert.equal(flow.invested, 400);
  assert.equal(flow.potDeposits, 400);
  assert.equal(flow.potWithdrawals, 0);
  assert.equal(flow.potSaved, 400);
  assert.equal(flow.totalSetAside, 800); // 400 invested + 400 potSaved
  assert.equal(flow.savingsRatePct, 20); // 800 / 4000 = 20%
  assert.equal(flow.debtRepaid, 600);
  assert.equal(flow.lentOut, 250);
  assert.equal(flow.loansReceived, 1200);
  assert.equal(flow.debtPaybacks, 150);
  assert.equal(flow.investmentReturns, 50);
  assert.equal(flow.adjustmentsIn, 300);
  assert.equal(flow.adjustmentsOut, 100);
  assert.equal(flow.adjustments, 200); // +300 - 100
  assert.equal(flow.surplus, 2800); // 4000 - 1200

  // Exact accounting identity for total liquid cash (spendable + pots):
  // Inflows: 4000 (income) + 50 (return) + 1200 (loan) + 150 (payback) + 300 (adj in) = 5700
  // Outflows: 1200 (spend) + 400 (invest) + 600 (debt pay) + 250 (lent) + 100 (adj out) = 2550
  // Net liquid change = 5700 - 2550 = 3150
  assert.equal(flow.netLiquidChange, 3150);
  // Spendable change = 3150 - 400 (moved into pot) = 2750
  assert.equal(flow.netSpendableChange, 2750);
});

test("legacy untagged debt transactions from older DebtsClient are inferred accurately", () => {
  const legacyLoan: TransactionPlain = { type: "in", source: "Loan from MTN", amount: 1200, account: "momo" };
  const legacyExtraLoan: TransactionPlain = { type: "in", source: "Extra loan from MTN", amount: 200, account: "momo" };
  const legacyPayback: TransactionPlain = { type: "in", source: "Payback from Ama", amount: 300, account: "momo" };
  const legacyRepayment: TransactionPlain = { type: "out", source: "Repayment to MTN", amount: 500, account: "momo" };
  const legacyLent: TransactionPlain = { type: "out", source: "Lent to Ama", amount: 300, account: "momo" };

  assert.equal(inflowKindOf(legacyLoan), "loan_received");
  assert.equal(inflowKindOf(legacyExtraLoan), "loan_received");
  assert.equal(inflowKindOf(legacyPayback), "debt_payback");
  assert.equal(isEarnedIncome(legacyLoan), false);
  assert.equal(kindOf(legacyRepayment), "debt_payment");
  assert.equal(kindOf(legacyLent), "lending");
  assert.equal(isSpending(legacyRepayment), false);
  assert.equal(isSpending(legacyLent), false);

  const flow = cashFlow([legacyLoan, legacyExtraLoan, legacyPayback, legacyRepayment, legacyLent].map(wrap));
  assert.equal(flow.income, 0);
  assert.equal(flow.spending, 0);
  assert.equal(flow.loansReceived, 1400);
  assert.equal(flow.debtPaybacks, 300);
  assert.equal(flow.debtRepaid, 500);
  assert.equal(flow.lentOut, 300);
  assert.equal(flow.netLiquidChange, 900);
});
