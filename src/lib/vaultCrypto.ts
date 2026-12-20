/**
 * End-to-end encryption for vault payloads.
 *
 * Scope is deliberately small. Only the vault is encrypted, because only the
 * vault holds credentials whose loss cascades into other accounts. Everything
 * else stays as it is, protected by auth and RLS.
 *
 * The key is derived from a passphrase you type, never stored and never sent
 * anywhere, so the server holds ciphertext it cannot read. That is the whole
 * point: a leaked service-role key or a database backup yields nothing.
 *
 * The trade is real and worth stating plainly: forget the passphrase and the
 * data is gone. There is no reset, by design.
 *
 * Rows written before this existed are plain JSON. They are detected and read
 * as-is, then written back encrypted the next time they are saved, so nothing
 * needs migrating up front.
 */

const KDF_ITERATIONS = 250_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

export interface Envelope {
  v: 1;
  alg: "A256GCM";
  kdf: "PBKDF2-SHA256";
  iter: number;
  salt: string;   // base64
  iv: string;     // base64, fresh per write — never reused
  ct: string;     // base64
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(s: string): Uint8Array {
  return new Uint8Array(atob(s).split("").map((c) => c.charCodeAt(0)));
}

/** True when a stored payload is an encrypted envelope rather than legacy JSON. */
export function isEnvelope(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw);
    return parsed?.v === 1 && parsed?.alg === "A256GCM" && typeof parsed?.ct === "string";
  } catch {
    return false;
  }
}

/** The salt an existing envelope was built with, so other devices can re-derive. */
export function saltOf(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as Envelope;
    return typeof parsed?.salt === "string" ? parsed.salt : null;
  } catch {
    return null;
  }
}

export function newSalt(): string {
  return b64(crypto.getRandomValues(new Uint8Array(SALT_BYTES)));
}

/** PBKDF2 over the passphrase. Deliberately slow — that is what makes it work. */
export async function deriveKey(passphrase: string, salt: string): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    "raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: unb64(salt) as BufferSource, iterations: KDF_ITERATIONS, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/** The label of the row that holds the passphrase check. Never listed as an entry. */
export const CHECK_LABEL = "__vault_check__";

/** Rows labelled __like_this__ are bookkeeping (the check, contact details), not entries. */
export function isInternalLabel(label: string | null | undefined): boolean {
  return !!label && label.startsWith("__") && label.endsWith("__");
}

/**
 * The key, plus the passphrase check stored with the vault: SHA-256 over a
 * fixed label and the derived key bits. Same as VaultCrypto.checkOf() in the
 * app. It can't be turned back into the passphrase or the key, and guessing
 * from it costs the same 250,000 rounds per try as guessing from any entry.
 */
export async function deriveKeyAndCheck(passphrase: string, salt: string): Promise<{ key: CryptoKey; check: string }> {
  const material = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: unb64(salt) as BufferSource, iterations: KDF_ITERATIONS, hash: "SHA-256" },
    material,
    256
  ));
  const key = await crypto.subtle.importKey("raw", bits, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  const prefix = enc.encode("life-os-vault-check:v1");
  const both = new Uint8Array(prefix.length + bits.length);
  both.set(prefix);
  both.set(bits, prefix.length);
  const check = b64(new Uint8Array(await crypto.subtle.digest("SHA-256", both)));
  return { key, check };
}

/** The check row's content: the salt and the check, nothing that reveals the passphrase. */
export function checkRow(salt: string, check: string): string {
  return JSON.stringify({ kind: "vault-check", v: 1, kdf: "PBKDF2-SHA256", iter: KDF_ITERATIONS, salt, check });
}

export function readCheckRow(raw: string): { salt: string; check: string } | null {
  try {
    const o = JSON.parse(raw);
    return o?.kind === "vault-check" && typeof o.salt === "string" && typeof o.check === "string" ? { salt: o.salt, check: o.check } : null;
  } catch {
    return null;
  }
}

/**
 * What was typed, then the slips a phone keyboard makes most: a space at
 * either end, and the first letter's case flipped by auto-capitals.
 */
export function passphraseCandidates(typed: string): string[] {
  const flip = (s: string) => {
    const c = s.charAt(0);
    if (!c || c.toLowerCase() === c.toUpperCase()) return null;
    return (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()) + s.slice(1);
  };
  const all = [typed, typed.trim(), flip(typed), flip(typed.trim())].filter((s): s is string => !!s);
  return [...new Set(all)];
}

export async function encryptPayload(plain: unknown, key: CryptoKey, salt: string): Promise<string> {
  // A fresh IV every write. Reusing one with the same key breaks GCM outright.
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    enc.encode(JSON.stringify(plain))
  );
  const envelope: Envelope = {
    v: 1, alg: "A256GCM", kdf: "PBKDF2-SHA256", iter: KDF_ITERATIONS,
    salt, iv: b64(iv), ct: b64(new Uint8Array(ct)),
  };
  return JSON.stringify(envelope);
}

/**
 * Read a payload. Legacy plaintext rows pass straight through, so the vault
 * keeps working while old entries are gradually re-saved.
 */
export async function decryptPayload<T>(raw: string, key: CryptoKey | null): Promise<T | null> {
  if (!isEnvelope(raw)) {
    try { return JSON.parse(raw) as T; } catch { return null; }
  }
  if (!key) return null;

  try {
    const envelope = JSON.parse(raw) as Envelope;
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64(envelope.iv) as BufferSource },
      key,
      unb64(envelope.ct) as BufferSource
    );
    return JSON.parse(dec.decode(plain)) as T;
  } catch {
    return null;   // wrong passphrase, or tampered ciphertext
  }
}

/** Confirm a passphrase against an existing row before trusting it. */
export async function verifyKey(raw: string, key: CryptoKey): Promise<boolean> {
  if (!isEnvelope(raw)) return true;
  return (await decryptPayload(raw, key)) !== null;
}
