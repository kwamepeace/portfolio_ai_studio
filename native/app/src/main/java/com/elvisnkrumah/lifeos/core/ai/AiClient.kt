package com.elvisnkrumah.lifeos.core.ai

import com.elvisnkrumah.lifeos.BuildConfig
import com.elvisnkrumah.lifeos.core.data.LifeJson
import com.elvisnkrumah.lifeos.core.data.str
import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.auth
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import java.io.InterruptedIOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.UnknownHostException

/**
 * The website's AI routes (/api/ai/chat and the /api/insights routes), signed in with the
 * app's session token. Each route answers within ~45 s (generateContent's
 * budget) under a 60 s server limit, so the app waits a little longer than that
 * and turns every failure into a sentence that says what to do.
 */
class AiClient(private val supabase: SupabaseClient) {

    class AiError(message: String) : Exception(message)

    suspend fun post(path: String, body: JsonObject): JsonObject = withContext(Dispatchers.IO) {
        // Refreshes a stale token first, so a long-idle app doesn't fail its first question.
        val token = runCatching { supabase.auth.currentSessionOrNull()?.let { supabase.auth.currentAccessTokenOrNull() } }.getOrNull()
            ?: throw AiError("Sign in again to use the AI features.")
        val c = URL("${BuildConfig.SITE_URL}$path").openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"; c.doOutput = true
            c.connectTimeout = 10_000; c.readTimeout = 70_000
            c.setRequestProperty("Content-Type", "application/json")
            c.setRequestProperty("Authorization", "Bearer $token")
            c.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = c.responseCode
            val text = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.readText() ?: ""
            val json = runCatching { LifeJson.parseToJsonElement(text).jsonObject }.getOrNull()
            when {
                code in 200..299 && json != null -> json
                code == 404 -> throw AiError("The AI didn't accept this sign-in. Sign out and back in, then try again.")
                code == 504 || code == 408 -> throw AiError(json?.str("error") ?: "The AI took too long to answer. Try again in a moment, or ask something narrower.")
                code == 429 -> throw AiError(json?.str("error") ?: "The AI's free quota is used up for this minute. Try again shortly.")
                code == 503 -> throw AiError(json?.str("error") ?: "The AI is busy right now. Try again in a few seconds.")
                else -> throw AiError(json?.str("error") ?: "The AI request failed ($code).")
            }
        } catch (e: AiError) {
            throw e
        } catch (e: InterruptedIOException) {
            throw AiError("The AI took too long to answer. Try again in a moment, or ask something narrower.")
        } catch (e: UnknownHostException) {
            throw AiError("You're offline. The AI needs a connection; everything else works without one.")
        } catch (e: java.io.IOException) {
            throw AiError("Couldn't reach the AI. Check your connection and try again.")
        } finally {
            c.disconnect()
        }
    }
}
