"use client";

import { useState, useEffect, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { enablePush } from "@/lib/push/client";
import { applyServerRows } from "@/lib/data/repo";
import { runSync } from "@/lib/data/sync";
import InstallApp from "@/components/admin/InstallApp";
import { ThemePicker } from "@/components/admin/ThemeSwitcher";
import { SettingsGroup, SettingsRow, SettingsSwitch } from "@/components/admin/settings/SettingsList";

type NotifPrefs = { timeblock: boolean; due: boolean; agenda: boolean };

const TABLES = ["transactions", "investments", "debts", "tasks", "journal", "earnings"] as const;

const REMINDERS = [
  ["timeblock", "clock", "Time-block reminders", "When a scheduled card's start time arrives"],
  ["due", "calendar-day", "Due-date reminders", "Morning alert for cards due today"],
  ["agenda", "list-check", "Daily agenda", "A morning summary of today's tasks"],
] as const;

function timeAgo(d: Date): string {
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export default function SettingsClient() {
  const router = useRouter();
  const { slug } = useParams<{ slug: string }>();
  const supabase = createClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [email, setEmail] = useState("");

  const [prefs, setPrefs] = useState<NotifPrefs>({ timeblock: true, due: true, agenda: true });
  const [pushState, setPushState] = useState<"on" | "off" | "blocked" | "unsupported">("off");
  const [pushStatus, setPushStatus] = useState("");

  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [dataStatus, setDataStatus] = useState("");

  useEffect(() => {
    (async () => {
      const sb = createClient();
      const [{ data: auth }, { data }] = await Promise.all([
        sb.auth.getUser(),
        sb.from("notification_prefs").select("timeblock, due, agenda").maybeSingle(),
      ]);
      setEmail(auth.user?.email ?? "");
      if (data) setPrefs({ timeblock: data.timeblock, due: data.due, agenda: data.agenda });
    })();

    if (typeof Notification === "undefined" || !("PushManager" in window)) setPushState("unsupported");
    else if (Notification.permission === "granted") setPushState("on");
    else if (Notification.permission === "denied") setPushState("blocked");

    const onSynced = () => setLastSync(new Date());
    window.addEventListener("lifeos:synced", onSynced);
    return () => window.removeEventListener("lifeos:synced", onSynced);
  }, []);

  async function savePrefs(next: NotifPrefs) {
    setPrefs(next);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    await supabase.from("notification_prefs").upsert(
      { user_id: user.id, ...next, updated_at: new Date().toISOString() },
      { onConflict: "user_id" }
    );
  }

  async function handleEnablePush() {
    setPushStatus("Enabling…");
    const res = await enablePush();
    if (res.ok) { setPushState("on"); setPushStatus(""); }
    else if (res.reason === "unsupported") setPushStatus("On iPhone, add Life OS to your Home Screen first.");
    else if (res.reason === "denied") { setPushState("blocked"); setPushStatus(""); }
    else if (res.reason === "no-key") setPushStatus("Push isn't configured on the server yet.");
    else setPushStatus(`Couldn't enable: ${res.message ?? "unknown error"}`);
  }

  async function handleSync() {
    if (!navigator.onLine) { setDataStatus("You're offline. Changes will sync when you reconnect."); return; }
    setSyncing(true);
    setDataStatus("");
    await runSync();
    setLastSync(new Date());
    setSyncing(false);
  }

  async function handleExport() {
    setExporting(true);
    setDataStatus("");
    try {
      const results = await Promise.all(TABLES.map((t) => supabase.from(t).select("*")));
      const exportData: Record<string, unknown> = { exportDate: new Date().toISOString() };
      TABLES.forEach((t, i) => { exportData[t] = results[i].data; });

      const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `life_os_backup_${new Date().toISOString().split("T")[0]}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      console.error("Export failed", err);
      setDataStatus("Couldn't create the backup.");
    } finally {
      setExporting(false);
    }
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!window.confirm("Restore this backup? Records in it replace the matching records here.")) {
      e.target.value = "";
      return;
    }
    setImporting(true);
    setDataStatus("Reading backup…");
    try {
      const data = JSON.parse(await file.text());
      const { data: authData } = await supabase.auth.getUser();
      const user = authData?.user;
      let total = 0;

      for (const table of TABLES) {
        const rows = data[table];
        if (!Array.isArray(rows) || rows.length === 0) continue;
        setDataStatus(`Restoring ${table} (${rows.length})…`);
        if (user) {
          for (let i = 0; i < rows.length; i += 100) {
            const batch = rows.slice(i, i + 100).map((r: Record<string, unknown>) => ({ ...r, user_id: user.id }));
            await supabase.from(table).upsert(batch, { onConflict: "id" });
          }
        }
        await applyServerRows(table, rows);
        total += rows.length;
      }

      await runSync();
      setLastSync(new Date());
      setDataStatus(`Restored ${total} records.`);
    } catch (err) {
      console.error("Import failed", err);
      setDataStatus(`Restore failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  }

  async function handleSignOut() {
    if (!window.confirm("Sign out of Life OS?")) return;
    await supabase.auth.signOut();
    router.push(`/gate/${slug}`);
  }

  const initials = (email.split("@")[0] || "LO").slice(0, 2).toUpperCase();

  const pushSub = pushStatus || {
    on: "On for this browser",
    off: "Off. Tap to allow notifications.",
    blocked: "Blocked. Allow notifications in your browser's site settings.",
    unsupported: "This browser can't receive notifications.",
  }[pushState];

  return (
    <div className="os-set">
      <div className="os-set-profile">
        <span className="os-set-avatar">{initials}</span>
        <span className="os-set-text">
          <span className="os-set-title">{email || "Signed in"}</span>
          <span className="os-set-sub">Life OS · Web</span>
        </span>
      </div>

      <SettingsGroup title="Appearance">
        <div className="os-set-block">
          <ThemePicker />
        </div>
      </SettingsGroup>


      <SettingsGroup
        title="Notifications"
      >
        {(
          <SettingsRow
            icon="bell"
            tone="#0a84ff"
            title="Notifications on this device"
            sub={pushSub}
            onClick={pushState === "off" ? handleEnablePush : undefined}
            trailing={pushState === "on" ? <i className="fas fa-circle-check os-set-ok" /> : undefined}
            chevron={pushState === "off"}
          />
        )}
        {REMINDERS.map(([key, icon, label, desc]) => (
          <SettingsRow
            key={key}
            asLabel
            icon={icon}
            tone="#0a84ff"
            title={label}
            sub={desc}
            trailing={<SettingsSwitch label={label} checked={prefs[key]} onChange={(v) => savePrefs({ ...prefs, [key]: v })} />}
          />
        ))}
      </SettingsGroup>

      <SettingsGroup
        title="Data & sync"
        note={dataStatus || "Backups are plain JSON, readable by anyone who has the file. Keep them somewhere private."}
      >
        <SettingsRow
          icon="arrows-rotate"
          tone="#0ea5a4"
          title="Sync now"
          sub={syncing ? "Syncing…" : lastSync ? `Last synced ${timeAgo(lastSync)}` : "Syncs automatically when you're online"}
          onClick={handleSync}
          disabled={syncing}
          trailing={syncing ? <i className="fas fa-spinner fa-spin os-set-muted" /> : undefined}
        />
        <SettingsRow
          icon="download"
          tone="#2457f5"
          title="Back up data"
          sub="Finances, journal and tasks as one JSON file"
          onClick={handleExport}
          disabled={exporting}
          trailing={exporting ? <i className="fas fa-spinner fa-spin os-set-muted" /> : undefined}
          chevron={!exporting}
        />
        <SettingsRow
          icon="upload"
          tone="#f59e0b"
          title="Restore from backup"
          sub="Import a Life OS .json backup"
          onClick={() => fileInputRef.current?.click()}
          disabled={importing}
          trailing={importing ? <i className="fas fa-spinner fa-spin os-set-muted" /> : undefined}
          chevron={!importing}
        />
        <input
          type="file"
          accept=".json,application/json"
          ref={fileInputRef}
          hidden
          onChange={handleImportFile}
        />
      </SettingsGroup>

      <InstallApp />

      <SettingsGroup title="Account">
        <SettingsRow icon="envelope" tone="#6b7489" title="Email" sub={email || "—"} />
        <SettingsRow icon="right-from-bracket" tone="#e5484d" title="Sign out" onClick={handleSignOut} danger />
      </SettingsGroup>

      <SettingsGroup title="About">
        <SettingsRow icon="circle-info" tone="#6b7489" title="Version" sub="Website · the Android app is native, with its own version" />
      </SettingsGroup>
    </div>
  );
}
