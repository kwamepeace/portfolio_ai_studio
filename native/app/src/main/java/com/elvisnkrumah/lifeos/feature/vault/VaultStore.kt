package com.elvisnkrumah.lifeos.feature.vault

import com.elvisnkrumah.lifeos.core.data.jsonOf
import com.elvisnkrumah.lifeos.core.data.num
import com.elvisnkrumah.lifeos.core.data.str
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.postgrest.from
import io.github.jan.supabase.postgrest.query.Order
import io.github.jan.supabase.storage.storage
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import javax.crypto.spec.SecretKeySpec
import kotlin.time.Duration.Companion.hours

/**
 * The vault, online-only as on the web (VaultClient): rows in `vault_items`,
 * files in the private `vault` Storage bucket under the user's id. Passwords
 * and notes are encrypted on the phone before they are sent; document
 * metadata stays readable so the list shows while locked.
 */

const val CRM_LABEL = "__crm_contact_info__"
/** The row holding the passphrase check (see VaultCrypto.checkOf). Never listed. */
const val CHECK_LABEL = "__vault_check__"

/** How an unlock went: an [error] to show, or a [note] when it opened despite a small slip. */
data class Unlock(val error: String? = null, val note: String? = null)

data class VaultItem(
    val id: String, val type: String, val label: String, val raw: String, val storagePath: String?, val createdAt: String,
    /** Decrypted content, or null while locked. */
    val plain: JsonElement?,
) {
    val encrypted get() = VaultCrypto.isEnvelope(raw)
    val fileName get() = (plain as? JsonObject)?.str("fileName")
    val fileType get() = (plain as? JsonObject)?.str("fileType")
    val fileSize get() = (plain as? JsonObject)?.num("fileSize") ?: 0.0
}

class VaultStore(private val supabase: SupabaseClient) {
    private var key: SecretKeySpec? = null
    private var salt: String? = null
    private val _unlocked = MutableStateFlow(false)
    val unlocked: StateFlow<Boolean> = _unlocked.asStateFlow()

    /**
     * Open with no passphrase: passwords and notes are read and saved as
     * plain JSON, protected by the sign-in and RLS like the rest of the data.
     * The vault screen only offers this while the app lock is on.
     */
    private var plainMode = false
    private val _encrypting = MutableStateFlow(false)
    /** True while entries are being encrypted with a passphrase; false in no-passphrase mode. */
    val encrypting: StateFlow<Boolean> = _encrypting.asStateFlow()

    /** Forget the key — on leaving the app or tapping Lock. */
    fun lock() { key = null; plainMode = false; _encrypting.value = false; _unlocked.value = false }

    fun openWithoutPassphrase() { key = null; salt = null; plainMode = true; _encrypting.value = false; _unlocked.value = true }

    private fun isInternal(r: JsonObject) = r.str("label")?.let { l -> l.startsWith("__") && l.endsWith("__") } == true

    /** How many passwords and notes only the passphrase can read. */
    suspend fun encryptedCount(): Int = rows().count { r -> !isInternal(r) && r.str("encrypted_data")?.let(VaultCrypto::isEnvelope) == true }

    /**
     * Forgot the passphrase: what it encrypted can't be read by anyone, so
     * delete those entries and the check, and the vault starts with no
     * passphrase. Documents and contact details aren't encrypted and stay.
     * Returns how many entries went.
     */
    suspend fun startOver(): Int {
        val doomed = rows().filter { r -> r.str("label") == CHECK_LABEL || r.str("encrypted_data")?.let(VaultCrypto::isEnvelope) == true }
        for (r in doomed) r.str("id")?.let { id -> supabase.from("vault_items").delete { filter { eq("id", id) } } }
        lock()
        return doomed.count { !isInternal(it) }
    }

    /**
     * Stop encrypting: every entry this passphrase can read is saved back as
     * plain JSON and the check is removed. Entries it can't read (made with a
     * different passphrase) stay encrypted; returns how many.
     */
    suspend fun removePassphrase(): Int {
        val k = key ?: error("Unlock the vault first.")
        var unreadable = 0
        for (r in rows()) {
            val id = r.str("id") ?: continue
            if (r.str("label") == CHECK_LABEL) { supabase.from("vault_items").delete { filter { eq("id", id) } }; continue }
            val raw = r.str("encrypted_data")?.takeIf(VaultCrypto::isEnvelope) ?: continue
            val plain = VaultCrypto.decrypt(raw, k) ?: run { unreadable++; null } ?: continue
            supabase.from("vault_items").update(jsonOf("encrypted_data" to plainText(plain))) { filter { eq("id", id) } }
        }
        openWithoutPassphrase()
        return unreadable
    }

