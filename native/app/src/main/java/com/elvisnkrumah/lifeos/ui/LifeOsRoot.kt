package com.elvisnkrumah.lifeos.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.withResumed
import com.elvisnkrumah.lifeos.AppGraph
import com.elvisnkrumah.lifeos.core.lock.AppLockState
import com.elvisnkrumah.lifeos.core.lock.UnlockResult
import com.elvisnkrumah.lifeos.core.lock.canLock
import com.elvisnkrumah.lifeos.core.lock.lockMethod
import com.elvisnkrumah.lifeos.core.lock.promptUnlock
import com.elvisnkrumah.lifeos.core.lock.promptUnlockDetailed
import com.elvisnkrumah.lifeos.core.prefs.AppPrefs
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.feature.auth.AppMark
import com.elvisnkrumah.lifeos.feature.auth.SignInScreen
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.status.SessionStatus
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

val LocalGraph = staticCompositionLocalOf<AppGraph> { error("AppGraph not provided") }

private enum class Gate { Loading, SignedOut, Locked, Open }

/** Signed out → sign-in; signed in but locked → unlock; otherwise the app. */
@Composable
fun LifeOsRoot(activity: FragmentActivity, prefs: AppPrefs?) {
    val graph = LocalGraph.current
    val status by graph.supabase.auth.sessionStatus.collectAsState()
    val locked by AppLockState.locked.collectAsState()

    val gate = when {
        prefs == null || status is SessionStatus.Initializing -> Gate.Loading
        status is SessionStatus.NotAuthenticated -> Gate.SignedOut
        // A failed refresh (offline) keeps the saved session; the data is local anyway.
        prefs.appLock && locked -> Gate.Locked
        else -> Gate.Open
    }

    Surface(color = MaterialTheme.colorScheme.background, modifier = Modifier.fillMaxSize()) {
        AnimatedContent(gate, transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "gate") { g ->
            when (g) {
                Gate.Loading -> Column(
                    Modifier.fillMaxSize().systemBarsPadding(),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    AppMark(Modifier.size(72.dp))
                    Spacer(Modifier.height(20.dp))
                    CircularProgressIndicator(Modifier.size(28.dp), strokeWidth = 2.5.dp)
                }
                Gate.SignedOut -> SignInScreen()
                Gate.Locked -> LockScreen(activity)
                Gate.Open -> MainScaffold()
            }
        }
    }
    if (gate == Gate.Open && prefs != null && !prefs.lockAsked) LockOptIn(activity)
}

/**
 * The app lock is optional. Asked once after signing in; Settings can change
 * it later. Turning it on runs the prompt first, so it's proven to work.
 */
@Composable
private fun LockOptIn(activity: FragmentActivity) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    // No fingerprint, face or screen lock on this phone: nothing to offer.
    LaunchedEffect(Unit) { if (!canLock(activity)) graph.prefs.setAppLock(false) }
    if (!canLock(activity)) return
    val method = lockMethod(activity)?.replaceFirstChar { it.lowercase() } ?: "your screen lock"
    AlertDialog(
        onDismissRequest = {},
        icon = { Icon(Icons.Rounded.Fingerprint, null) },
        title = { Text("Lock Life OS?") },
        text = { Text("Ask for $method when the app opens and after 30 seconds away. You can change this any time in Settings.") },
        confirmButton = {
            Button(onClick = {
                promptUnlock(activity) { ok -> if (ok) scope.launch { graph.prefs.setAppLock(true) } }
            }) { Text("Turn on") }
        },
        dismissButton = { TextButton(onClick = { scope.launch { graph.prefs.setAppLock(false) } }) { Text("Not now") } },
    )
}

@Composable
private fun LockScreen(activity: FragmentActivity) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val lifecycleOwner = LocalLifecycleOwner.current
    val profile by graph.profile.profile.collectAsState(initial = graph.profile.current())
    val method = remember(activity) { lockMethod(activity) ?: "device lock" }

    var statusNote by remember { mutableStateOf<String?>(null) }
    var signingOut by remember { mutableStateOf(false) }
    var autoPrompted by remember { mutableStateOf(false) }

    fun ask() {
        statusNote = null
        promptUnlockDetailed(activity) { result ->
            when (result) {
                UnlockResult.Succeeded -> AppLockState.unlock()
                UnlockResult.Cancelled -> statusNote = "Verification dismissed. Tap below to unlock."
                is UnlockResult.Failed -> statusNote = result.message
            }
        }
    }

    // Wait for the screen transition + RESUMED lifecycle state before showing
    // the system biometric sheet so it never flickers or opens over a half-drawn frame.
    LaunchedEffect(lifecycleOwner) {
        if (autoPrompted) return@LaunchedEffect
        lifecycleOwner.lifecycle.withResumed { }
        delay(240)
        if (!autoPrompted && lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) {
            autoPrompted = true
            ask()
        }
    }

    Box(
        Modifier
            .fillMaxSize()
            .systemBarsPadding()
            .padding(horizontal = 24.dp, vertical = 32.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            Modifier.widthIn(max = 400.dp).fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            AppMark(Modifier.size(76.dp))
            Spacer(Modifier.height(16.dp))
            Text(
                text = if (profile.firstName.isNotBlank()) "Welcome back, ${profile.firstName}" else "Life OS",
                style = MaterialTheme.typography.headlineSmall,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(4.dp))
            Text(
                text = "Your accounts and notes are protected",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )

            Spacer(Modifier.height(28.dp))

            Surface(
                shape = RoundedCornerShape(26.dp),
                color = MaterialTheme.colorScheme.surfaceContainer,
                border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
                shadowElevation = if (LifeTheme.colors.isDark) 0.dp else 4.dp,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(
                    Modifier.fillMaxWidth().padding(24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(
                        Modifier
                            .size(64.dp)
                            .clip(CircleShape)
                            .background(MaterialTheme.colorScheme.primary.copy(alpha = 0.12f)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            Icons.Rounded.Fingerprint,
                            contentDescription = "Unlock with biometrics",
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(34.dp),
                        )
                    }
                    Spacer(Modifier.height(16.dp))
                    Text(
                        text = "Unlock with ${method.lowercase()}",
                        style = MaterialTheme.typography.titleMedium,
                        textAlign = TextAlign.Center,
                    )
                    if (statusNote != null) {
                        Spacer(Modifier.height(8.dp))
                        Text(
                            text = statusNote!!,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                        )
                    }
                    Spacer(Modifier.height(20.dp))
                    Button(
                        onClick = ::ask,
                        enabled = !signingOut,
                        modifier = Modifier.fillMaxWidth().height(52.dp),
                    ) {
                        Text("Unlock")
                    }
                }
            }

            Spacer(Modifier.height(14.dp))
            TextButton(
                enabled = !signingOut,
                onClick = {
                    signingOut = true
                    scope.launch {
                        runCatching { graph.supabase.auth.signOut() }
                        signingOut = false
                    }
                },
            ) {
                Text("Sign out & switch account")
            }
        }
    }
}

