import { createClient } from "./client";
import { localList, create as dbCreate, update as dbUpdate } from "@/lib/data/repo";
import type { AccountKey } from "@/lib/types/finance";

/**
 * Retrieves the current authenticated user's ID.
 */
export async function getAuthenticatedUid(): Promise<string | null> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user?.id || null;
}

/**
 * Mutates and adjusts an account balance by a relative delta.
 * Handles both updating existing balances or inserting a fresh balance record.
 */
export async function adjustAccountBalance(
  account: AccountKey,
  delta: number
): Promise<number> {
  // Local-first: read/write the IndexedDB mirror; the sync engine reconciles
  // with Supabase. account_balances is addressed by its `account` field here.
  const balances = await localList<{ id: string; account: string; amount: number }>("account_balances");
  const existing = balances.find((b) => b.account === account);

  if (existing) {
    const nextAmount = (Number(existing.amount) || 0) + delta;
    await dbUpdate("account_balances", existing.id, { amount: nextAmount });
    return nextAmount;
  } else {
    // First record for this account: the delta IS the balance. Allow negatives
    // for consistency with the update path (the UI renders negative balances).
    const nextAmount = delta;
    await dbCreate("account_balances", { account, amount: nextAmount });
    return nextAmount;
  }
}
