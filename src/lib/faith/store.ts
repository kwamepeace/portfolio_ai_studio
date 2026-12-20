"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { localList, create as dbCreate, update as dbUpdate, remove as dbRemove } from "@/lib/data/repo";
import { ensurePulled } from "@/lib/data/sync";
import { useSyncedRefresh } from "@/lib/data/useSyncedRefresh";
import { parsePlain } from "@/lib/data/rows";
import type { Translation } from "./bible";
import { DEFAULT_HABITS } from "./habits";

/**
 * Everything in the faith module lives in one synced table, `faith`, with the
 * record type in the payload's `kind`:
 *   settings — one row: translation, reading plan, tithe rate, tracked habits
 *   day      — one row per date: habits ticked, chapters read, reflection
 *   prayer   — one row per prayer request, open or answered
 */

const TABLE = "faith";

export interface FaithSettings {
  kind: "settings";
  translation: Translation;
  planId: string;
  /** ISO date the plan started; day 1 is this date. */
  planStart: string;
  /** Tithe as a fraction of income, e.g. 0.1. */
  titheRate: number;
  habits: string[];
}

export interface FaithDay {
  kind: "day";
  date: string;
  habits: Record<string, boolean>;
  /** Chapters read, as "book:chapter". */
  read: string[];
  reflection?: string;
  gratitude?: string[];
  /** Did today's "one step" from the Daily Word. */
  actDone?: boolean;
}

export const PRAYER_CATEGORIES = ["Family", "Health", "Studies & work", "Finances", "Church", "Friends", "Nation", "Myself"] as const;
export type PrayerCategory = (typeof PRAYER_CATEGORIES)[number];

export interface Prayer {
  kind: "prayer";
  title: string;
  detail?: string;
  category: PrayerCategory;
  status: "open" | "answered";
  created: string;
  prayedCount: number;
  lastPrayed?: string;
  answeredAt?: string;
  /** The testimony: how God answered. */
  answer?: string;
}

type Stored<T> = T & { id: string };

/** The payload to persist: the row id lives in its own column, not the JSON. */
function withoutId<T extends object>(v: T): Omit<T, "id"> {
  const copy = { ...v } as T & { id?: string };
  delete copy.id;
  return copy;
}

export function todayIso(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function defaultSettings(): FaithSettings {
  return { kind: "settings", translation: "kjv", planId: "year", planStart: todayIso(), titheRate: 0.1, habits: DEFAULT_HABITS };
}

export const passageKey = (book: string, chapter: number) => `${book}:${chapter}`;

export function useFaith() {
  const [settings, setSettings] = useState<Stored<FaithSettings> | null>(null);
  const [days, setDaysState] = useState<Map<string, Stored<FaithDay>>>(new Map());
  // Two quick taps must each see the other's change, so writes read from a ref
  // that is updated synchronously rather than from the last render's state.
  const daysRef = useRef(new Map<string, Stored<FaithDay>>());
  const setDays = (m: Map<string, Stored<FaithDay>>) => { daysRef.current = m; setDaysState(m); };
  const [prayers, setPrayers] = useState<Stored<Prayer>[]>([]);
  const [loading, setLoading] = useState(true);
  // Creating a day row is async; two quick taps must not create it twice.
  const pendingDay = useRef(new Map<string, Promise<string>>());

  const load = useCallback(async () => {
    await ensurePulled(TABLE);
    const rows = await localList<{ encrypted_data: string }>(TABLE);
    let s: Stored<FaithSettings> | null = null;
    const d = new Map<string, Stored<FaithDay>>();
    const p: Stored<Prayer>[] = [];
    for (const row of rows) {
      const plain = parsePlain<FaithSettings | FaithDay | Prayer>(row);
      if (!plain) continue;
      if (plain.kind === "settings") s = { ...defaultSettings(), ...plain, id: row.id };
      else if (plain.kind === "day") {
        // Should a duplicate slip in from another device, keep the fuller one.
        const prev = d.get(plain.date);
        const score = (x: FaithDay) => Object.values(x.habits ?? {}).filter(Boolean).length + (x.read?.length ?? 0) + (x.reflection ? 1 : 0);
        if (!prev || score(plain) > score(prev)) d.set(plain.date, { ...plain, habits: plain.habits ?? {}, read: plain.read ?? [], id: row.id });
      } else if (plain.kind === "prayer") p.push({ ...plain, id: row.id });
    }
    p.sort((a, b) => (b.answeredAt ?? b.created).localeCompare(a.answeredAt ?? a.created));
    setSettings(s);
    setDays(d);
    setPrayers(p);
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);
  useSyncedRefresh([TABLE], load);

  const effective: FaithSettings = settings ?? defaultSettings();

  async function saveSettings(patch: Partial<FaithSettings>) {
    const next = { ...effective, ...patch, kind: "settings" as const };
    const plain = withoutId(next);
    if (settings) {
      setSettings({ ...next, id: settings.id });
      await dbUpdate(TABLE, settings.id, { encrypted_data: JSON.stringify(plain) });
    } else {
      const row = await dbCreate(TABLE, { encrypted_data: JSON.stringify(plain) });
      setSettings({ ...next, id: row.id });
    }
  }

  async function updateDay(date: string, change: (d: FaithDay) => FaithDay) {
    const known = daysRef.current.get(date);
    const current: FaithDay = known ?? { kind: "day", date, habits: {}, read: [] };
    const base = withoutId(current);
    const next = change({ ...base, habits: { ...base.habits }, read: [...base.read] });
    const existingId = known && known.id !== "pending" ? known.id : undefined;
    setDays(new Map(daysRef.current).set(date, { ...next, id: existingId ?? "pending" }));

    if (existingId) {
      await dbUpdate(TABLE, existingId, { encrypted_data: JSON.stringify(next) });
      return;
    }
    let pending = pendingDay.current.get(date);
    if (pending) {
      const id = await pending;
      await dbUpdate(TABLE, id, { encrypted_data: JSON.stringify(next) });
      return;
    }
    pending = dbCreate(TABLE, { encrypted_data: JSON.stringify(next) }).then((r) => r.id);
    pendingDay.current.set(date, pending);
    const id = await pending;
    const latest = daysRef.current.get(date);
    if (latest) setDays(new Map(daysRef.current).set(date, { ...latest, id }));
  }

  async function savePrayer(prayer: Prayer, id?: string) {
    if (id) {
      setPrayers((ps) => ps.map((p) => (p.id === id ? { ...prayer, id } : p)));
      await dbUpdate(TABLE, id, { encrypted_data: JSON.stringify(prayer) });
    } else {
      const row = await dbCreate(TABLE, { encrypted_data: JSON.stringify(prayer) });
      setPrayers((ps) => [{ ...prayer, id: row.id }, ...ps]);
    }
  }

  async function deletePrayer(id: string) {
    setPrayers((ps) => ps.filter((p) => p.id !== id));
    await dbRemove(TABLE, id);
  }

  return { loading, settings: effective, hasSettings: settings != null, days, prayers, saveSettings, updateDay, savePrayer, deletePrayer };
}

export type FaithStore = ReturnType<typeof useFaith>;

/** Consecutive days, ending today (or yesterday if today isn't done yet), where `hit` holds. */
export function streak(days: Map<string, FaithDay>, hit: (d: FaithDay) => boolean, from = new Date()): number {
  let n = 0;
  const d = new Date(from);
  const today = days.get(todayIso(d));
  if (!today || !hit(today)) d.setDate(d.getDate() - 1);
  for (;;) {
    const day = days.get(todayIso(d));
    if (!day || !hit(day)) break;
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}
