"use client";

import { useState, useEffect, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  isEnvelope, saltOf, newSalt, encryptPayload, decryptPayload, verifyKey,
  CHECK_LABEL, isInternalLabel, deriveKeyAndCheck, checkRow, readCheckRow, passphraseCandidates,
} from "@/lib/vaultCrypto";
import type { VaultItemRow, VaultPasswordPlain } from "@/lib/types/finance";
import Sheet from "@/components/admin/Sheet";
import NoteEditor from "@/components/admin/NoteEditor";
import NoteView, { notePreview } from "@/components/admin/NoteView";

type ItemType = VaultItemRow["item_type"];

interface VaultItem { row: VaultItemRow; decrypted: string }

interface FileMeta {
  fileName: string;
  fileSize: number;
  fileType: string;
}

const TYPE_ICONS: Record<ItemType, string> = {
  document: "fas fa-file-lines",
  password: "fas fa-key",
  note: "fas fa-note-sticky",
};

const TYPE_COLORS: Record<ItemType, string> = {
  document: "var(--primary)",
  password: "var(--secondary)",
  note: "#f59e0b",
};

function getFileIconAndColor(fileName: string, fileType: string): { icon: string; color: string } {
  const ext = fileName.split('.').pop()?.toLowerCase();
  
  if (fileType.startsWith("audio/") || ["mp3", "wav", "m4a", "ogg", "aac", "flac"].includes(ext || "")) {
    return { icon: "fas fa-file-audio", color: "#ec4899" }; // pink for audio/voice notes
  }
  if (fileType === "application/pdf" || ext === "pdf") {
    return { icon: "fas fa-file-pdf", color: "#ef4444" }; // red for pdfs
  }
  if (["doc", "docx", "txt", "rtf", "odt"].includes(ext || "")) {
    return { icon: "fas fa-file-word", color: "#3b82f6" }; // blue for word/docs
  }
  if (["xls", "xlsx", "csv", "ods"].includes(ext || "")) {
    return { icon: "fas fa-file-excel", color: "#10b981" }; // green for spreadsheets
  }
  if (fileType.startsWith("image/") || ["jpg", "jpeg", "png", "gif", "webp", "svg"].includes(ext || "")) {
    return { icon: "fas fa-file-image", color: "#8b5cf6" }; // purple for images
  }
  return { icon: "fas fa-file", color: "var(--text-muted)" };
}

