package com.elvisnkrumah.lifeos.domain.money

import com.elvisnkrumah.lifeos.core.data.str
import com.elvisnkrumah.lifeos.feature.vault.VaultCrypto
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The phone must read what the website's vault wrote and the other way round.
 * The envelope below was made with WebCrypto (the browser's API, run in Node)
 * using exactly src/lib/vaultCrypto.ts's parameters.
 */
class VaultCryptoTest {
    private val fromWeb = """{"v":1,"alg":"A256GCM","kdf":"PBKDF2-SHA256","iter":250000,"salt":"5f2i/DiYJOTUUuMlDSWnKA==","iv":"Z1SYAiFrS0ThHf6S","ct":"+HlLCXsJf2h11oBMK5aeBkxXIYhJTKI9LbMna4x3dc02KMyD4J4UOOtf/4VQd6SB/0jhI3Jd2ec6Pwyglm8FFfeOIjPcWBsqgy/HaFPG8ka7vyuWmnuslpAYBPRmDrkV"}"""

    @Test fun decryptsAnEntryTheWebsiteWrote() = runBlocking {
        assertTrue(VaultCrypto.isEnvelope(fromWeb))
        val key = VaultCrypto.deriveKey("correct horse battery", VaultCrypto.saltOf(fromWeb)!!)
        val plain = VaultCrypto.decrypt(fromWeb, key) as JsonObject
        assertEquals("pässwörd ₵1", plain.str("password"))
        assertEquals("elvis", plain.str("username"))
    }

    @Test fun wrongPassphraseReadsNothing() = runBlocking {
        val key = VaultCrypto.deriveKey("wrong", VaultCrypto.saltOf(fromWeb)!!)
        assertNull(VaultCrypto.decrypt(fromWeb, key))
    }

    @Test fun roundTripsANote() = runBlocking {
        val salt = VaultCrypto.newSalt()
        val key = VaultCrypto.deriveKey("another passphrase", salt)
        val sealed = VaultCrypto.encrypt(JsonPrimitive("bank PIN hint: grandma's birthday"), key, salt)
        assertEquals("bank PIN hint: grandma's birthday", (VaultCrypto.decrypt(sealed, key) as JsonPrimitive).content)
    }

    /** The stored passphrase check must match what the website computes (WebCrypto, same inputs). */
    @Test fun passphraseCheckMatchesTheWebsite() = runBlocking {
        val key = VaultCrypto.deriveKey("correct horse battery", VaultCrypto.saltOf(fromWeb)!!)
        assertEquals("xDXAB9aXsvtwdWtPF0lPylAzyGMZZcKZP7iY81qoB5s=", VaultCrypto.checkOf(key))
    }

    @Test fun triesTheLikeliestKeyboardSlips() {
        val tries = VaultCrypto.candidates("correct horse battery ")
        assertEquals("correct horse battery ", tries.first())
        assertTrue("correct horse battery" in tries)
        assertTrue("Correct horse battery" in tries)
        assertEquals(listOf("1234abcd"), VaultCrypto.candidates("1234abcd"))
    }

    @Test fun legacyPlaintextPassesThrough() {
        assertEquals("just text", (VaultCrypto.decrypt("just text", null) as JsonPrimitive).content)
    }
}
