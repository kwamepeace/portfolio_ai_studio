package com.elvisnkrumah.lifeos.core.lock

import android.os.SystemClock
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Whether the app is locked. Locked on a cold start, and again after 30
 * seconds in the background, matching the web app's AppLock.
 */
object AppLockState {
    private const val GRACE_MS = 30_000L
    private val _locked = MutableStateFlow(true)
    val locked: StateFlow<Boolean> = _locked.asStateFlow()
    private var leftAt = 0L

    fun onBackground() {
        leftAt = SystemClock.elapsedRealtime()
    }

    fun onForeground() {
        if (leftAt != 0L && SystemClock.elapsedRealtime() - leftAt > GRACE_MS) {
            _locked.value = true
        }
        leftAt = 0L
    }

    fun unlock() {
        leftAt = 0L
        _locked.value = false
    }

    fun lock() {
        _locked.value = true
    }
}

sealed interface UnlockResult {
    data object Succeeded : UnlockResult
    data object Cancelled : UnlockResult
    data class Failed(val message: String) : UnlockResult
}

private const val AUTHENTICATORS = BIOMETRIC_WEAK or DEVICE_CREDENTIAL
private val promptInFlight = AtomicBoolean(false)

/** What the phone can unlock with, for the settings row. */
fun lockMethod(activity: FragmentActivity): String? {
    val bm = BiometricManager.from(activity)
    return when {
        bm.canAuthenticate(BIOMETRIC_WEAK) == BiometricManager.BIOMETRIC_SUCCESS -> "Fingerprint or face"
        bm.canAuthenticate(AUTHENTICATORS) == BiometricManager.BIOMETRIC_SUCCESS -> "Screen lock (PIN, pattern or password)"
        else -> null
    }
}

/** Whether the phone has a fingerprint, face or screen lock the app can use. */
fun canLock(activity: FragmentActivity): Boolean =
    BiometricManager.from(activity).canAuthenticate(AUTHENTICATORS) == BiometricManager.BIOMETRIC_SUCCESS

/**
 * Show the system unlock prompt safely:
 * - Never fires if the Activity is finishing/destroyed or not yet RESUMED.
 * - Guards against overlapping prompts when recompositions or double-taps occur.
 * - With no screen lock set on the phone there is nothing to check against, so
 *   the app opens rather than locking you out.
 */
fun promptUnlockDetailed(activity: FragmentActivity, onResult: (UnlockResult) -> Unit) {
    if (!canLock(activity)) {
        onResult(UnlockResult.Succeeded)
        return
    }
    if (activity.isFinishing || activity.isDestroyed || !activity.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) {
        onResult(UnlockResult.Cancelled)
        return
    }
    if (!promptInFlight.compareAndSet(false, true)) return

    val finish: (UnlockResult) -> Unit = { result ->
        promptInFlight.set(false)
        onResult(result)
    }

    val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(activity), object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
            finish(UnlockResult.Succeeded)
        }

        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
            val cancelled = errorCode == BiometricPrompt.ERROR_USER_CANCELED ||
                errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                errorCode == BiometricPrompt.ERROR_CANCELED
            if (cancelled) {
                finish(UnlockResult.Cancelled)
            } else {
                val msg = when (errorCode) {
                    BiometricPrompt.ERROR_LOCKOUT, BiometricPrompt.ERROR_LOCKOUT_PERMANENT ->
                        "Too many attempts. Wait a moment or use your screen lock PIN."
                    else -> errString.toString().ifBlank { "Couldn't verify your identity. Try again." }
                }
                finish(UnlockResult.Failed(msg))
            }
        }
    })

    runCatching {
        prompt.authenticate(
            BiometricPrompt.PromptInfo.Builder()
                .setTitle("Unlock Life OS")
                .setSubtitle("Verify your identity to access your finances")
                .setConfirmationRequired(false)
                .setAllowedAuthenticators(AUTHENTICATORS)
                .build()
        )
    }.onFailure {
        finish(UnlockResult.Failed("Biometric prompt couldn't open. Tap Unlock to try again."))
    }
}

/** Convenience wrapper used by Settings and LockOptIn. */
fun promptUnlock(activity: FragmentActivity, onResult: (Boolean) -> Unit) {
    promptUnlockDetailed(activity) { result -> onResult(result is UnlockResult.Succeeded) }
}

