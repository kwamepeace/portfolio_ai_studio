package com.elvisnkrumah.lifeos.core.prefs

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

enum class ThemeMode { System, Light, Dark }

data class AppPrefs(
    val theme: ThemeMode = ThemeMode.System,
    /** Material You: take colours from the wallpaper (Android 12+). */
    val dynamicColor: Boolean = false,
    val appLock: Boolean = true,
    /**
     * Whether you've been asked about the app lock. It's opt-in: a new
     * account is asked once after signing in. Defaults true so the question
     * doesn't flash up before the real settings have loaded.
     */
    val lockAsked: Boolean = true,
    val reminders: Boolean = true,
    /** Show amounts on the home-screen balance widget, which sits outside the app lock. */
    val widgetAmounts: Boolean = true,
    /** Privacy mode: show ₵*** (one asterisk per digit) instead of amounts everywhere in the app. */
    val hideAmounts: Boolean = false,
)

private val Context.store by preferencesDataStore("lifeos_prefs")

/** Device-only settings. Anything that should follow the user across devices belongs in Supabase instead. */
class Prefs(private val context: Context) {
    private val theme = stringPreferencesKey("theme")
    private val dynamic = booleanPreferencesKey("dynamic_color")
    private val lock = booleanPreferencesKey("app_lock")
    private val lockAsked = booleanPreferencesKey("app_lock_asked")
    private val reminders = booleanPreferencesKey("reminders")
    private val widgetAmounts = booleanPreferencesKey("widget_amounts")
    private val hideAmounts = booleanPreferencesKey("hide_amounts")

    val flow: Flow<AppPrefs> = context.store.data.map { p ->
        AppPrefs(
            theme = p[theme]?.let { runCatching { ThemeMode.valueOf(it) }.getOrNull() } ?: ThemeMode.System,
            dynamicColor = p[dynamic] ?: false,
            appLock = p[lock] ?: true,
            // Anyone who already set the lock either way has made their choice.
            lockAsked = p[lockAsked] ?: (p[lock] != null),
            reminders = p[reminders] ?: true,
            widgetAmounts = p[widgetAmounts] ?: true,
            hideAmounts = p[hideAmounts] ?: false,
        )
    }

    suspend fun setTheme(mode: ThemeMode) = context.store.edit { it[theme] = mode.name }
    suspend fun setDynamicColor(on: Boolean) = context.store.edit { it[dynamic] = on }
    suspend fun setAppLock(on: Boolean) = context.store.edit { it[lock] = on; it[lockAsked] = true }
    /** After a fresh sign-in: lock off until you choose to turn it on. */
    suspend fun resetAppLockChoice() = context.store.edit { it[lock] = false; it[lockAsked] = false }
    suspend fun setReminders(on: Boolean) = context.store.edit { it[reminders] = on }
    suspend fun setWidgetAmounts(on: Boolean) = context.store.edit { it[widgetAmounts] = on }
    suspend fun setHideAmounts(on: Boolean) = context.store.edit { it[hideAmounts] = on }
}