    /** As the website saved entries before encryption: a note's text as it is, a password as JSON. */
    private fun plainText(plain: JsonElement): String = (plain as? JsonPrimitive)?.takeIf { it.isString }?.content ?: plain.toString()

    /** Once there's a key, encrypt any password or note still saved in plain text. */
    private suspend fun sealPlainEntries(rows: List<JsonObject>, k: SecretKeySpec, s: String) {
        for (r in rows) {
            if (isInternal(r) || r.str("item_type") !in setOf("password", "note")) continue
            val raw = r.str("encrypted_data") ?: continue
            if (VaultCrypto.isEnvelope(raw)) continue
            val id = r.str("id") ?: continue
            val plain = VaultCrypto.decrypt(raw, null) ?: continue
            runCatching { supabase.from("vault_items").update(jsonOf("encrypted_data" to VaultCrypto.encrypt(plain, k, s))) { filter { eq("id", id) } } }
        }
    }

    private suspend fun rows(): List<JsonObject> =
        supabase.from("vault_items").select { order("created_at", Order.DESCENDING) }.decodeList<JsonObject>()

    suspend fun list(): List<VaultItem> {
        val rows = rows()
        // Every envelope carries the salt, so any device can re-derive the key.
        if (salt == null) salt = rows.firstNotNullOfOrNull { r -> r.str("encrypted_data")?.takeIf(VaultCrypto::isEnvelope)?.let(VaultCrypto::saltOf) }
        // Rows labelled __like_this__ are the app's own bookkeeping, not entries.
        return rows.filterNot(::isInternal).mapNotNull { r ->
            val raw = r.str("encrypted_data") ?: return@mapNotNull null
            VaultItem(r.str("id") ?: return@mapNotNull null, r.str("item_type") ?: "note", r.str("label") ?: "", raw,
                r.str("storage_path"), r.str("created_at") ?: "", VaultCrypto.decrypt(raw, key))
        }
    }

    /** True if this vault already has a passphrase: a stored check, or encrypted entries it must match. */
    suspend fun hasPassphrase(): Boolean = rows().any { r ->
        r.str("label") == CHECK_LABEL || r.str("encrypted_data")?.let(VaultCrypto::isEnvelope) == true
    }

    private data class Check(val id: String, val salt: String, val hash: String)

    private fun checkOf(rows: List<JsonObject>): Check? = rows.firstOrNull { it.str("label") == CHECK_LABEL }?.let { r ->
        val o = r.str("encrypted_data")?.let { runCatching { com.elvisnkrumah.lifeos.core.data.LifeJson.parseToJsonElement(it).jsonObject }.getOrNull() } ?: return@let null
        Check(r.str("id") ?: return@let null, o.str("salt") ?: return@let null, o.str("check") ?: return@let null)
    }

    /** Store the passphrase check, so every device verifies against the same thing. */
    private suspend fun saveCheck(k: SecretKeySpec, s: String) {
        val content = jsonOf("kind" to "vault-check", "v" to 1, "kdf" to "PBKDF2-SHA256", "iter" to 250_000, "salt" to s, "check" to VaultCrypto.checkOf(k)).toString()
        runCatching {
            supabase.from("vault_items").insert(jsonOf("item_type" to "note", "label" to CHECK_LABEL, "encrypted_data" to content, "storage_path" to null,
                "user_id" to supabase.auth.currentUserOrNull()?.id))
        }
    }

