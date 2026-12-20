import { atomicWrite, localList, create as dbCreate, update as dbUpdate, type AtomicWriteOperation } from "@/lib/data/repo";
import { ensurePulled, runSync } from "@/lib/data/sync";
import { createClient } from "@/lib/supabase/client";
import { CORE_ACCOUNTS, type AccountKey, type CoreAccount, type TransactionPlain } from "@/lib/types/finance";

/**
 * Savings pots.
 *
 * A saving used to be an outflow with no destination: the money left an account
 * and stopped existing as far as the books were concerned, so net worth
 * understated by whatever had been put aside and the ledger never reconciled.
 *
 * A pot is just another place money can be, addressed as `pot:<id>` in the same
 * balance table as momo, bank and cash. Putting money aside is then a transfer
 * — two legs, nothing counted as spending — exactly like moving MoMo to cash.
 */

export type PotRole = "granary" | "sinking" | "seed";

export const POT_ROLE_LABELS: Record<PotRole, string> = {
  granary: "Granary (Rations)",
  sinking: "Sinking Fund",
  seed: "Seed Reserve",
};

export interface PotPlain {
  label: string;
  /** What it is for, shown under the name. */
  note?: string;
  /** Optional amount you are building toward. */
  target?: number;
  icon?: string;
  /** Hard wall role: Granary (emergency rations), Sinking (planned expenses like rent), or Seed (investable capital). */
  role?: PotRole;
  archived?: boolean;
}

export interface Pot extends PotPlain {
  id: string;
  balance: number;
}

export const potKey = (id: string): AccountKey => `pot:${id}`;
export const isPotKey = (key: string): boolean => key.startsWith("pot:");
export const potIdOf = (key: string): string => key.slice(4);

interface TransactionPayloadRow {
  id?: string;
  encrypted_data: string;
}

export interface SavingsTransferLedgerRow {
  id: string;
  pot_id: string;
  direction: "in" | "out";
  account: CoreAccount;
  amount: number;
  date?: string;
}

export interface RecoveredPot {
  id: string;
  label: string;
  balance: number;
}

/**
 * Rebuild pot identities and balances from their paired transfer entries.
 *
 * This is both a migration aid and a safety net: transaction rows are the
 * durable ledger, so a missing pot metadata/balance row must not make saved
 * money disappear from the UI or from net worth.
 */
export function recoverPotsFromTransactions(
  rows: TransactionPayloadRow[],
  ledgerRows: SavingsTransferLedgerRow[] = []
): RecoveredPot[] {
  const recovered = new Map<string, RecoveredPot>();
  const movements = new Map<string, {
    potId: string; label: string; direction: "in" | "out";
    amount: number; fromPotSide: boolean;
  }>();

  for (const row of rows) {
    try {
      const plain = JSON.parse(row.encrypted_data) as TransactionPlain;
      const account = String(plain.account ?? "");
      const counter = String(plain.transfer?.counter ?? "");
      const potAccount = isPotKey(account) ? account : isPotKey(counter) ? counter : "";
      const transferId = String(plain.transfer?.id ?? row.id ?? "");
      const amount = Number(plain.amount) || 0;
      if (!potAccount || !transferId || amount <= 0) continue;

      const source = String(plain.source ?? "");
      const label = source
        .replace(/^(MoMo|Bank|Cash)\s*(?:→|->)\s*|\s*(?:→|->)\s*(MoMo|Bank|Cash)$/i, "")
        .trim() || "Recovered savings";
      const fromPotSide = account === potAccount;
      const direction = fromPotSide
        ? plain.type === "in" ? "in" : "out"
        : plain.type === "out" ? "in" : "out";
      const previous = movements.get(transferId);

      // Either half is enough. Prefer the pot-side leg when both exist, and
      // deduplicate the complete pair by its shared transfer id.
      if (!previous || (!previous.fromPotSide && fromPotSide)) {
        movements.set(transferId, {
          potId: potIdOf(potAccount), label, direction, amount, fromPotSide,
        });
      }
    } catch {
      // Legacy/unreadable transactions cannot contribute to a reconstruction.
    }
  }

  // The dedicated ledger is canonical. It uses the same transfer id as the
  // generic transaction pair, so replacing by id prevents double counting.
  for (const row of ledgerRows) {
    const amount = Number(row.amount) || 0;
    if (!row.id || !row.pot_id || amount <= 0) continue;
    const previous = movements.get(row.id);
    movements.set(row.id, {
      potId: row.pot_id,
      label: previous?.label ?? "Recovered savings",
      direction: row.direction,
      amount,
      fromPotSide: true,
    });
  }

  for (const movement of movements.values()) {
    const current = recovered.get(movement.potId) ?? {
      id: movement.potId,
      label: movement.label,
      balance: 0,
    };
    current.balance += movement.direction === "in" ? movement.amount : -movement.amount;
    if (current.label === "Recovered savings" && movement.label !== current.label) {
      current.label = movement.label;
    }
    recovered.set(movement.potId, current);
  }

  return [...recovered.values()].map((pot) => ({
    ...pot,
    balance: Math.round(pot.balance * 100) / 100,
  }));
}

