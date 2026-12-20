import { db, rowKey, type LocalRow } from "./db";
import { seal, unseal } from "./crypto";

/**
 * Local-first repository. Reads come from the IndexedDB mirror; writes update
 * the mirror immediately and enqueue a mutation for the sync engine to push.
 * After any write it dispatches `lifeos:dirty` so the sync engine can flush.
 *
 * No imports from ./sync — keeps the dependency graph acyclic. The sync engine
 * imports this module, not the other way around.
 */

type Row = Record<string, unknown>;

export type AtomicWriteOperation =
  | { op: "create"; table: string; data: Row; id?: string }
  | { op: "update"; table: string; id: string; patch: Row };

function genId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  // Extremely defensive fallback; secure contexts always have randomUUID.
  return `loc-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function notifyDirty(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("lifeos:dirty"));
}

/** All non-deleted rows for a table, with `id` merged in. */
export async function localList<T = Row>(table: string): Promise<(T & { id: string })[]> {
  const rows = await db().rows.where("[table+deleted]").equals([table, 0]).toArray();
  const out: (T & { id: string })[] = [];
  for (const r of rows) {
    const data = await unseal(r.data);
    out.push({ ...(data as T), id: r.id });
  }
  return out;
}

export async function localGet<T = Row>(table: string, id: string): Promise<(T & { id: string }) | null> {
  const r = await db().rows.get(rowKey(table, id));
  if (!r || r.deleted) return null;
  const data = await unseal(r.data);
  return { ...(data as T), id };
}

/** True once at least one row exists locally for the table. */
export async function hasLocal(table: string): Promise<boolean> {
  const count = await db().rows.where("table").equals(table).count();
  return count > 0;
}

/** Row content ignoring `updated_at`, stably stringified for change detection. */
function contentKey(o: Record<string, unknown>): string {
  const rest: Record<string, unknown> = {};
  for (const k of Object.keys(o)) if (k !== "updated_at") rest[k] = o[k];
  return JSON.stringify(rest, Object.keys(rest).sort());
}

function isUnreadableSealedRow(
  stored: Record<string, unknown>,
  unsealed: Record<string, unknown>
): boolean {
  return stored.__enc === 1 && Object.keys(unsealed).length === 0;
}

/** True when the IndexedDB rows exist but their local encryption key is gone. */
export async function hasUnreadableLocalRows(table: string): Promise<boolean> {
  const rows = await db().rows.where("[table+deleted]").equals([table, 0]).toArray();
  for (const row of rows) {
    const plain = await unseal(row.data);
    if (isUnreadableSealedRow(row.data, plain)) return true;
  }
  return false;
}

/**
 * Write authoritative server rows into the mirror (used by sync pull).
 * Rows with un-pushed local changes (`dirty`) are preserved — local wins until
 * its mutation is flushed, preventing pull from clobbering offline edits.
 * Returns the number of rows whose *content* changed (ignoring updated_at), so
 * the sync engine only signals a UI refresh for genuine remote changes — not
 * the echo of this device's own just-pushed writes.
 */
export async function applyServerRows(
  table: string,
  serverRows: Array<Row & { id: string; updated_at?: string }>
): Promise<number> {
  // Not wrapped in a Dexie transaction: seal() awaits Web Crypto, and awaiting a
  // non-Dexie promise inside a Dexie transaction would commit it prematurely.
  let changed = 0;
  for (const row of serverRows) {
    const key = rowKey(table, row.id);
    const local = await db().rows.get(key);
    const prev = local ? await unseal(local.data) : null;
    const unreadable = !!local && !!prev && isUnreadableSealedRow(local.data, prev);
    if (local?.dirty && !unreadable) continue; // preserve readable, un-pushed local changes
    if (!prev || contentKey(prev) !== contentKey(row)) changed++;
    const entry: LocalRow = {
      key,
      table,
      id: row.id,
      data: await seal(row),
      updated_at: String(row.updated_at ?? nowIso()),
      deleted: 0,
      dirty: 0,
    };
    await db().rows.put(entry);
  }
  return changed;
}

export async function create<T extends Row>(table: string, data: T): Promise<T & { id: string }> {
  const id = genId();
  const updated_at = nowIso();
  const row = { ...data, id, updated_at } as T & { id: string; updated_at: string };
  const sealed = await seal(row);
  await db().rows.put({ key: rowKey(table, id), table, id, data: sealed, updated_at, deleted: 0, dirty: 1 });
  await db().mutations.add({ table, op: "insert", rowId: id, payload: sealed, createdAt: updated_at, tries: 0 });
  notifyDirty();
  return row;
}

export async function update<T extends Row>(table: string, id: string, patch: Partial<T>): Promise<void> {
  const key = rowKey(table, id);
  const existing = await db().rows.get(key);
  const updated_at = nowIso();
  const prevData = existing ? await unseal(existing.data) : { id };
  const merged = { ...prevData, ...patch, id, updated_at };
  await db().rows.put({ key, table, id, data: await seal(merged), updated_at, deleted: 0, dirty: 1 });
  // Include `id` so the push-side upsert targets the right row.
  await db().mutations.add({ table, op: "update", rowId: id, payload: await seal({ id, ...patch, updated_at }), createdAt: updated_at, tries: 0 });
  notifyDirty();
}

export async function remove(table: string, id: string): Promise<void> {
  const key = rowKey(table, id);
  const updated_at = nowIso();
  const existing = await db().rows.get(key);
  if (existing) {
    existing.deleted = 1;
    existing.dirty = 1;
    existing.updated_at = updated_at;
    await db().rows.put(existing);
  }
  await db().mutations.add({ table, op: "delete", rowId: id, payload: null, createdAt: updated_at, tries: 0 });
  notifyDirty();
}

/**
 * Commit a related group of local rows and queued mutations together.
 *
 * Money transfers must never leave IndexedDB with only one ledger leg or only
 * one balance updated. Crypto work is deliberately completed before opening
 * the Dexie transaction, keeping the actual database transaction short.
 */
export async function atomicWrite(operations: AtomicWriteOperation[]): Promise<string[]> {
  const updated_at = nowIso();
  const preparedRows: LocalRow[] = [];
  const preparedMutations: Array<{
    table: string;
    op: "insert" | "update";
    rowId: string;
    payload: Record<string, unknown>;
    createdAt: string;
    tries: number;
  }> = [];
  const ids: string[] = [];

  for (const operation of operations) {
    const id = operation.op === "create" ? (operation.id ?? genId()) : operation.id;
    const key = rowKey(operation.table, id);
    const existing = operation.op === "update" ? await db().rows.get(key) : null;
    const previous = existing ? await unseal(existing.data) : {};
    const data = operation.op === "create"
      ? { ...operation.data, id, updated_at }
      : { ...previous, ...operation.patch, id, updated_at };
    const sealed = await seal(data);

    preparedRows.push({
      key,
      table: operation.table,
      id,
      data: sealed,
      updated_at,
      deleted: 0,
      dirty: 1,
    });
    preparedMutations.push({
      table: operation.table,
      op: operation.op === "create" ? "insert" : "update",
      rowId: id,
      payload: sealed,
      createdAt: updated_at,
      tries: 0,
    });
    ids.push(id);
  }

  const database = db();
  await database.transaction("rw", database.rows, database.mutations, async () => {
    await database.rows.bulkPut(preparedRows);
    await database.mutations.bulkAdd(preparedMutations);
  });
  notifyDirty();
  return ids;
}
