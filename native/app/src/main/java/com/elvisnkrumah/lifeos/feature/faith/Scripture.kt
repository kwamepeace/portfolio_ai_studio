package com.elvisnkrumah.lifeos.feature.faith

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap

/**
 * The bundled Bible and the Daily Word.
 *
 * Both come from the web app at build time: public/bible (KJV and WEB, public
 * domain) is copied into the APK's assets by Gradle, and daily_words.json is
 * exported from src/lib/faith/daily.ts. So Scripture is always offline and
 * always the same text the website shows.
 */

@Serializable
data class BookInfo(val id: String, val name: String, val chapters: Int, val testament: String)

data class Passage(val book: String, val chapter: Int, val verse: Int? = null, val to: Int? = null)

@Serializable
private data class WordJson(val b: String, val c: Int, val v: Int? = null, val t: Int? = null, val theme: String, val reflect: String, val act: String)

data class DailyWord(val ref: Passage, val theme: String, val reflect: String, val act: String)

private val json = Json { ignoreUnknownKeys = true }

class DailyWords(private val context: Context) {
    private val words: List<DailyWord> by lazy {
        val text = context.assets.open("daily_words.json").bufferedReader().use { it.readText() }
        json.decodeFromString<List<WordJson>>(text).map { DailyWord(Passage(it.b, it.c, it.v, it.t), it.theme, it.reflect, it.act) }
    }

    /** Consecutive days take consecutive passages; the year offset moves each date to a new one next year (as lib/faith/daily.ts). */
    fun forDate(date: LocalDate = LocalDate.now()): DailyWord {
        val i = ((date.dayOfYear - 1) + date.year * 7) % words.size
        return words[i]
    }
}

object Bible {
    private var books: List<BookInfo>? = null
    private val cache = ConcurrentHashMap<String, List<List<String>>>()

    suspend fun books(context: Context): List<BookInfo> = books ?: withContext(Dispatchers.IO) {
        val text = context.assets.open("bible/books.json").bufferedReader().use { it.readText() }
        json.decodeFromString<List<BookInfo>>(text).also { books = it }
    }

    private suspend fun book(context: Context, translation: String, id: String): List<List<String>> =
        cache["$translation/$id"] ?: withContext(Dispatchers.IO) {
            val text = context.assets.open("bible/$translation/$id.json").bufferedReader().use { it.readText() }
            json.decodeFromString<List<List<String>>>(text).also { cache["$translation/$id"] = it }
        }

    /** Verses as (number, text). A missing chapter gives an empty list. */
    suspend fun passage(context: Context, translation: String, p: Passage): List<Pair<Int, String>> {
        val verses = book(context, translation, p.book).getOrNull(p.chapter - 1) ?: return emptyList()
        val from = p.verse ?: 1
        val to = minOf(p.to ?: p.verse ?: verses.size, verses.size)
        return (from..to).map { it to verses[it - 1] }
    }

    /** "John 3:16–17". */
    suspend fun format(context: Context, p: Passage): String {
        val name = books(context).firstOrNull { it.id == p.book }?.name ?: p.book.uppercase()
        if (p.verse == null) return "$name ${p.chapter}"
        return "$name ${p.chapter}:${p.verse}" + if (p.to != null && p.to != p.verse) "–${p.to}" else ""
    }
}
