package com.elvisnkrumah.lifeos.feature.vault

import com.elvisnkrumah.lifeos.core.data.LifeJson
import com.elvisnkrumah.lifeos.core.data.str
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * The vault's end-to-end encryption, byte-for-byte compatible with
 * src/lib/vaultCrypto.ts: PBKDF2-SHA256 (250,000 rounds) over the passphrase
 * and the vault's salt gives an AES-256-GCM key; each payload is stored as a
 * JSON envelope { v, alg, kdf, iter, salt, iv, ct } with a fresh 12-byte IV.
 * WebCrypto and javax.crypto both append the 16-byte tag to the ciphertext.
 *
 * The key lives only in memory while the vault is open. Forget the passphrase
 * and the data is gone; there is no reset, by design.
 */
object VaultCrypto {
    private const val ITERATIONS = 250_000
    private val random = SecureRandom()

    private fun b64(bytes: ByteArray): String = java.util.Base64.getEncoder().encodeToString(bytes)
    private fun unb64(s: String): ByteArray = java.util.Base64.getMimeDecoder().decode(s)

    fun isEnvelope(raw: String): Boolean = runCatching {
        val o = LifeJson.parseToJsonElement(raw).jsonObject
        o.str("v") == "1" && o.str("alg") == "A256GCM" && (o["ct"] as? JsonPrimitive)?.isString == true
    }.getOrDefault(false)

    fun saltOf(raw: String): String? = runCatching { LifeJson.parseToJsonElement(raw).jsonObject.str("salt") }.getOrNull()

    fun newSalt(): String = ByteArray(16).also(random::nextBytes).let(::b64)

    /** Deliberately slow — that is what makes a passphrase hard to guess. Runs off the main thread. */
    suspend fun deriveKey(passphrase: String, salt: String): SecretKeySpec = withContext(Dispatchers.Default) {
        val spec = PBEKeySpec(passphrase.toCharArray(), unb64(salt), ITERATIONS, 256)
        try {
            SecretKeySpec(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded, "AES")
        } finally { spec.clearPassword() }
    }

    /**
     * The passphrase check stored with the vault: SHA-256 over a fixed label
     * and the derived key. Same as checkOf() in src/lib/vaultCrypto.ts. It
     * can't be turned back into the passphrase or the key; guessing from it
     * costs the same 250,000 rounds per try as guessing from any entry.
     */
    fun checkOf(key: SecretKeySpec): String =
        b64(MessageDigest.getInstance("SHA-256").digest("life-os-vault-check:v1".toByteArray(Charsets.UTF_8) + key.encoded))

    /**
     * What was typed, then the slips a phone keyboard makes most: a space at
     * either end, and the first letter's case flipped by auto-capitals.
     */
    fun candidates(typed: String): List<String> {
        fun flip(s: String) = s.firstOrNull()?.takeIf { it.isLetter() }?.let { c ->
            (if (c.isUpperCase()) c.lowercaseChar() else c.uppercaseChar()) + s.drop(1)
        }
        return listOfNotNull(typed, typed.trim(), flip(typed), flip(typed.trim())).filter { it.isNotEmpty() }.distinct()
    }

    fun encrypt(plain: JsonElement, key: SecretKeySpec, salt: String): String {
        val iv = ByteArray(12).also(random::nextBytes)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key, GCMParameterSpec(128, iv))
        val ct = cipher.doFinal(plain.toString().toByteArray(Charsets.UTF_8))
        return JsonObject(mapOf(
            "v" to JsonPrimitive(1), "alg" to JsonPrimitive("A256GCM"), "kdf" to JsonPrimitive("PBKDF2-SHA256"),
            "iter" to JsonPrimitive(ITERATIONS), "salt" to JsonPrimitive(salt), "iv" to JsonPrimitive(b64(iv)), "ct" to JsonPrimitive(b64(ct)),
        )).toString()
    }

    /** The decrypted JSON, or null for a wrong passphrase or tampered data. Legacy plaintext passes through. */
    fun decrypt(raw: String, key: SecretKeySpec?): JsonElement? {
        if (!isEnvelope(raw)) return runCatching { LifeJson.parseToJsonElement(raw) }.getOrElse { JsonPrimitive(raw) }
        if (key == null) return null
        return runCatching {
            val o = LifeJson.parseToJsonElement(raw).jsonObject
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, unb64(o.str("iv")!!)))
            LifeJson.parseToJsonElement(String(cipher.doFinal(unb64(o.str("ct")!!)), Charsets.UTF_8))
        }.getOrNull()
    }
}
