"use client";

import { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";

interface ContactInfo {
  phone: string;
  email: string;
  location: string;
  lat?: number;
  lng?: number;
  updated_at?: string;
}

const VAULT_LABEL = "__crm_contact_info__";

export default function CrmClient() {
  const [info, setInfo] = useState<ContactInfo>({ phone: "", email: "", location: "" });
  const [vaultId, setVaultId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [locLoading, setLocLoading] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const supabase = createClient();
      const { data } = await supabase.from("vault_items").select("*").eq("label", VAULT_LABEL).eq("item_type", "note").maybeSingle();
      if (data) {
        try {
          const plain = JSON.parse(data.encrypted_data) as ContactInfo;
          setInfo(plain);
          setVaultId(data.id);
        } catch { /* ignore */ }
      }
      setLoading(false);
    }
    load();
  }, []);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);

    const updated: ContactInfo = { ...info, updated_at: new Date().toISOString() };
    const supabase = createClient();

    if (vaultId) {
      await supabase.from("vault_items").update({ encrypted_data: JSON.stringify(updated) }).eq("id", vaultId);
    } else {
      const { data } = await supabase.from("vault_items").insert({
        item_type: "note",
        label: VAULT_LABEL,
        encrypted_data: JSON.stringify(updated),
        storage_path: null,
      }).select().single();
      if (data) setVaultId(data.id);
    }

    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  function getLocation() {
    if (!navigator.geolocation) return;
    setLocLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setInfo((prev) => ({
          ...prev,
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          location: `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`,
        }));
        setLocLoading(false);
      },
      () => setLocLoading(false)
    );
  }


  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Contacts</h1>
        <p className="admin-page-sub">Personal contact record &amp; geolocation</p>
      </div>

      <div style={{ maxWidth: 640 }}>
        {loading ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem", padding: "1.5rem" }}>
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="skeleton sk-line" style={{ width: `${80 - i * 15}%` }} />
            ))}
          </div>
        ) : (
          <div className="glass-card" style={{ padding: "2rem" }}>
            <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>

              <div>
                <label style={{ display: "block", color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: "0.5rem" }}>
                  <i className="fas fa-phone" style={{ marginRight: "0.4rem", color: "var(--primary)" }} />
                  Phone Number
                </label>
                <input
                  className="form-control"
                  placeholder="+233 XX XXX XXXX"
                  value={info.phone}
                  onChange={(e) => setInfo((f) => ({ ...f, phone: e.target.value }))}
                />
              </div>

              <div>
                <label style={{ display: "block", color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: "0.5rem" }}>
                  <i className="fas fa-envelope" style={{ marginRight: "0.4rem", color: "var(--secondary)" }} />
                  Email Address
                </label>
                <input
                  type="email"
                  className="form-control"
                  placeholder="your@email.com"
                  value={info.email}
                  onChange={(e) => setInfo((f) => ({ ...f, email: e.target.value }))}
                />
              </div>

              <div>
                <label style={{ display: "block", color: "var(--text-muted)", fontSize: "0.85rem", marginBottom: "0.5rem" }}>
                  <i className="fas fa-location-dot" style={{ marginRight: "0.4rem", color: "var(--accent)" }} />
                  Current Location
                </label>
                <div style={{ display: "flex", gap: "0.75rem" }}>
                  <input
                    className="form-control"
                    placeholder="City, Country or GPS coordinates"
                    value={info.location}
                    onChange={(e) => setInfo((f) => ({ ...f, location: e.target.value }))}
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={getLocation}
                    disabled={locLoading}
                    style={{ whiteSpace: "nowrap", padding: "0.8rem 1rem" }}
                    title="Use GPS"
                  >
                    {locLoading
                      ? <i className="fas fa-circle-notch fa-spin" />
                      : <i className="fas fa-crosshairs" />}
                  </button>
                </div>
                {info.lat && info.lng && (
                  <p style={{ marginTop: "0.5rem", fontSize: "0.8rem", color: "var(--text-muted)" }}>
                    GPS: {info.lat.toFixed(5)}, {info.lng.toFixed(5)}
                    {" · "}
                    <a
                      href={`https://maps.google.com/?q=${info.lat},${info.lng}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: "var(--primary)" }}
                    >
                      View on Maps
                    </a>
                  </p>
                )}
              </div>

              {info.updated_at && (
                <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                  Last saved: {new Date(info.updated_at).toLocaleString()}
                </p>
              )}

              <button type="submit" className="btn btn-primary" disabled={saving} style={{ alignSelf: "flex-start" }}>
                {saving ? (
                  <><i className="fas fa-circle-notch fa-spin" /> Saving…</>
                ) : saved ? (
                  <><i className="fas fa-check" /> Saved!</>
                ) : (
                  <><i className="fas fa-floppy-disk" /> Save</>
                )}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
