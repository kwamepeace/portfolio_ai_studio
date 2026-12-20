import Dexie, { type Table } from "dexie";

/**
 * Local-first IndexedDB store (Dexie) backing the offline data layer.
 *
 * - `rows`     — a mirror of synced Supabase rows, keyed by `${table}:${id}`.
 * - `mutations`— an ordered queue of local writes awaiting push to Supabase.
 * - `meta`     — key/value store for per-table sync cursors.
 *
 * Instantiated lazily (browser only) so it never runs during SSR / build.
 */

export interface LocalRow {
  key: string; // `${table}:${id}`
  table: string;
  id: string;
  data: Record<string, unknown>; // the full row object as synced
  updated_at: string; // ISO timestamp — sync watermark
  deleted: number; // 0 | 1 (Dexie indexes numbers, not booleans)
  dirty: number; // 0 | 1 — has local changes not yet pushed
}

export type MutationOp = "insert" | "update" | "delete";

export interface Mutation {
  id?: number; // auto-increment
  table: string;
  op: MutationOp;
  rowId: string;
  payload: Record<string, unknown> | null;
  createdAt: string;
  tries: number;
}

export interface MetaEntry {
  key: string;
  value: string;
}

class LifeOsDB extends Dexie {
  rows!: Table<LocalRow, string>;
  mutations!: Table<Mutation, number>;
  meta!: Table<MetaEntry, string>;

  constructor() {
    super("lifeos");
    this.version(1).stores({
      rows: "key, table, updated_at, [table+deleted]",
      mutations: "++id, table, createdAt",
      meta: "key",
    });
  }
}

let _db: LifeOsDB | null = null;

/** Returns the singleton Dexie instance (created on first call, browser only). */
export function db(): LifeOsDB {
  if (!_db) _db = new LifeOsDB();
  return _db;
}

export function rowKey(table: string, id: string): string {
  return `${table}:${id}`;
}
