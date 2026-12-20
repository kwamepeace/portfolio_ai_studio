/**
 * DEPRECATED — one-time migration shim (decrypt only).
 *
 * Finance records were briefly stored with AES-GCM keyed off the (non-secret)
 * Supabase user id, which provided no real confidentiality against the storage
 * provider. New records are written as plaintext JSON like the rest of the app.
 * These helpers exist only so any remaining legacy rows can be decrypted and
 * rewritten as plaintext. Delete this file once no legacy rows remain.
 */

function hexToUint8Array(hex: string): Uint8Array {
  const arr = new Uint8Array(hex.length / 2);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = parseInt(hex.substring(i * 2, i * 2 + 2), 16);
  }
  return arr;
}

function uint8ArrayToHex(arr: Uint8Array): string {
  return Array.from(arr).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Re-derives the legacy AES key (hex) for a given Supabase user id. */
export async function deriveKeyFromUser(userId: string): Promise<string> {
  const data = new TextEncoder().encode(userId + "_life_os_secure_salt_2026");
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return uint8ArrayToHex(new Uint8Array(hashBuffer));
}

/** Decrypts a legacy base64 AES-GCM payload (12-byte IV prepended to ciphertext). */
export async function decryptData(ciphertextBase64: string, secretKeyHex: string): Promise<string> {
  const keyBuffer = hexToUint8Array(secretKeyHex);
  const key = await crypto.subtle.importKey(
    "raw",
    keyBuffer.buffer as ArrayBuffer,
    { name: "AES-GCM" },
    false,
    ["decrypt"]
  );

  const encryptedBuffer = base64ToUint8Array(ciphertextBase64);
  const iv = encryptedBuffer.slice(0, 12);
  const ciphertext = encryptedBuffer.slice(12);

  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
  return new TextDecoder().decode(decrypted);
}
