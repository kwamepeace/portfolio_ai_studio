package com.elvisnkrumah.lifeos

import android.os.Build
import android.os.Bundle
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.fragment.app.FragmentActivity
import com.elvisnkrumah.lifeos.core.prefs.AppPrefs
import com.elvisnkrumah.lifeos.core.prefs.ThemeMode
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.ui.LifeOsRoot
import com.elvisnkrumah.lifeos.ui.LocalGraph

/** Where a tapped notification wants to land; MainScaffold consumes it. */
object PendingRoute {
    val route = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)
    fun from(intent: android.content.Intent?) {
        val i = intent ?: return
        // A reminder or shortcut names its tab; a server push carries the web url it was written for.
        (i.getStringExtra(com.elvisnkrumah.lifeos.core.notify.Reminders.EXTRA_ROUTE)
            ?: com.elvisnkrumah.lifeos.core.notify.Push.routeFor(i.getStringExtra("url")))?.let { route.value = it }
    }
}

/**
 * Coming back to the app after being away starts on Home, wherever you left
 * it. A quick switch to another app and straight back (under 30 s, the same
 * grace as the app lock) keeps your place. Starts set, so a process Android
 * restored from saved state opens on Home too.
 */
object ReturnHome {
    private const val AWAY_MS = 30_000L
    val due = kotlinx.coroutines.flow.MutableStateFlow(true)
    private var leftAt = 0L

    fun onBackground() { leftAt = android.os.SystemClock.elapsedRealtime() }
    fun onForeground() {
        if (leftAt != 0L && android.os.SystemClock.elapsedRealtime() - leftAt > AWAY_MS) due.value = true
    }
}

// FragmentActivity, not ComponentActivity: BiometricPrompt needs fragments.
class MainActivity : FragmentActivity() {
    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        PendingRoute.from(intent)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // Money on screen: keep it out of the recent-apps thumbnail.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) setRecentsScreenshotEnabled(false)

        PendingRoute.from(intent)
        val graph = (application as LifeOsApp).graph
        setContent {
            val loadedPrefs by graph.prefs.flow.collectAsState(initial = null)
            val effectivePrefs = loadedPrefs ?: AppPrefs()
            val dark = when (effectivePrefs.theme) {
                ThemeMode.System -> isSystemInDarkTheme()
                ThemeMode.Light -> false
                ThemeMode.Dark -> true
            }
            LaunchedEffect(effectivePrefs.hideAmounts) { com.elvisnkrumah.lifeos.core.prefs.Privacy.hidden = effectivePrefs.hideAmounts }
            // Status and navigation bar icons follow the app's theme, not just the system's.
            LaunchedEffect(dark) {
                val style = if (dark) SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
                else SystemBarStyle.light(android.graphics.Color.TRANSPARENT, android.graphics.Color.TRANSPARENT)
                enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
            }
            CompositionLocalProvider(LocalGraph provides graph) {
                LifeTheme(mode = effectivePrefs.theme, dynamicColor = effectivePrefs.dynamicColor) {
                    LifeOsRoot(activity = this, prefs = loadedPrefs)
                }
            }
        }
    }
}
