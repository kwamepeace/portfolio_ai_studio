"use client";

import { useEffect, useRef } from "react";

/**
 * Re-runs `onRefresh` when the sync engine pulls genuine remote changes to any
 * of the given tables (multi-device / cron updates). Local-write echoes don't
 * fire it — `applyServerRows` only reports real content changes — so this won't
 * flash on the user's own edits.
 */
export function useSyncedRefresh(tables: string[], onRefresh: () => void): void {
  const cbRef = useRef(onRefresh);
  cbRef.current = onRefresh;
  const tablesKey = tables.join(",");

  useEffect(() => {
    const want = new Set(tablesKey.split(",").filter(Boolean));
    const handler = (e: Event) => {
      const changed = (e as CustomEvent<{ tables?: string[] }>).detail?.tables ?? [];
      if (changed.some((t) => want.has(t))) cbRef.current();
    };
    window.addEventListener("lifeos:synced", handler);
    return () => window.removeEventListener("lifeos:synced", handler);
  }, [tablesKey]);
}
