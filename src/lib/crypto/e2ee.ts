"use client";

/**
 * E2EE Utility — AES-256-GCM + PBKDF2
 *
 * Security guarantees:
 * - Master password NEVER leaves the browser
 * - Each encrypt call uses a freshly generated IV (12 bytes)
 * - PBKDF2 with 210,000 iterations (OWASP 2024 minimum for SHA-256)
 * - Salt is unique per derived key, stored alongside encrypted blobs
 */

const PBKDF2_ITERATIONS = 210_000;
const KEY_LENGTH = 256;
const ALGORITHM = "AES-GCM";

// ─── Key Derivation ───────────────────────────────────────────────────────────

export async function deriveKey(
  password: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"]
  );

  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt.buffer as ArrayBuffer,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: ALGORITHM, length: KEY_LENGTH },
    false,
    ["encrypt", "decrypt"]
  );
}

export function generateSalt(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(16));
}

// ─── Encrypt ─────────────────────────────────────────────────────────────────

export interface EncryptedPayload {
  iv: string;   // base64 — 12 bytes
  salt: string; // base64 — 16 bytes
  data: string; // base64 — ciphertext
}

export async function encrypt(
  plaintext: string,
  password: string
): Promise<EncryptedPayload> {
  const salt = generateSalt();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const enc = new TextEncoder();

  const ciphertext = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv: iv.buffer as ArrayBuffer },
    key,
    enc.encode(plaintext)
  );

  return {
    iv: bufToBase64(iv),
    salt: bufToBase64(salt),
    data: bufToBase64(new Uint8Array(ciphertext)),
  };
}

// ─── Decrypt ─────────────────────────────────────────────────────────────────

export async function decrypt(
  payload: EncryptedPayload,
  password: string
): Promise<string> {
  const iv = base64ToBuf(payload.iv);
  const salt = base64ToBuf(payload.salt);
  const ciphertext = base64ToBuf(payload.data);
  const key = await deriveKey(password, salt);
  const dec = new TextDecoder();

  const plaintext = await crypto.subtle.decrypt(
    { name: ALGORITHM, iv: iv.buffer as ArrayBuffer },
    key,
    ciphertext.buffer as ArrayBuffer
  );

  return dec.decode(plaintext);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function bufToBase64(buf: Uint8Array): string {
  return btoa(String.fromCharCode(...buf));
}

function base64ToBuf(b64: string): Uint8Array {
  return new Uint8Array(
    atob(b64)
      .split("")
      .map((c) => c.charCodeAt(0))
  );
}

// ─── Session Key Store (in-memory only) ───────────────────────────────────────
// The derived CryptoKey is stored in module scope for the browser session.
// It is never persisted to localStorage/sessionStorage/IndexedDB.

let sessionKey: CryptoKey | null = null;
let sessionSalt: Uint8Array | null = null;
let sessionPassword: string | null = null;

// Cache derived keys by salt (base64) so PBKDF2 isn't repeated for same salt
const keyCache = new Map<string, CryptoKey>();

export async function initSessionKey(password: string): Promise<void> {
  sessionSalt = generateSalt();
  sessionPassword = password;
  sessionKey = await deriveKey(password, sessionSalt);
  keyCache.set(bufToBase64(sessionSalt), sessionKey);
}

export function clearSessionKey(): void {
  sessionKey = null;
  sessionSalt = null;
  sessionPassword = null;
  keyCache.clear();
}

export function hasSessionKey(): boolean {
  return sessionPassword !== null;
}

/** Encrypt using the already-derived in-memory session key (faster) */
export async function encryptWithSession(
  plaintext: string
): Promise<EncryptedPayload> {
  if (!sessionKey || !sessionSalt) {
    throw new Error("Session key not initialised. Call initSessionKey first.");
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const enc = new TextEncoder();

  const ciphertext = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv: iv.buffer as ArrayBuffer },
    sessionKey,
    enc.encode(plaintext)
  );

  return {
    iv: bufToBase64(iv),
    salt: bufToBase64(sessionSalt),
    data: bufToBase64(new Uint8Array(ciphertext)),
  };
}

/** Decrypt using the session password, re-deriving key from payload.salt.
 *  Caches derived keys so each unique salt is only computed once per session. */
export async function decryptWithSession(
  payload: EncryptedPayload
): Promise<string> {
  if (!sessionPassword) {
    throw new Error("Session key not initialised. Call initSessionKey first.");
  }
  const iv = base64ToBuf(payload.iv);
  const ciphertext = base64ToBuf(payload.data);
  const dec = new TextDecoder();

  // Re-use cached key for this salt, or derive and cache it
  let key = keyCache.get(payload.salt);
  if (!key) {
    const salt = base64ToBuf(payload.salt);
    key = await deriveKey(sessionPassword, salt);
    keyCache.set(payload.salt, key);
  }

  const plaintext = await crypto.subtle.decrypt(
    { name: ALGORITHM, iv: iv.buffer as ArrayBuffer },
    key,
    ciphertext.buffer as ArrayBuffer
  );

  return dec.decode(plaintext);
}
