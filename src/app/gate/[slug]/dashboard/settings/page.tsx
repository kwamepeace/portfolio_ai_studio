import type { Metadata } from "next";
import SettingsClient from "./SettingsClient";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Settings</h1>
        <p className="admin-page-sub">Manage your preferences and data.</p>
      </div>
      <SettingsClient />
    </div>
  );
}
