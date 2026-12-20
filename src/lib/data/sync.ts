import { createClient } from "@/lib/supabase/client";
import { db, rowKey } from "./db";
import { applyServerRows, hasUnreadableLocalRows } from "./repo";
import { unseal } from "./crypto";

/**
 * Sync engine. Pushes the local mutation queue to Supabase, then pulls
 * rows changed since the last cursor (last-write-wins by `updated_at`). Triggered
 * on local writes (`lifeos:dirty`), reconnect, and tab focus. Emits `lifeos:synced`
 * after a successful pass.
 *
 * SYNCED_TABLES grows as data modules are migrated to the repository. Every
 * listed table must have an `updated_at` column for the pull cursor to work.
 */
const SYNCED_TABLES = [
  "board_cards",
  "transactions",
  "savings_transfers",
  "pots",
  "account_balances",
  "investments",
  "debts",
  "tasks",
  "journal",
  "earnings",
  "goals",
  "subscriptions",
  "budgets",
  "recurring",
  "faith",
  // vault_items intentionally excluded — the vault is coupled to Supabase
  // Storage (files / signed URLs) which can't be mirrored offline, so it
  // stays online-only.
];

// These tables are tiny and represent current state rather than an event log.
// A full refresh prevents an old cursor from hiding a pot/balance row after the
// browser loses or rebuilds part of its local IndexedDB mirror.
const FULL_REFRESH_TABLES = new Set(["pots", "account_balances"]);

let syncing = false;
let rerun = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let initialised = false;

function isOnline(): boolean {
  return typeof navigator === "undefined" || navigator.onLine;
}

export function scheduleSync(delay = 700): void {
  if (typeof window === "undefined") return;
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => void runSync(), delay);
}

export async function runSync(): Promise<void> {
  if (!isOnline()) return;
  if (syncing) {
    rerun = true;
    return;
  }
  syncing = true;
  try {
    await pushMutations();
    const changedTables = await pullAll();
    if (typeof window !== "undefined" && changedTables.length > 0) {
      window.dispatchEvent(new CustomEvent("lifeos:synced", { detail: { tables: changedTables } }));
    }
  } catch (err) {
    console.error("[LifeOS sync] sync cycle failed:", err);
  } finally {
    syncing = false;
    if (rerun) {
      rerun = false;
      scheduleSync(150);
    }
  }
}

// After this many failures, stop letting one mutation block the FIFO queue.
// Keep it queued, though: financial writes must never be silently discarded,
// and a later schema/RLS repair may make the exact same write valid.
const MAX_PUSH_TRIES = 25;

async function pushMutations(): Promise<void> {
  const supabase = createClient();

  // Fetch the authenticated user ID once. Injected into EVERY upsert payload so
  // RLS's `WITH CHECK (auth.uid() = user_id)` is always satisfied, regardless
  // of whether the payload originated as an insert or an update. Updates only
  // carry the patch (no user_id) and inserts predating this fix were also
  // missing it — without the injection, upsert falls back to NULL user_id and
  // RLS rejects with PostgreSQL error 42501.
  const { data: authData } = await supabase.auth.getUser();
  const uid = authData?.user?.id ?? null;

  if (!uid) {
    // No session → nothing to push. Avoid burning retries on auth-less attempts.
    console.warn("[LifeOS sync] push skipped — no authenticated user");
    return;
  }

  const muts = await db().mutations.orderBy("id").toArray();
  for (const m of muts) {
    try {
      if (m.op === "insert" || m.op === "update") {
        // Source the upsert payload from the full local row, not the queued
        // patch. The patch only carries the changed fields, so when the upsert
        // resolves to INSERT server-side (e.g. the original INSERT mutation
        // was lost or pre-dated the row ever reaching Supabase), required
        // NOT-NULL columns like `account` would be missing and Postgres would
        // reject with 23502. The local row is always the merged authoritative
        // record, so it satisfies both INSERT and UPDATE paths.
        const local = await db().rows.get(rowKey(m.table, m.rowId));
        let rowData: Record<string, unknown>;
        if (local && !local.deleted) {
          rowData = await unseal(local.data);
        } else {
          // Fall back to the queued payload if the local row vanished.
          rowData = m.payload ? await unseal(m.payload) : { id: m.rowId };
        }
        // Always stamp user_id so RLS WITH CHECK passes whether the upsert
        // resolves to INSERT or UPDATE server-side.
        const payload = { ...rowData, id: m.rowId, user_id: uid };
        const { error } = await supabase
          .from(m.table)
          .upsert(payload, { onConflict: "id" });
        if (error) throw error;
      } else {
        const { error } = await supabase.from(m.table).delete().eq("id", m.rowId);
        if (error) throw error;
      }
      await db().mutations.delete(m.id as number);
      const row = await db().rows.get(`${m.table}:${m.rowId}`);
      if (row?.dirty) {
        row.dirty = 0;
        await db().rows.put(row);
      }
    } catch (err) {
      const tries = (m.tries ?? 0) + 1;
      console.error(`[LifeOS sync] push failed — ${m.table}/${m.rowId} (op=${m.op}, tries=${tries}):`, err);
      // Quarantine poison-pill mutations without deleting them. Always
      // continue: an old schema-rejected pot balance must not block later
      // transaction rows, which are the durable financial ledger and can be
      // used to reconstruct the correct balance.
      if (tries >= MAX_PUSH_TRIES) {
        console.warn(`[LifeOS sync] retaining failed mutation for recovery: ${m.table}/${m.rowId}`);
        await db().mutations.update(m.id as number, { tries: MAX_PUSH_TRIES });
        continue;
      }
      await db().mutations.update(m.id as number, { tries });
      continue;
    }
  }
}

async function pullAll(): Promise<string[]> {
  const changed: string[] = [];
  for (const table of SYNCED_TABLES) {
    if (await pullTable(table)) changed.push(table);
  }
  return changed;
}

/** Returns true if the pull applied genuine content changes for this table. */
async function pullTable(table: string): Promise<boolean> {
  const supabase = createClient();
  const cursorRow = await db().meta.get(`cursor:${table}`);
  const needsRepair = await hasUnreadableLocalRows(table);
  const since = FULL_REFRESH_TABLES.has(table) || needsRepair ? undefined : cursorRow?.value;
  let query = supabase.from(table).select("*");
  if (since) query = query.gt("updated_at", since);
  const { data, error } = await query;
  if (error || !data || data.length === 0) return false;

  const rows = data as Array<Record<string, unknown> & { id: string; updated_at?: string }>;
  const changed = await applyServerRows(table, rows);

  let max = since ?? "";
  for (const r of rows) {
    const u = String(r.updated_at ?? "");
    if (u > max) max = u;
  }
  if (max) await db().meta.put({ key: `cursor:${table}`, value: max });
  return changed > 0;
}

/**
 * Refresh a table before reading it.
 *
 * This used to return early whenever a cursor existed, so after the very first
 * sync a page rendered from whatever the mirror happened to hold — changes made
 * on another device, or straight to the database, stayed invisible until some
 * later background sync happened to run.
 *
 * The pull is incremental (only rows newer than the cursor), so doing it on
 * every read costs one small query and keeps what you see live.
 */
export async function ensurePulled(table: string): Promise<void> {
  if (!isOnline()) return;
  await pullTable(table);
}

/** Wire the global sync triggers exactly once. Called from <SyncBridge/>. */
export function initSync(): void {
  if (initialised || typeof window === "undefined") return;
  initialised = true;
  window.addEventListener("lifeos:dirty", () => scheduleSync());
  window.addEventListener("online", () => void runSync());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void runSync();
  });
  void runSync();
}
