/**
 * At-rest encryption for the local IndexedDB mirror.
 *
 * A random 256-bit AES-GCM data key (DEK) is generated once and persisted in
 * localStorage. Row payloads are sealed before they touch Dexie and unsealed
 * on read.
 *
 * Safety: the Supabase server holds the authoritative plaintext, so even if the
 * local cache can't be decrypted (lost key, corruption), a re-sync restores it —
 * unseal() degrades gracefully rather than throwing.
 */

const DEK_KEY = "lifeos.dek.v1";
let dekPromise: Promise<CryptoKey | null> | null = null;

function b64encode(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}
function b64decode(s: string): Uint8Array {
  return new Uint8Array(atob(s).split("").map((c) => c.charCodeAt(0)));
}

async function loadRawKey(): Promise<string | null> {
  try {
    return localStorage.getItem(DEK_KEY);
  } catch {
    return null;
  }
}

async function saveRawKey(b64: string): Promise<void> {
  try {
    localStorage.setItem(DEK_KEY, b64);
  } catch {
    /* ignore — encryption simply stays off */
  }
}

async function getDek(): Promise<CryptoKey | null> {
  if (!dekPromise) {
    dekPromise = (async () => {
      if (typeof crypto === "undefined" || !crypto.subtle) return null;
      let raw = await loadRawKey();
      if (!raw) {
        raw = b64encode(crypto.getRandomValues(new Uint8Array(32)));
        await saveRawKey(raw);
      }
      try {
        return await crypto.subtle.importKey(
          "raw",
          b64decode(raw).buffer as ArrayBuffer,
          { name: "AES-GCM" },
          false,
          ["encrypt", "decrypt"]
        );
      } catch {
        return null;
      }
    })();
  }
  return dekPromise;
}

interface Sealed {
  __enc: 1;
  iv: string;
  ct: string;
}
function isSealed(v: unknown): v is Sealed {
  return !!v && typeof v === "object" && (v as { __enc?: unknown }).__enc === 1;
}

/** Encrypt a row object for storage. Falls back to plaintext if crypto is unavailable. */
export async function seal(obj: Record<string, unknown>): Promise<Record<string, unknown>> {
  const key = await getDek();
  if (!key) return obj;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const pt = new TextEncoder().encode(JSON.stringify(obj));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv.buffer as ArrayBuffer }, key, pt);
  return { __enc: 1, iv: b64encode(iv), ct: b64encode(new Uint8Array(ct)) };
}

/** Decrypt a stored row object. Plaintext passes through; failures degrade to {}. */
export async function unseal(stored: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!isSealed(stored)) return stored;
  const key = await getDek();
  if (!key) return {};
  try {
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: b64decode(stored.iv).buffer as ArrayBuffer },
      key,
      b64decode(stored.ct).buffer as ArrayBuffer
    );
    return JSON.parse(new TextDecoder().decode(pt)) as Record<string, unknown>;
  } catch {
    // Can't decrypt this row — the sync engine will restore it from the server.
    return {};
  }
}
