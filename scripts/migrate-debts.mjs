/**
 * Debts & Lending Excel → Supabase Migration
 * Usage: node scripts/migrate-debts.mjs --file Finance.xlsx --password "PW"
 *
 * MONTHLY BUDGET column mapping discovered:
 *   DEBTS        = debt name/counterparty
 *   __EMPTY_2    = total amount owed
 *   __EMPTY_3    = amount paid
 *   __EMPTY_4    = remaining balance
 *   __EMPTY_6    = due date
 *   __EMPTY_7    = is_closed (boolean)
 *   __EMPTY_11   = notes
 *   LENDING(AMOUNT) = amount lent
 *   RECEIVER        = who received the loan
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

function parseAmount(val) {
  if (!val && val !== 0) return 0;
  return parseFloat(String(val).replace(/[^0-9.]/g, "")) || 0;
}

function parseDueDate(val) {
  if (!val || val === "" || String(val).toLowerCase() === "none") return null;
  if (val instanceof Date) return val.toISOString().split("T")[0];
  const str = String(val).trim();
  // Try direct parse
  const d = new Date(str);
  if (!isNaN(d.getTime())) return d.toISOString().split("T")[0];
  return null; // unparseable natural language dates → null
}

const wb = XLSX.readFile(xlsxPath, { cellDates: true });
const sheet = wb.Sheets["MONTHLY BUDGET"];
if (!sheet) { console.error("MONTHLY BUDGET sheet not found"); process.exit(1); }
const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });

const debtRows    = [];
const lendingRows = [];

for (const r of rows) {
  const debtName = String(r["DEBTS"] || "").trim();
  const lending  = parseAmount(r["LENDING(AMOUNT)"]);

  // Debt the user owes
  if (debtName && debtName !== "SOURCE" && debtName !== "DEBTS") {
    const total    = parseAmount(r["__EMPTY_2"]);
    const paid     = parseAmount(r["__EMPTY_3"]);
    const isClosed = r["__EMPTY_7"] === true || r["__EMPTY_7"] === "TRUE";
    const dueDate  = parseDueDate(r["__EMPTY_6"]);
    const note     = String(r["__EMPTY_11"] || "").trim() || "Migrated from Excel";
    if (total === 0 && paid === 0) continue; // skip label-only rows
    debtRows.push({ type: "owe", counterparty: debtName, amount: total, paid, note, isClosed, dueDate });
  }

  // Money the user lent
  if (lending > 0) {
    const receiver = String(r["RECEIVER"] || "").trim() || "Unknown";
    const dueDate  = parseDueDate(r["DATE"]);
    lendingRows.push({ type: "lent", counterparty: receiver, amount: lending, paid: 0, note: "Migrated from Excel", isClosed: false, dueDate });
  }
}

console.log(`Found ${debtRows.length} debts owed, ${lendingRows.length} lending records`);

async function migrate() {
  const { data: { users }, error } = await supabase.auth.admin.listUsers();
  if (error || !users?.length) { console.error("ERROR: Cannot list users — check SUPABASE_SERVICE_ROLE_KEY"); process.exit(1); }
  const userId = users[0].id;
  console.log("Migrating for user:", userId);

  let inserted = 0, skipped = 0;

  for (const item of [...debtRows, ...lendingRows]) {
    const plain = { type: item.type, counterparty: item.counterparty, amount: item.amount, paid: item.paid, note: item.note };
    const encrypted = await encrypt(JSON.stringify(plain));

    const { error: e } = await supabase.from("debts").insert({
      user_id: userId,
      encrypted_data: JSON.stringify(encrypted),
      is_closed: item.isClosed,
      due_date: item.dueDate,
    });

    if (e) {
      console.error(`  ✗ ${item.type} / ${item.counterparty}: ${e.message}`);
      skipped++;
    } else {
      const status = item.isClosed ? "✓ (closed)" : "✓ (open)";
      console.log(`  ${status} ${item.type.toUpperCase()} — ${item.counterparty} | GH₵${item.amount} | paid GH₵${item.paid}`);
      inserted++;
    }
  }

  console.log(`\nDone! Inserted: ${inserted}, Errors: ${skipped}`);
}

migrate().catch(console.error);