/** Every pot with its current balance, newest last. */
export async function loadPots(): Promise<Pot[]> {
  await Promise.all([
    ensurePulled("pots"),
    ensurePulled("account_balances"),
    ensurePulled("transactions"),
    ensurePulled("savings_transfers"),
  ]);

  const [rows, balances, transactions, savingsTransfers] = await Promise.all([
    localList<{ id: string; encrypted_data: string; created_at?: string }>("pots"),
    localList<{ account: string; amount: number }>("account_balances"),
    localList<TransactionPayloadRow>("transactions"),
    localList<SavingsTransferLedgerRow>("savings_transfers"),
  ]);

  const byKey = new Map(balances.map((b) => [b.account, Number(b.amount) || 0]));
  const recovered = recoverPotsFromTransactions(transactions, savingsTransfers);
  const recoveredById = new Map(recovered.map((pot) => [pot.id, pot]));

  const pots: Pot[] = [];
  for (const row of [...rows].sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""))) {
    try {
      const plain = JSON.parse(row.encrypted_data) as PotPlain;
      if (!plain?.label) continue;
      const account = potKey(row.id);
      const ledgerBalance = recoveredById.get(row.id)?.balance;
      pots.push({
        ...plain,
        id: row.id,
        // account_balances is kept accurate by the move_savings RPC and is
        // what the server checks — trust it first. Ledger recovery is the
        // fallback when no balance row exists yet.
        balance: byKey.get(account) ?? ledgerBalance ?? 0,
      });
    } catch { /* skip unreadable */ }
  }

  // If the metadata write was lost but its transfers survived, keep the money
  // visible and usable under a reconstructed pot until the SQL backfill lands.
  const known = new Set(pots.map((pot) => pot.id));
  for (const recoveredPot of recovered) {
    if (known.has(recoveredPot.id)) continue;
    pots.push({
      id: recoveredPot.id,
      label: recoveredPot.label,
      note: "Recovered from savings transfer history",
      balance: recoveredPot.balance,
    });
  }

  return pots;
}

export async function createPot(plain: PotPlain): Promise<string> {
  const row = await dbCreate("pots", { encrypted_data: JSON.stringify(plain) });
  return row.id;
}

export async function updatePot(id: string, plain: PotPlain): Promise<void> {
  await dbUpdate("pots", id, { encrypted_data: JSON.stringify(plain) });
}

export interface MoveSavingsInput {
  pot: Pick<Pot, "id" | "label" | "balance">;
  direction: "in" | "out";
  account: CoreAccount;
  amount: number;
  date: string;
}

const ACCOUNT_LABELS: Record<CoreAccount, string> = {
  momo: "MoMo",
  bank: "Bank",
  cash: "Cash",
};

function rpcUnavailable(error: { code?: string; message?: string }): boolean {
  return error.code === "PGRST202"
    || error.code === "42883"
    || /move_savings|schema cache/i.test(error.message ?? "");
}

function networkUnavailable(error: { message?: string }): boolean {
  return typeof navigator !== "undefined" && !navigator.onLine
    || /failed to fetch|networkerror|load failed/i.test(error.message ?? "");
}

