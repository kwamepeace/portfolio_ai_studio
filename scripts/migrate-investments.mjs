/**
 * Investments Excel → Supabase Migration
 * Usage: node scripts/migrate-investments.mjs --file Finance.xlsx --password "PW"
 */
import { createClient } from "@supabase/supabase-js";
import { createRequire } from "module";
import { webcrypto } from "crypto";
import path from "path";
import { fileURLToPath } from "url";
import { config } from "dotenv";

const require = createRequire(import.meta.url);
const XLSX = require("xlsx");

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.join(__dirname, "..", ".env") });

const args = process.argv.slice(2);
function getArg(flag) { const i = args.indexOf(flag); return i !== -1 ? args[i + 1] : null; }

const xlsxPath = getArg("--file") || "D:\\Lifelong_learning\\CODING\\PROJECTS\\portfolio\\Finance.xlsx";
const masterPassword = getArg("--password");
if (!masterPassword) { console.error("ERROR: --password required"); process.exit(1); }

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const subtle = webcrypto.subtle;

function bufToBase64(buf) { return Buffer.from(buf).toString("base64"); }

async function deriveKey(password, salt) {
  const enc = new TextEncoder();
  const km = await subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "PBKDF2", salt: salt.buffer, iterations: 210_000, hash: "SHA-256" },
    km, { name: "AES-GCM", length: 256 }, false, ["encrypt"]
  );
}

async function encrypt(plaintext) {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv   = webcrypto.getRandomValues(new Uint8Array(12));
  const key  = await deriveKey(masterPassword, salt);
  const enc  = new TextEncoder();
  const ct   = await subtle.encrypt({ name: "AES-GCM", iv: iv.buffer }, key, enc.encode(plaintext));
  return { iv: bufToBase64(iv), salt: bufToBase64(salt), data: bufToBase64(new Uint8Array(ct)) };
}

const wb = XLSX.readFile(xlsxPath, { cellDates: true });

// ── LOCAL STOCKS — headers at row index 5 ──────────────────────────────────
function parseLocalStocks() {
  const sheet = wb.Sheets["LOCAL STOCKS"];
  if (!sheet) { console.log("Sheet 'LOCAL STOCKS' not found, skipping."); return []; }
  const raw = XLSX.utils.sheet_to_json(sheet, { defval: "", header: 1 });
  // Row 5 (index 5) = headers, rows 6+ = data
  const results = [];
  for (let i = 6; i < raw.length; i++) {
    const r = raw[i];
    const name = String(r[1] || "").trim();
    const currentPrice = parseFloat(r[2]) || 0;
    const shares       = parseFloat(r[3]) || 0;
    const target       = parseFloat(r[8]) || 0;
    if (!name || shares === 0) continue;
    results.push({ asset_class: "local_stock", ticker: name.toUpperCase().replace(/\s+/g, "_"), plain: {
      name, buy_price: currentPrice, quantity: shares,
      current_price: currentPrice, target_price: target, note: "Migrated from Excel",
    }});
  }
  return results;
}

// ── CRYPTO — headers at row index 4 ───────────────────────────────────────
function parseCrypto() {
  const sheet = wb.Sheets["CRYPTO"];
  if (!sheet) { console.log("Sheet 'CRYPTO' not found, skipping."); return []; }
  const raw = XLSX.utils.sheet_to_json(sheet, { defval: "", header: 1 });
  const results = [];
  for (let i = 5; i < raw.length; i++) {
    const r = raw[i];
    const name  = String(r[1] || "").trim();
    const target = parseFloat(r[2]) || 0;
    const held   = parseFloat(r[3]) || 0;
    if (!name) continue;
    results.push({ asset_class: "crypto", ticker: name.toUpperCase(), plain: {
      name, buy_price: 0, quantity: held,
      current_price: 0, target_price: target, note: "Migrated from Excel",
    }});
  }
  return results;
}

async function migrate() {
  const { data: { users }, error } = await supabase.auth.admin.listUsers();
  if (error || !users?.length) { console.error("ERROR: Cannot list users — check SUPABASE_SERVICE_ROLE_KEY"); process.exit(1); }
  const userId = users[0].id;
  console.log("Migrating investments for user:", userId);

  const all = [...parseLocalStocks(), ...parseCrypto()];
  console.log("Found " + all.length + " investment rows to migrate");

  let inserted = 0, skipped = 0;
  for (const item of all) {
    const encrypted = await encrypt(JSON.stringify(item.plain));
    const { error: e } = await supabase.from("investments").upsert({
      user_id: userId,
      asset_class: item.asset_class,
      ticker: item.ticker,
      encrypted_data: JSON.stringify(encrypted),
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id,ticker" });
    if (e) { console.error("Error on " + item.ticker + ": " + e.message); skipped++; }
    else { console.log("  ✓ " + item.asset_class + " / " + item.ticker); inserted++; }
  }
  console.log("\nDone! Inserted/updated: " + inserted + ", Errors: " + skipped);
}

migrate().catch(console.error);
