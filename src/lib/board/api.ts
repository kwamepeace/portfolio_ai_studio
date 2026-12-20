import { localList, create as repoCreate, update as repoUpdate, remove as repoRemove } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import type { BoardCard, BoardCardPlain, BoardStatus } from "@/lib/types/board";

/**
 * Board data access — now local-first. Reads come from the IndexedDB mirror and
 * writes go through the offline repository (local write + queued sync). The
 * public API is unchanged, so BoardClient needs no edits and the board works
 * offline; the sync engine reconciles with Supabase when online.
 */

const TABLE = "board_cards";

interface BoardRowData {
  id: string;
  status: BoardStatus;
  position: number;
  encrypted_data: string;
  created_at?: string;
  updated_at?: string;
}

function parsePlain(raw: string): BoardCardPlain {
  try {
    return JSON.parse(raw) as BoardCardPlain;
  } catch {
    return { title: "[corrupt card]", priority: "medium" };
  }
}

function hydrate(r: BoardRowData): BoardCard {
  return {
    id: r.id,
    status: r.status,
    position: r.position,
    created_at: r.created_at ?? "",
    updated_at: r.updated_at ?? "",
    plain: parsePlain(r.encrypted_data),
  };
}

export async function listCards(): Promise<BoardCard[]> {
  await ensurePulled(TABLE); // cold-start: hydrate the local mirror once if empty
  const rows = await localList<BoardRowData>(TABLE);
  return rows.sort((a, b) => a.position - b.position).map(hydrate);
}

export async function createCard(
  status: BoardStatus,
  position: number,
  plain: BoardCardPlain
): Promise<BoardCard> {
  const row = await repoCreate<Omit<BoardRowData, "id">>(TABLE, {
    status,
    position,
    encrypted_data: JSON.stringify(plain),
  });
  return hydrate(row as BoardRowData);
}

export async function updateCard(
  id: string,
  patch: { status?: BoardStatus; position?: number; plain?: BoardCardPlain }
): Promise<void> {
  const update: Record<string, unknown> = {};
  if (patch.status !== undefined) update.status = patch.status;
  if (patch.position !== undefined) update.position = patch.position;
  if (patch.plain !== undefined) update.encrypted_data = JSON.stringify(patch.plain);
  await repoUpdate(TABLE, id, update);
}

export async function deleteCard(id: string): Promise<void> {
  await repoRemove(TABLE, id);
}

/** Persist new positions/status for a batch of cards (after a drag). */
export async function persistOrder(
  cards: { id: string; status: BoardStatus; position: number }[]
): Promise<void> {
  await Promise.all(cards.map((c) => updateCard(c.id, { status: c.status, position: c.position })));
}