    /**
     * Open with an existing passphrase (checked against a stored entry), or,
     * for a vault with nothing encrypted yet, set it for the first time.
     */
    suspend fun unlock(passphrase: String, confirm: String?): Unlock {
        val rows = rows()
        val check = checkOf(rows)
        val sample = rows.firstNotNullOfOrNull { r -> r.str("encrypted_data")?.takeIf(VaultCrypto::isEnvelope) }
        if (check != null || sample != null) {
            val s = check?.salt ?: sample?.let(VaultCrypto::saltOf) ?: return Unlock("Couldn't read the vault's salt.")
            // Each try is 250,000 rounds, so only the typed passphrase and its few likeliest slips.
            for (candidate in VaultCrypto.candidates(passphrase)) {
                val k = VaultCrypto.deriveKey(candidate, s)
                val ok = if (check != null) VaultCrypto.checkOf(k) == check.hash else VaultCrypto.decrypt(sample!!, k) != null
                if (!ok) continue
                key = k; salt = s; plainMode = false; _encrypting.value = true
                if (check == null) saveCheck(k, s)
                sealPlainEntries(rows, k, s)
                _unlocked.value = true
                return Unlock(note = if (candidate == passphrase) null else
                    "Unlocked. Your passphrase is saved slightly differently from what you typed (a capital first letter or a space).")
            }
            return Unlock("That passphrase doesn't match this vault. It's case-sensitive: check capital letters, and that it's the one you set on the website.")
        }
        if (passphrase.length < 8) return Unlock("Use at least 8 characters.")
        if (passphrase != confirm) return Unlock("The two entries don't match.")
        val s = VaultCrypto.newSalt()
        val k = VaultCrypto.deriveKey(passphrase, s)
        key = k; salt = s; plainMode = false; _encrypting.value = true
        saveCheck(k, s)
        sealPlainEntries(rows, k, s)
        _unlocked.value = true
        return Unlock()
    }

    private fun seal(plain: JsonElement): String {
        if (key == null && plainMode) return plainText(plain)
        val k = key ?: error("Unlock the vault first: passwords and notes are encrypted before saving.")
        return VaultCrypto.encrypt(plain, k, salt!!)
    }

    suspend fun saveNote(existing: VaultItem?, label: String, text: String) = save(existing, "note", label, seal(JsonPrimitive(text)))

    suspend fun savePassword(existing: VaultItem?, label: String, site: String, username: String, password: String, notes: String) =
        save(existing, "password", label, seal(jsonOf("site" to site, "username" to username, "password" to password, "notes" to notes)))

    private suspend fun save(existing: VaultItem?, type: String, label: String, content: String, storagePath: String? = null) {
        if (existing != null) {
            supabase.from("vault_items").update(jsonOf("label" to label.trim(), "encrypted_data" to content)) { filter { eq("id", existing.id) } }
        } else {
            supabase.from("vault_items").insert(jsonOf(
                "item_type" to type, "label" to label.trim(), "encrypted_data" to content, "storage_path" to storagePath,
                "user_id" to supabase.auth.currentUserOrNull()?.id,
            ))
        }
    }

    /** Upload a file to the private bucket and list it. */
    suspend fun uploadDocument(label: String, fileName: String, mime: String, bytes: ByteArray) {
        val uid = supabase.auth.currentUserOrNull()?.id ?: error("Sign in again to upload.")
        val safe = fileName.replace(Regex("[^a-zA-Z0-9.-]"), "_")
        val path = "$uid/${java.util.UUID.randomUUID().toString().take(9)}_$safe"
        supabase.storage.from("vault").upload(path, bytes) { upsert = false; contentType = io.ktor.http.ContentType.parse(mime) }
        val meta = jsonOf("fileName" to fileName, "fileSize" to bytes.size, "fileType" to mime).toString()
        save(null, "document", label.ifBlank { fileName }, meta, path)
    }

    /** A link to open a document, valid for an hour. */
    suspend fun signedUrl(item: VaultItem): String? = item.storagePath?.let { supabase.storage.from("vault").createSignedUrl(it, 1.hours) }

    suspend fun delete(item: VaultItem) {
        item.storagePath?.let { runCatching { supabase.storage.from("vault").delete(it) } }
        supabase.from("vault_items").delete { filter { eq("id", item.id) } }
    }

    // ── Contact details (the web's Contacts page), kept as a plain vault note ──

    suspend fun contact(): Pair<String?, JsonObject> {
        val row = supabase.from("vault_items").select { filter { eq("label", CRM_LABEL); eq("item_type", "note") } }.decodeList<JsonObject>().firstOrNull()
        val plain = row?.str("encrypted_data")?.let { runCatching { com.elvisnkrumah.lifeos.core.data.LifeJson.parseToJsonElement(it).jsonObject }.getOrNull() }
        return row?.str("id") to (plain ?: JsonObject(emptyMap()))
    }

    suspend fun saveContact(id: String?, info: JsonObject) {
        val content = JsonObject(info + ("updated_at" to JsonPrimitive(java.time.Instant.now().toString()))).toString()
        if (id != null) supabase.from("vault_items").update(jsonOf("encrypted_data" to content)) { filter { eq("id", id) } }
        else supabase.from("vault_items").insert(jsonOf("item_type" to "note", "label" to CRM_LABEL, "encrypted_data" to content, "storage_path" to null,
            "user_id" to supabase.auth.currentUserOrNull()?.id))
    }
}
