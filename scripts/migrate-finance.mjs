/**
 * Finance Excel to Supabase Migration Script
 *
 * Usage:
 *   node scripts/migrate-finance.mjs --file "Finance.xlsx" --sheet "Transactions" --password "MASTER_PW"
 *
 * Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env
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
function getArg(flag) {
  const i = args.indexOf(flag);
  return i !== -1 ? args[i + 1] : null;
}

const xlsxPath = getArg("--file") || "D:\\Lifelong_learning\\CODING\\PROJECTS\\portfolio\\Finance.xlsx";
const sheetName = getArg("--sheet") || null;
const masterPassword = getArg("--password");

if (!masterPassword) {
  console.error("ERROR: --password is required");
  process.exit(1);
}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const subtle = webcrypto.subtle;
const PBKDF2_ITERATIONS = 210_000;

function bufToBase64(buf) {
  return Buffer.from(buf).toString("base64");
}

async function deriveKey(password, salt) {
  const enc = new TextEncoder();
  const keyMaterial = await subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey(
    { name: "PBKDF2", salt: salt.buffer, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

async function encrypt(plaintext, password) {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const enc = new TextEncoder();
  const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv: iv.buffer }, key, enc.encode(plaintext));
  return {
    iv: bufToBase64(iv),
    salt: bufToBase64(salt),
    data: bufToBase64(new Uint8Array(ciphertext)),
  };
}

console.log("Reading " + xlsxPath);
const workbook = XLSX.readFile(xlsxPath, { cellDates: true });
const targetSheet = sheetName || workbook.SheetNames[0];
const sheet = workbook.Sheets[targetSheet];

if (!sheet) {
  console.error("Sheet not found. Available: " + workbook.SheetNames.join(", "));
  process.exit(1);
}

const rows = XLSX.utils.sheet_to_json(sheet, { defval: "", cellDates: true });
console.log("Found " + rows.length + " rows in sheet: " + targetSheet);
if (rows.length > 0) {
  console.log("Columns detected: " + Object.keys(rows[0]).join(", "));
}

function normalizeDate(val) {
  if (!val) return new Date().toISOString().split("T")[0];
  if (val instanceof Date) return val.toISOString().split("T")[0];
  const str = String(val).trim();
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) return parsed.toISOString().split("T")[0];
  return str;
}

function normalizeType(val) {
  const s = String(val || "").toLowerCase().trim();
  if (s.includes("in") || s.includes("income") || s.includes("credit")) return "in";
  return "out";
}

function normalizeAccount(val) {
  const s = String(val || "").toLowerCase().trim();
  if (s.includes("momo") || s.includes("mobile")) return "momo";
  if (s.includes("bank") || s.includes("transfer")) return "bank";
  return "cash";
}

function parseAmount(val) {
  if (!val && val !== 0) return 0;
  return parseFloat(String(val).replace(/[^0-9.]/g, "")) || 0;
}

function mapRow(row) {
  function find(...candidates) {
    for (const c of candidates) {
      const k = Object.keys(row).find(k2 => k2.toLowerCase().includes(c));
      if (k && row[k] !== "" && row[k] !== undefined) return row[k];
    }
    return "";
  }

  // Handle split AMOUNT IN / AMOUNT OUT columns (MONTHLY BUDGET sheet)
  const amountIn  = parseAmount(find("amount in"));
  const amountOut = parseAmount(find("amount out"));
  let type, amount;

  if (amountIn > 0 && amountOut === 0) {
    type = "in";  amount = amountIn;
  } else if (amountOut > 0 && amountIn === 0) {
    type = "out"; amount = amountOut;
  } else if (amountIn > 0) {
    type = "in";  amount = amountIn;   // both present — prefer IN
  } else {
    // Fall back to generic single-column detection
    amount = parseAmount(find("amount", "value", "sum"));
    type = normalizeType(find("type", "direction", "in/out", "flow"));
  }

  // Account: "ACTUAL AMOUNT (momo, bank, cash only)" column or generic
  const accountRaw = String(find("actual amount", "account", "channel", "method", "wallet") || "");
  const account = normalizeAccount(accountRaw);

  const source = String(find("source") || find("purpose", "description", "details", "item") || "Imported").trim();
  const note   = String(find("purpose") || find("note", "remark", "comment", "memo") || "Migrated from Excel").trim();

  return {
    date: normalizeDate(find("date", "day")),
    type,
    source: source || "Imported",
    amount,
    account,
    note,
  };
}

async function migrate() {
  console.log("Starting migration...");
  let inserted = 0;
  let skipped = 0;
  const BATCH = 20;

  const { data: { users }, error: usersError } = await supabase.auth.admin.listUsers();
  if (usersError || !users || users.length === 0) {
    console.error("ERROR: Could not list Supabase users. Check SUPABASE_SERVICE_ROLE_KEY.");
    process.exit(1);
  }
  const userId = users[0].id;
  console.log("Migrating for user: " + userId);

  const toInsert = [];

  for (const row of rows) {
    const mapped = mapRow(row);
    if (!mapped.source || mapped.amount === 0) { skipped++; continue; }

    const plain = {
      type: mapped.type,
      source: mapped.source,
      amount: mapped.amount,
      account: mapped.account,
      note: mapped.note,
    };

    const encrypted = await encrypt(JSON.stringify(plain), masterPassword);
    toInsert.push({
      user_id: userId,
      date: mapped.date,
      encrypted_data: JSON.stringify(encrypted),
    });
  }

  console.log("Encrypting " + toInsert.length + " rows, skipping " + skipped + " empty rows...");

  for (let i = 0; i < toInsert.length; i += BATCH) {
    const batch = toInsert.slice(i, i + BATCH);
    const { error } = await supabase.from("transactions").insert(batch);
    if (error) {
      console.error("Batch error at row " + i + ": " + error.message);
    } else {
      inserted += batch.length;
      process.stdout.write("\rInserted: " + inserted + "/" + toInsert.length);
    }
  }

  console.log("\nDone! Inserted: " + inserted + ", Skipped: " + skipped);
}

migrate().catch(console.error);
