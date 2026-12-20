// ─── Database row shapes (as stored in Supabase) ─────────────────────────────
// All sensitive fields are stored as JSON-serialised plaintext strings

export interface TransactionRow {
  id: string;
  user_id: string;
  date: string;               // ISO date, not encrypted (needed for ordering)
  encrypted_data: string;     // JSON string of TransactionPlain
  created_at: string;
}

export interface InvestmentRow {
  id: string;
  user_id: string;
  asset_class: "local_stock" | "foreign_stock" | "crypto" | "fund";
  ticker: string;             // not encrypted (used for display in list)
  encrypted_data: string;     // JSON string of InvestmentPlain
  updated_at: string;
}

export interface DebtRow {
  id: string;
  user_id: string;
  encrypted_data: string;     // JSON string of DebtPlain
  is_closed: boolean;
  due_date: string | null;
  created_at: string;
}

export interface JournalRow {
  id: string;
  user_id: string;
  date: string;               // ISO date
  encrypted_data: string;     // JSON string of JournalPlain
  created_at: string;
}

export interface VaultItemRow {
  id: string;
  user_id: string;
  item_type: "document" | "password" | "note";
  label: string;              // unencrypted label for listing
  encrypted_data: string;     // JSON string of vault content
  storage_path: string | null;
  created_at: string;
}

export interface TaskRow {
  id: string;
  user_id: string;
  date: string;               // ISO date
  encrypted_data: string;     // JSON string of TaskPlain
  created_at: string;
}

// ─── Decrypted / plaintext shapes ─────────────────────────────────────────────

export const CORE_ACCOUNTS = ["momo", "bank", "cash"] as const;
export type CoreAccount = (typeof CORE_ACCOUNTS)[number];

/**
 * Somewhere money can sit. The three spending accounts, plus savings pots,
 * which are addressed as `pot:<id>` so both share one balance table and the
 * existing transfer machinery works between them unchanged.
 */
export type AccountKey = CoreAccount | `pot:${string}`;

/**
 * What an outflow actually was. Money you *save* leaves the account but is not
 * money you *spent* — conflating them breaks the basic identity of personal
 * finance, so every outflow carries its kind.
 *
 * Absent on rows written before this existed; treat undefined as "expense",
 * which is what those rows were assumed to be anyway.
 */
export type TransactionKind =
  | "expense"            // consumption — the only outflow that is really spending
  | "saving"             // set aside; still yours
  | "investment"         // moved into the portfolio; still yours
  | "debt_payment"       // settling something owed
  | "lending"            // lent to someone; an asset until repaid
  | "adjustment"         // reconciliation, e.g. an opening balance or balance correction. Never analysed.
  | "investment_return"  // an inflow returning from an investment — not earnings
  | "loan_received"      // borrowed money arriving in an account — creates a liability, not income
  | "debt_payback";      // money someone owed you being paid back — settles an asset, not income

export interface TransactionPlain {
  type: "in" | "out";
  source: string;
  amount: number;
  account: AccountKey;
  /** Semantic role for outflows (default "expense") and non-earned inflows (adjustments, loans, paybacks, returns). */
  kind?: TransactionKind;
  /** Fixed taxonomy id from lib/categories. `source` stays free text — this is
   *  what budgets and trends group by. */
  category?: string;
  note?: string;
  /** Present on both legs of an account-to-account transfer. Transfer legs move
   *  money between balances but are excluded from income/expense totals, since
   *  no money entered or left the overall pot. */
  transfer?: {
    id: string;                 // shared by the two legs
    role: "from" | "to";
    counter: AccountKey;        // the account on the other end
  };
}

export interface InvestmentPlain {
  name: string;
  current_price: number;
  shares_held: number;
  target_shares: number;
  currency: string;
  /** Weighted average price paid per unit. Kept for holdings recorded before
   *  the trade log existed; where trades are present it is derived from them,
   *  not read from here. */
  avg_cost?: number;
  /** Every buy and sell. Units held and average cost are replayed from this. */
  trades?: import("@/lib/trades").Trade[];
}

export interface DebtPlain {
  label: string;
  total_amount: number;
  paid_amount: number;
  counterparty: string;
  direction: "owe" | "lent";
  account?: AccountKey;                // account used for the initial loan
  due_date?: string;
  notes?: string;
  payments: { date: string; amount: number; note?: string; account?: AccountKey }[];
  /** Later additions to the same debt — borrowing more from, or lending more
   *  to, the same person. Kept apart from payments so the history reads as
   *  what actually happened rather than a single restated total. */
  advances?: { date: string; amount: number; note?: string; account?: AccountKey }[];
}

export interface JournalPlain {
  title?: string;
  body: string;
  mood?: "great" | "good" | "neutral" | "bad" | "terrible";
}

export interface TaskPlain {
  tasks: { id: string; text: string; done: boolean; status?: "todo" | "in_progress" | "done" }[];
}

export interface VaultPasswordPlain {
  site: string;
  username: string;
  password: string;
  notes?: string;
}