async function writeSavingsMoveLocally(
  input: MoveSavingsInput,
  transferId: string,
  label: string
): Promise<number> {
  await Promise.all([
    ensurePulled("account_balances"),
    ensurePulled("transactions"),
    ensurePulled("savings_transfers"),
  ]);
  const balances = await localList<{ id: string; account: string; amount: number }>("account_balances");
  const potAccount = potKey(input.pot.id);
  const from: AccountKey = input.direction === "in" ? input.account : potAccount;
  const to: AccountKey = input.direction === "in" ? potAccount : input.account;
  const amountByAccount = new Map(balances.map((row) => [row.account, Number(row.amount) || 0]));
  const fromAmount = from === potAccount ? input.pot.balance : (amountByAccount.get(from) ?? 0);
  const toAmount = to === potAccount ? input.pot.balance : (amountByAccount.get(to) ?? 0);

  if (input.amount > fromAmount + 1e-9) {
    throw new Error(`Only ₵${fromAmount.toFixed(2)} is available in ${from === potAccount ? input.pot.label : ACCOUNT_LABELS[input.account]}.`);
  }

  const fromNext = fromAmount - input.amount;
  const toNext = toAmount + input.amount;
  const operations: AtomicWriteOperation[] = [
    {
      op: "create",
      table: "savings_transfers",
      id: transferId,
      data: {
        pot_id: input.pot.id,
        direction: input.direction,
        account: input.account,
        amount: input.amount,
        date: input.date,
      },
    },
    {
      op: "create",
      table: "transactions",
      data: {
        date: input.date,
        encrypted_data: JSON.stringify({
          type: "out", source: label, amount: input.amount, account: from, kind: "saving", note: "",
          transfer: { id: transferId, role: "from", counter: to },
        } satisfies TransactionPlain),
      },
    },
    {
      op: "create",
      table: "transactions",
      data: {
        date: input.date,
        encrypted_data: JSON.stringify({
          type: "in", source: label, amount: input.amount, account: to, kind: "saving", note: "",
          transfer: { id: transferId, role: "to", counter: from },
        } satisfies TransactionPlain),
      },
    },
  ];

  for (const [account, amount] of [[from, fromNext], [to, toNext]] as const) {
    const existing = balances.find((row) => row.account === account);
    operations.push(existing
      ? { op: "update", table: "account_balances", id: existing.id, patch: { amount } }
      : { op: "create", table: "account_balances", data: { account, amount } });
  }

  await atomicWrite(operations);
  await runSync();
  return input.direction === "in" ? input.pot.balance + input.amount : input.pot.balance - input.amount;
}

/** Move money without ever exposing a half-completed savings transfer. */
export async function moveSavings(input: MoveSavingsInput): Promise<number> {
  if (!Number.isFinite(input.amount) || input.amount <= 0) throw new Error("Enter an amount above zero.");
  if (!CORE_ACCOUNTS.includes(input.account)) throw new Error("Choose MoMo, Bank, or Cash.");

  const transferId = globalThis.crypto.randomUUID();
  const label = input.direction === "in"
    ? `${ACCOUNT_LABELS[input.account]} → ${input.pot.label}`
    : `${input.pot.label} → ${ACCOUNT_LABELS[input.account]}`;
  const supabase = createClient();

  await runSync();
  const { data, error } = await supabase.rpc("move_savings", {
    p_transfer_id: transferId,
    p_pot_id: input.pot.id,
    p_pot_label: input.pot.label,
    p_direction: input.direction,
    p_account: input.account,
    p_amount: input.amount,
    p_date: input.date,
  });

  if (!error) {
    await runSync();
    const result = data as { pot_balance?: number } | null;
    return Number(result?.pot_balance) || 0;
  }
  if (!rpcUnavailable(error) && !networkUnavailable(error)) throw new Error(error.message);

  // Offline and pre-migration clients retain the same all-or-nothing local
  // write, then the sync queue completes every recoverable remote row.
  return writeSavingsMoveLocally(input, transferId, label);
}

/** Total held across pots — earmarked, so reported apart from spendable cash. */
export function potsTotal(pots: Pot[]): number {
  return Math.round(pots.reduce((sum, p) => sum + (p.archived ? 0 : p.balance), 0) * 100) / 100;
}

/**
 * Pull pot balances directly from the server, bypassing the local sync cache.
 *
 * This is the nuclear option when something looks wrong: it reads pots and
 * account_balances straight from Supabase's REST layer, merges them, and
 * returns the same shape loadPots() does — but with no local-only rows
 * muddying the water.
 */
export async function refreshPotsFromServer(): Promise<Pot[]> {
  const supabase = createClient();
  const [potsRes, balRes] = await Promise.all([
    supabase.from("pots").select("id, encrypted_data, created_at").order("created_at"),
    supabase.from("account_balances").select("account, amount"),
  ]);

  const byKey = new Map(
    (balRes.data ?? []).map((b: { account: string; amount: number }) => [b.account, Number(b.amount) || 0])
  );

  const pots: Pot[] = [];
  for (const row of potsRes.data ?? []) {
    try {
      const plain = JSON.parse(row.encrypted_data) as PotPlain;
      if (!plain?.label) continue;
      pots.push({
        ...plain,
        id: row.id,
        balance: byKey.get(potKey(row.id)) ?? 0,
      });
    } catch { /* skip unreadable */ }
  }

  // Also pull into the local cache so subsequent reads stay in sync.
  await runSync();
  return pots;
}
