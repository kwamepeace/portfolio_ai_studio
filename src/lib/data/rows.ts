/**
 * Reading JSON payloads out of table rows.
 *
 * Every Life OS table stores its record as a JSON string in `encrypted_data`.
 * A row that won't parse is skipped rather than thrown on: one corrupt record
 * should never blank a whole page. This is the single home for that policy.
 */

export interface PayloadRow {
  encrypted_data: string;
}

/** Parse one row's payload, or null if it can't be read. */
export function parsePlain<P>(row: PayloadRow): P | null {
  try {
    return JSON.parse(row.encrypted_data) as P;
  } catch {
    return null;
  }
}

/** Parse a table of rows, dropping any that can't be read. */
export function parseRows<R extends PayloadRow, P>(rows: R[]): { row: R; plain: P }[] {
  const out: { row: R; plain: P }[] = [];
  for (const row of rows) {
    const plain = parsePlain<P>(row);
    if (plain !== null) out.push({ row, plain });
  }
  return out;
}

/** Parse and project in one pass; return null from `map` to drop a row. */
export function mapRows<R extends PayloadRow, P, T>(
  rows: R[],
  map: (plain: P, row: R) => T | null
): T[] {
  const out: T[] = [];
  for (const row of rows) {
    const plain = parsePlain<P>(row);
    if (plain === null) continue;
    const mapped = map(plain, row);
    if (mapped !== null) out.push(mapped);
  }
  return out;
}
