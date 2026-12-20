/**
 * decrypt-all.cjs
 * Reads every encrypted row from Supabase, decrypts it with the master
 * password, then writes the plain JSON back to the same column.
 * Run once after removing E2EE from the UI.
 *
 *   node scripts/decrypt-all.cjs "Roselineofori1."
 */
const { createClient } = require("@supabase/supabase-js");
const { webcrypto } = require("crypto");
require("dotenv").config();

const sb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);
const subtle = webcrypto.subtle;
const pw = process.argv[2];
if (!pw) { console.error("Usage: node decrypt-all.cjs <password>"); process.exit(1); }

async function deriveKey(saltB64) {
  const salt = Buffer.from(saltB64, "base64");
  const km = await subtle.importKey("raw", Buffer.from(pw), "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 210_000, hash: "SHA-256" },
    km, { name: "AES-GCM", length: 256 }, false, ["decrypt"]
  );
}

const keyCache = new Map();

async function decryptPayload(raw) {
  let payload;
  try { payload = JSON.parse(raw); } catch { return null; }
  // Already plain JSON (not an encrypted envelope)?
  if (!payload.iv || !payload.salt || !payload.data) return raw;

  let key = keyCache.get(payload.salt);
  if (!key) {
    key = await deriveKey(payload.salt);
    keyCache.set(payload.salt, key);
  }
  const iv = Buffer.from(payload.iv, "base64");
  const ct = Buffer.from(payload.data, "base64");
  const pt = await subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return new TextDecoder().decode(pt);
}

const TABLES = [
  { table: "transactions",  col: "encrypted_data" },
  { table: "debts",         col: "encrypted_data" },
  { table: "investments",   col: "encrypted_data" },
  { table: "journal",       col: "encrypted_data" },
  { table: "tasks",         col: "encrypted_data" },
  { table: "vault_items",   col: "encrypted_data" },
  { table: "earnings",      col: "encrypted_data" },
];

async function run() {
  for (const { table, col } of TABLES) {
    const { data: rows, error } = await sb.from(table).select(`id,${col}`);
    if (error) { console.error(`${table}: fetch error —`, error.message); continue; }
    if (!rows || rows.length === 0) { console.log(`${table}: 0 rows, skipping`); continue; }

    let ok = 0, skip = 0;
    for (const row of rows) {
      const plain = await decryptPayload(row[col]);
      if (!plain) { skip++; continue; }
      if (plain === row[col]) { skip++; continue; } // already plain
      const { error: updErr } = await sb.from(table).update({ [col]: plain }).eq("id", row.id);
      if (updErr) { console.error(`  ${table}[${row.id}] update error:`, updErr.message); skip++; }
      else ok++;
    }
    console.log(`${table}: ${ok} decrypted, ${skip} skipped`);
  }
  console.log("Done.");
}

run().catch(console.error);