export default function VaultClient() {
  const [items, setItems] = useState<VaultItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeType, setActiveType] = useState<ItemType>("password");
  const [showForm, setShowForm] = useState(false);
  const [label, setLabel] = useState("");
  const [pwForm, setPwForm] = useState<VaultPasswordPlain>({ site: "", username: "", password: "", notes: "" });
  const [noteContent, setNoteContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [revealId, setRevealId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // New storage upload states
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [signedUrlsLoading, setSignedUrlsLoading] = useState<Record<string, boolean>>({});

  // Passphrase-derived key, kept in memory only — never stored, never sent.
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const [vaultSalt, setVaultSalt] = useState<string | null>(null);
  const [hasEncrypted, setHasEncrypted] = useState(false);
  const [passphrase, setPassphrase] = useState("");
  const [passphraseConfirm, setPassphraseConfirm] = useState("");
  const [unlockError, setUnlockError] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [unlockNote, setUnlockNote] = useState("");
  // The stored passphrase check, when this vault has one (shared with the app).
  const [vaultCheck, setVaultCheck] = useState<{ salt: string; check: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const supabase = createClient();
    const { data } = await supabase.from("vault_items").select("*").order("created_at", { ascending: false });
    if (!data) { setLoading(false); return; }

    const rows = data as VaultItemRow[];
    const encryptedRow = rows.find((r) => isEnvelope(r.encrypted_data));
    const checkRowData = rows.find((r) => r.label === CHECK_LABEL);
    const check = checkRowData ? readCheckRow(checkRowData.encrypted_data) : null;
    setVaultCheck(check);
    setHasEncrypted(!!encryptedRow || !!check);

    // The check row pins the vault's salt; failing that, every envelope carries it.
    if (check) setVaultSalt(check.salt);
    else if (encryptedRow) setVaultSalt(saltOf(encryptedRow.encrypted_data));

    const result: VaultItem[] = [];
    for (const row of rows) {
      if (isInternalLabel(row.label)) continue;   // the check and contact details, not entries
      let decrypted = "";
      if (isEnvelope(row.encrypted_data)) {
        const plain = await decryptPayload<unknown>(row.encrypted_data, vaultKey);
        // Locked rows still list — the label is plaintext — but reveal nothing.
        decrypted = plain === null
          ? ""
          : typeof plain === "string" ? plain : JSON.stringify(plain);
      } else {
        decrypted = row.encrypted_data;   // legacy plaintext, any shape
      }
      result.push({ row, decrypted });
    }
    setItems(result);
    setLoading(false);
  }, [vaultKey]);

  useEffect(() => { load(); }, [load]);

  const resetForm = () => {
    setLabel("");
    setPwForm({ site: "", username: "", password: "", notes: "" });
    setNoteContent("");
    setSelectedFile(null);
    setEditId(null);
  };

  const startEditNote = (row: VaultItemRow, decrypted: string) => {
    setEditId(row.id);
    setLabel(row.label);
    setNoteContent(decrypted);
    setActiveType("note");
    setShowForm(true);
  };

  const copyNote = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1500);
    } catch {
      alert("Couldn't copy to clipboard.");
    }
  };

  const fetchSignedUrl = async (storagePath: string, itemId: string) => {
    if (signedUrls[itemId]) return signedUrls[itemId];
    
    setSignedUrlsLoading(prev => ({ ...prev, [itemId]: true }));
    const supabase = createClient();
    const { data, error } = await supabase.storage
      .from("vault")
      .createSignedUrl(storagePath, 3600); // 1 hour expiration
      
    setSignedUrlsLoading(prev => ({ ...prev, [itemId]: false }));
    
    if (error) {
      console.error("Error creating signed URL:", error);
      return null;
    }
    
    if (data?.signedUrl) {
      setSignedUrls(prev => ({ ...prev, [itemId]: data.signedUrl }));
      return data.signedUrl;
    }
    return null;
  };

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);

    let content: string;
    let storagePath: string | null = null;
    const supabase = createClient();

    if (activeType === "password") {
      content = JSON.stringify(pwForm);
    } else if (activeType === "document" && selectedFile) {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) {
        alert("You must be logged in to upload files.");
        setSaving(false);
        return;
      }

      const uniqueId = Math.random().toString(36).substring(2, 11);
      const sanitizedName = selectedFile.name.replace(/[^a-zA-Z0-9.-]/g, "_");
      const path = `${user.id}/${uniqueId}_${sanitizedName}`;

      const { error: uploadError } = await supabase.storage
        .from("vault")
        .upload(path, selectedFile, {
          cacheControl: "3600",
          upsert: false
        });

      if (uploadError) {
        console.error("Storage upload error:", uploadError);
        alert(`Failed to upload file: ${uploadError.message}`);
        setSaving(false);
        return;
      }

      storagePath = path;
      content = JSON.stringify({
        fileName: selectedFile.name,
        fileSize: selectedFile.size,
        fileType: selectedFile.type || "application/octet-stream"
      });
    } else {
      content = noteContent;
    }

    // Passwords and notes are the entries worth protecting from the server.
    // Document metadata stays plain so the list is readable while locked; the
    // file itself lives in Storage behind RLS.
    if (activeType === "password" || activeType === "note") {
      if (!vaultKey || !vaultSalt) {
        alert("Unlock the vault first — passwords and notes are encrypted before saving.");
        setSaving(false);
        return;
      }
      const plain: unknown = activeType === "password" ? pwForm : noteContent;
      content = await encryptPayload(plain, vaultKey, vaultSalt);
    }

    if (editId) {
      await supabase
        .from("vault_items")
        .update({ label, encrypted_data: content })
        .eq("id", editId);
    } else {
      await supabase.from("vault_items").insert({
        item_type: activeType,
        label,
        encrypted_data: content,
        storage_path: storagePath,
      });
    }

    resetForm();
    setShowForm(false);
    setSaving(false);
    await load();
  }

  async function handleDelete(id: string, storagePath?: string | null) {
    const supabase = createClient();

    if (storagePath) {
      const { error: storageDeleteError } = await supabase.storage
        .from("vault")
        .remove([storagePath]);
      if (storageDeleteError) {
        console.error("Failed to delete file from storage:", storageDeleteError);
      }
      
      setSignedUrls(prev => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }

    await supabase.from("vault_items").delete().eq("id", id);
    await load();
  }

  const filtered = items.filter((i) => i.row.item_type === activeType);

  /** Derive the key from the passphrase. Verified against a real row so a typo
   *  fails here rather than silently producing unreadable entries. */
  async function unlock(e: React.FormEvent) {
    e.preventDefault();
    if (!passphrase) return;
    setUnlocking(true);
    setUnlockError("");

    setUnlockNote("");
    const supabase = createClient();
    const saveCheck = (salt: string, check: string) =>
      supabase.from("vault_items").insert({ item_type: "note", label: CHECK_LABEL, encrypted_data: checkRow(salt, check), storage_path: null });

    try {
      if (hasEncrypted) {
        const salt = vaultSalt;
        if (!salt) { setUnlockError("Could not read the vault's salt."); return; }
        const sample = items.find((i) => isEnvelope(i.row.encrypted_data));
        // Each try is 250,000 rounds, so only what was typed and its few likeliest slips.
        for (const candidate of passphraseCandidates(passphrase)) {
          const { key, check } = await deriveKeyAndCheck(candidate, salt);
          const ok = vaultCheck
            ? check === vaultCheck.check
            : !sample || await verifyKey(sample.row.encrypted_data, key);
          if (!ok) continue;
          if (!vaultCheck) { await saveCheck(salt, check); setVaultCheck({ salt, check }); }
          if (candidate !== passphrase) {
            setUnlockNote("Unlocked. Your passphrase is saved slightly differently from what you typed (a capital first letter or a space).");
          }
          setVaultKey(key);
          setPassphrase("");
          return;
        }
        setUnlockError("That passphrase does not match this vault. It is case-sensitive: check capital letters.");
        return;
      } else {
        // First time: this passphrase becomes the vault's, so confirm it.
        if (passphrase.length < 8) { setUnlockError("Use at least 8 characters."); return; }
        if (passphrase !== passphraseConfirm) { setUnlockError("The two entries do not match."); return; }
        const salt = newSalt();
        const { key, check } = await deriveKeyAndCheck(passphrase, salt);
        await saveCheck(salt, check);
        setVaultCheck({ salt, check });
        setVaultSalt(salt);
        setVaultKey(key);
      }
      setPassphrase("");
      setPassphraseConfirm("");
    } finally {
      setUnlocking(false);
    }
  }

  const locked = !vaultKey;

  return (
    <div className="admin-page">
      <div className="admin-page-header">
        <h1 className="lg-large-title">Vault</h1>
        <p className="admin-page-sub">Passwords, notes &amp; documents</p>
      </div>

      {!locked && unlockNote && (
        <p className="vault-lock-error" role="status">
          <i className="fas fa-circle-info" /> {unlockNote}
        </p>
      )}

      {locked && (
        <div className="glass-card vault-lock">
          <div className="vault-lock-head">
            <i className="fas fa-lock" />
            <div>
              <h3>{hasEncrypted ? "Vault locked" : "Set a vault passphrase"}</h3>
              <p>
                {hasEncrypted
                  ? "Passwords and notes are encrypted in your browser. Enter your passphrase to read them."
                  : "Passwords and notes get encrypted before they leave this device, so the server stores ciphertext it cannot read."}
              </p>
            </div>
          </div>

          <form onSubmit={unlock} className="vault-lock-form">
            <input
              type="password"
              className="form-control"
              placeholder={hasEncrypted ? "Vault passphrase" : "Choose a passphrase (8+ characters)"}
              value={passphrase}
              onChange={(e) => { setPassphrase(e.target.value); setUnlockError(""); }}
              autoComplete={hasEncrypted ? "current-password" : "new-password"}
            />
            {!hasEncrypted && (
              <input
                type="password"
                className="form-control"
                placeholder="Confirm passphrase"
                value={passphraseConfirm}
                onChange={(e) => { setPassphraseConfirm(e.target.value); setUnlockError(""); }}
                autoComplete="new-password"
              />
            )}
            <button type="submit" className="btn btn-primary" disabled={unlocking || !passphrase}>
              {unlocking
                ? <><i className="fas fa-circle-notch fa-spin" style={{ marginRight: "0.4rem" }} />Deriving…</>
                : hasEncrypted ? "Unlock" : "Set passphrase"}
            </button>
          </form>

          {unlockError && (
            <p className="vault-lock-error">
              <i className="fas fa-triangle-exclamation" /> {unlockError}
            </p>
          )}

          <p className="vault-lock-warn">
            <i className="fas fa-circle-info" /> This passphrase never leaves your browser. Only a
            one-way check is kept with the vault, so every device can confirm it is typed right; it
            cannot reveal the passphrase, and the passphrase cannot be reset. Lose it and the
            encrypted entries are unrecoverable. Documents and their filenames stay readable while locked.
          </p>
        </div>
      )}

      {/* Type tabs */}
      <div style={{ display: "flex", gap: "0.75rem", marginBottom: "1.5rem", flexWrap: "wrap" }}>
        {(["password", "document", "note"] as ItemType[]).map((t) => (
          <button
            key={t}
            onClick={() => { setActiveType(t); resetForm(); setShowForm(false); }}
            style={{
              display: "flex", alignItems: "center", gap: "0.5rem",
              padding: "0.6rem 1.25rem", borderRadius: 100,
              border: `1px solid ${activeType === t ? TYPE_COLORS[t] : "var(--border)"}`,
              background: activeType === t ? `${TYPE_COLORS[t]}22` : "transparent",
              color: activeType === t ? TYPE_COLORS[t] : "var(--text-muted)",
              cursor: "pointer", fontSize: "0.9rem", transition: "all 0.2s",
            }}
          >
            <i className={TYPE_ICONS[t]} />
            {t.charAt(0).toUpperCase() + t.slice(1)}s
          </button>
        ))}
        <button
          onClick={() => { resetForm(); setShowForm((s) => !s); }}
          className="btn btn-primary"
          style={{ marginLeft: "auto", padding: "0.6rem 1.25rem", fontSize: "0.9rem" }}
        >
          <i className={`fas fa-${showForm ? "xmark" : "plus"}`} /> {showForm ? "Cancel" : "Add"}
        </button>
      </div>

      {/* Add form (bottom-sheet) */}
      <Sheet
        open={showForm}
        onClose={() => { setShowForm(false); resetForm(); }}
        title={`${editId ? "Edit" : "New"} ${activeType.charAt(0).toUpperCase() + activeType.slice(1)}`}
      >
          <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            <input className="form-control" placeholder="Label / Name" value={label} onChange={(e) => setLabel(e.target.value)} required />
            
            {activeType === "document" ? (
              <div 
                onDragOver={(e) => { e.preventDefault(); setIsDragOver(true); }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragOver(false);
                  const files = e.dataTransfer.files;
                  if (files && files.length > 0) {
                    const file = files[0];
                    setSelectedFile(file);
                    if (!label) {
                      setLabel(file.name.replace(/\.[^/.]+$/, ""));
                    }
                  }
                }}
                style={{
                  border: isDragOver ? "2px dashed var(--primary)" : "2px dashed var(--border)",
                  borderRadius: "var(--a-radius)",
                  padding: "2rem",
                  textAlign: "center",
                  background: isDragOver ? "rgba(var(--primary-rgb), 0.05)" : "transparent",
                  cursor: "pointer",
                  transition: "all 0.2s ease-in-out",
                  marginBottom: "1rem"
                }}
                onClick={() => {
                  const input = document.getElementById("file-upload-input");
                  if (input) input.click();
                }}
              >
                <input 
                  id="file-upload-input"
                  type="file" 
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const files = e.target.files;
                    if (files && files.length > 0) {
                      const file = files[0];
                      setSelectedFile(file);
                      if (!label) {
                        setLabel(file.name.replace(/\.[^/.]+$/, ""));
                      }
                    }
                  }}
                />
                <i className="fas fa-cloud-arrow-up" style={{ fontSize: "2rem", color: isDragOver ? "var(--primary)" : "var(--text-muted)", marginBottom: "0.75rem" }} />
                {selectedFile ? (
                  <div>
                    <p style={{ fontWeight: 600, color: "var(--text)" }}>{selectedFile.name}</p>
                    <p style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                      {(selectedFile.size / 1024 / 1024).toFixed(2)} MB • {selectedFile.type || "unknown type"}
                    </p>
                    <button 
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedFile(null);
                      }}
                      className="btn btn-secondary"
                      style={{ marginTop: "0.75rem", padding: "0.4rem 0.8rem", fontSize: "0.8rem" }}
                    >
                      Remove File
                    </button>
                  </div>
                ) : (
                  <div>
                    <p style={{ fontWeight: 500, color: "var(--text)" }}>Drag &amp; drop file here, or click to browse</p>
                    <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: "0.25rem" }}>
                      Supports PDFs, Word docs, voice notes (MP3/WAV/M4A), images, etc.
                    </p>
                  </div>
                )}
              </div>
            ) : activeType === "password" ? (
              <>
                <input className="form-control" placeholder="Site / App URL" value={pwForm.site} onChange={(e) => setPwForm((f) => ({ ...f, site: e.target.value }))} required />
                <input className="form-control" placeholder="Username / Email" value={pwForm.username} onChange={(e) => setPwForm((f) => ({ ...f, username: e.target.value }))} required />
                <input type="password" className="form-control" placeholder="Password" value={pwForm.password} onChange={(e) => setPwForm((f) => ({ ...f, password: e.target.value }))} required autoComplete="new-password" />
                <textarea className="form-control" placeholder="Notes (optional)" style={{ minHeight: 80 }} value={pwForm.notes} onChange={(e) => setPwForm((f) => ({ ...f, notes: e.target.value }))} />
              </>
            ) : (
              <NoteEditor
                value={noteContent}
                onChange={setNoteContent}
                placeholder={"Write your secure note…\n\nTry:\n1. Type a number and press Enter\n- Or a dash for bullets\n- [ ] Or a checklist item"}
                minHeight={220}
                required
              />
            )}

            <button type="submit" className="btn btn-primary" disabled={saving || (activeType === "document" && !selectedFile && !editId)} style={{ marginTop: "0.25rem" }}>
              {saving ? <i className="fas fa-circle-notch fa-spin" /> : editId ? "Save Changes" : "Save"}
            </button>
          </form>
      </Sheet>

      {/* Items list */}
      {loading ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="skeleton sk-card" style={{ minHeight: 80 }} />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <p style={{ color: "var(--text-muted)", textAlign: "center", padding: "3rem" }}>
          No {activeType}s saved yet.
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          {filtered.map(({ row, decrypted }) => {
            const isRevealed = revealId === row.id;
            let parsed: VaultPasswordPlain | null = null;
            if (row.item_type === "password") {
              try { parsed = JSON.parse(decrypted); } catch { /* ignore */ }
            }

            let parsedFileMeta: FileMeta | null = null;
            if (row.item_type === "document" && row.storage_path) {
              try { parsedFileMeta = JSON.parse(decrypted); } catch { /* ignore */ }
            }

            const fileMeta = parsedFileMeta;
            const docStyle = fileMeta ? getFileIconAndColor(fileMeta.fileName, fileMeta.fileType) : { icon: TYPE_ICONS[row.item_type], color: TYPE_COLORS[row.item_type] };

            return (
              <div key={row.id} className="glass-card" style={{ padding: "1.25rem 1.5rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
                  <i className={docStyle.icon} style={{ color: docStyle.color, fontSize: "1.1rem", width: 20 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{row.label}</div>
                    {row.item_type === "note" && !isRevealed && (
                      <div className="note-preview">{notePreview(decrypted)}</div>
                    )}
                  </div>
                  {parsed && (
                    <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>{parsed.site}</span>
                  )}
                  {row.item_type === "note" && (
                    <>
                      <button
                        onClick={() => copyNote(row.id, decrypted)}
                        title="Copy note"
                        aria-label="Copy note"
                        style={{ color: copiedId === row.id ? "var(--a-success, #10b981)" : "var(--text-muted)", background: "none", border: "none", cursor: "pointer", padding: "0.25rem 0.5rem" }}
                      >
                        <i className={copiedId === row.id ? "fas fa-check" : "fas fa-copy"} />
                      </button>
                      <button
                        onClick={() => startEditNote(row, decrypted)}
                        title="Edit note"
                        aria-label="Edit note"
                        style={{ color: "var(--text-muted)", background: "none", border: "none", cursor: "pointer", padding: "0.25rem 0.5rem" }}
                      >
                        <i className="fas fa-pen" />
                      </button>
                    </>
                  )}
                  {fileMeta && (
                    <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
                      {(fileMeta.fileSize / 1024 / 1024).toFixed(2)} MB
                    </span>
                  )}
                  <button
                    onClick={async () => {
                      if (!isRevealed) {
                        setRevealId(row.id);
                        if (row.storage_path) {
                          await fetchSignedUrl(row.storage_path, row.id);
                        }
                      } else {
                        setRevealId(null);
                      }
                    }}
                    style={{ color: isRevealed ? docStyle.color : "var(--text-muted)", background: "none", border: "none", cursor: "pointer", padding: "0.25rem 0.5rem" }}
                  >
                    <i className={`fas fa-eye${isRevealed ? "-slash" : ""}`} />
                  </button>
                  <button onClick={() => handleDelete(row.id, row.storage_path)} style={{ color: "var(--text-muted)", background: "none", border: "none", cursor: "pointer", padding: "0.25rem 0.5rem" }}>
                    <i className="fas fa-trash-can" />
                  </button>
                </div>

                {isRevealed && (
                  <div style={{ marginTop: "1rem", paddingTop: "1rem", borderTop: "1px solid var(--border)" }}>
                    {parsed ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", fontSize: "0.9rem" }}>
                        <div className="admin-info-row"><span className="admin-info-label">Site</span><span className="admin-info-val">{parsed.site}</span></div>
                        <div className="admin-info-row"><span className="admin-info-label">Username</span><span className="admin-info-val">{parsed.username}</span></div>
                        <div className="admin-info-row">
                          <span className="admin-info-label">Password</span>
                          <span className="admin-info-val" style={{ fontFamily: "monospace", letterSpacing: "0.1em" }}>{parsed.password}</span>
                        </div>
                        {parsed.notes && <div style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>{parsed.notes}</div>}
                      </div>
                    ) : fileMeta ? (
                      <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                        <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", fontSize: "0.9rem" }}>
                          <div className="admin-info-row"><span className="admin-info-label">Filename</span><span className="admin-info-val" style={{ wordBreak: "break-all" }}>{fileMeta.fileName}</span></div>
                          <div className="admin-info-row"><span className="admin-info-label">Type</span><span className="admin-info-val">{fileMeta.fileType}</span></div>
                          <div className="admin-info-row"><span className="admin-info-label">Size</span><span className="admin-info-val">{(fileMeta.fileSize / 1024).toFixed(1)} KB ({(fileMeta.fileSize / 1024 / 1024).toFixed(2)} MB)</span></div>
                        </div>

                        {/* File viewing & downloading system */}
                        <div style={{ display: "flex", flexDirection: "column", gap: "1rem", marginTop: "0.5rem" }}>
                          {signedUrlsLoading[row.id] ? (
                            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "var(--text-muted)", fontSize: "0.9rem" }}>
                              <i className="fas fa-spinner fa-spin" /> Securing download link...
                            </div>
                          ) : signedUrls[row.id] ? (
                            <>
                              {/* Audio Player for Voice Notes */}
                              {(fileMeta.fileType.startsWith("audio/") || ["mp3", "wav", "m4a", "ogg", "aac", "flac"].some(ext => fileMeta.fileName.toLowerCase().endsWith("." + ext))) && (
                                <div className="glass-card" style={{ padding: "0.75rem", background: "rgba(255, 255, 255, 0.03)", borderRadius: "var(--a-radius)" }}>
                                  <p style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginBottom: "0.5rem", fontWeight: 500 }}>
                                    <i className="fas fa-microphone" style={{ marginRight: "0.4rem" }} /> Inline Audio Playback
                                  </p>
                                  <audio 
                                    src={signedUrls[row.id]} 
                                    controls 
                                    style={{ width: "100%", height: "40px" }} 
                                    preload="none"
                                  />
                                </div>
                              )}
                              
                              <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
                                <a 
                                  href={signedUrls[row.id]} 
                                  download={fileMeta.fileName}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn btn-primary"
                                  style={{ 
                                    display: "inline-flex", 
                                    alignItems: "center", 
                                    gap: "0.5rem", 
                                    padding: "0.5rem 1rem", 
                                    fontSize: "0.85rem",
                                    textDecoration: "none"
                                  }}
                                >
                                  <i className="fas fa-download" /> Download File
                                </a>
                                {(fileMeta.fileType === "application/pdf" || fileMeta.fileName.toLowerCase().endsWith(".pdf")) && (
                                  <a 
                                    href={signedUrls[row.id]} 
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="btn btn-secondary"
                                    style={{ 
                                      display: "inline-flex", 
                                      alignItems: "center", 
                                      gap: "0.5rem", 
                                      padding: "0.5rem 1rem", 
                                      fontSize: "0.85rem",
                                      textDecoration: "none"
                                    }}
                                  >
                                    <i className="fas fa-file-pdf" /> Open PDF
                                  </a>
                                )}
                              </div>
                            </>
                          ) : (
                            <button 
                              onClick={() => fetchSignedUrl(row.storage_path!, row.id)}
                              className="btn btn-secondary"
                              style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem", padding: "0.5rem 1rem", fontSize: "0.85rem" }}
                            >
                              <i className="fas fa-redo" /> Reload Download Link
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <NoteView content={decrypted} />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
