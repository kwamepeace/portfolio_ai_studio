"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { initSync, scheduleSync } from "@/lib/data/sync";

/**
 * Boots the offline sync engine for the dashboard. Wires the reconnect / focus /
 * local-write triggers and runs an initial sync. Also re-syncs on every SPA
 * navigation so each page always reflects the latest Supabase state. Renders nothing.
 */
export default function SyncBridge() {
  useEffect(() => {
    initSync();
  }, []);

  const pathname = usePathname();
  useEffect(() => {
    scheduleSync(300);
  }, [pathname]);

  return null;
}
