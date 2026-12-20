package com.elvisnkrumah.lifeos.feature.auth

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Email
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.MarkEmailRead
import androidx.compose.material.icons.rounded.Person
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.elvisnkrumah.lifeos.R
import com.elvisnkrumah.lifeos.core.lock.AppLockState
import com.elvisnkrumah.lifeos.core.ui.SegmentedSwitch
import com.elvisnkrumah.lifeos.core.ui.enter
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme
import com.elvisnkrumah.lifeos.ui.LocalGraph
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.exception.AuthErrorCode
import io.github.jan.supabase.auth.exception.AuthRestException
import io.github.jan.supabase.auth.providers.builtin.Email
import io.github.jan.supabase.exceptions.HttpRequestException
import io.github.jan.supabase.exceptions.RestException
import io.ktor.client.plugins.HttpRequestTimeoutException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private const val MIN_PASSWORD = 8

/**
 * Sign in, or create an account. Every account sees only its own data: each
 * table's RLS is `auth.uid() = user_id`, so a new account starts empty.
 */
@Composable
fun SignInScreen() {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    var creating by rememberSaveable { mutableStateOf(false) }
    var name by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var confirmPassword by rememberSaveable { mutableStateOf("") }
    var show by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var info by remember { mutableStateOf<String?>(null) }

    fun switchMode(toCreating: Boolean) {
        if (busy || creating == toCreating) return
        creating = toCreating
        confirmPassword = ""
        error = null
        info = null
    }

    fun submit() {
        if (busy) return
        val address = email.trim()
        if (address.isEmpty()) {
            error = "Enter your email address."
            return
        }
        if (password.isEmpty()) {
            error = "Enter your password."
            return
        }
        if (creating) {
            if (password.length < MIN_PASSWORD) {
                error = "Use at least $MIN_PASSWORD characters for your password."
                return
            }
            if (password != confirmPassword) {
                error = "Your passwords don't match."
                return
            }
        }
        busy = true
        error = null
        info = null
        val cleanName = name.trim()
        scope.launch {
            try {
                // You're proving who you are; don't ask for a fingerprint too.
                // Done first so the lock screen can't flash up as the session lands.
                AppLockState.unlock()
                // The app lock is opt-in: whoever signs in is asked once. Reset
                // before the session lands, since this screen (and its scope) goes with it.
                graph.prefs.resetAppLockChoice()
                if (creating) {
                    graph.supabase.auth.signUpWith(Email) {
                        this.email = address
                        this.password = password
                        if (cleanName.isNotEmpty()) {
                            data = buildJsonObject {
                                put("display_name", cleanName)
                                put("full_name", cleanName)
                            }
                        }
                    }
                    // With email confirmation on there's no session yet.
                    if (graph.supabase.auth.currentSessionOrNull() == null) {
                        creating = false
                        password = ""
                        confirmPassword = ""
                        info = "Check $address for a link to confirm your account, then sign in here."
                        return@launch
                    }
                } else {
                    graph.supabase.auth.signInWith(Email) {
                        this.email = address
                        this.password = password
                    }
                }
                graph.scope.launch {
                    graph.sync.sync()
                    com.elvisnkrumah.lifeos.core.notify.Push.register(graph.supabase)
                }
            } catch (e: Exception) {
                error = if (creating) signUpError(e) else signInError(e)
            } finally {
                busy = false
            }
        }
    }

    val passwordsMismatch = creating && confirmPassword.isNotEmpty() && password != confirmPassword
    val fieldShape = RoundedCornerShape(16.dp)

    Column(
        Modifier
            .fillMaxSize()
            .systemBarsPadding()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            Modifier.widthIn(max = 420.dp).fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(
                Modifier
                    .size(116.dp)
                    .background(
                        Brush.radialGradient(
                            colors = listOf(
                                MaterialTheme.colorScheme.primary.copy(alpha = 0.22f),
                                Color.Transparent,
                            ),
                        ),
                        CircleShape,
                    ),
                contentAlignment = Alignment.Center,
            ) {
                AppMark(Modifier.enter().size(80.dp))
            }
            Spacer(Modifier.height(10.dp))
            Text(
                "Life OS",
                style = MaterialTheme.typography.headlineMedium,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(2.dp))
            Text(
                "Faith · Money · Growth",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(22.dp))

            Surface(
                shape = RoundedCornerShape(26.dp),
                color = MaterialTheme.colorScheme.surfaceContainer,
                border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
                shadowElevation = if (LifeTheme.colors.isDark) 0.dp else 4.dp,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Column(Modifier.fillMaxWidth().padding(20.dp)) {
                    SegmentedSwitch(
                        options = listOf("Sign in", "Create account"),
                        selectedIndex = if (creating) 1 else 0,
                        onSelect = { idx -> switchMode(idx == 1) },
                    )
                    Spacer(Modifier.height(18.dp))
                    Text(
                        if (creating) "Create your account" else "Welcome back",
                        style = MaterialTheme.typography.titleLarge,
                    )
                    Spacer(Modifier.height(2.dp))
                    Text(
                        if (creating) "Start your own private Life OS workspace."
                        else "Sign in to your private workspace.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(18.dp))

                    AnimatedVisibility(visible = creating) {
                        Column {
                            OutlinedTextField(
                                value = name,
                                onValueChange = { name = it },
                                label = { Text("Your name (optional)") },
                                leadingIcon = { Icon(Icons.Rounded.Person, null, modifier = Modifier.size(20.dp)) },
                                singleLine = true,
                                shape = fieldShape,
                                keyboardOptions = KeyboardOptions(
                                    capitalization = KeyboardCapitalization.Words,
                                    imeAction = ImeAction.Next,
                                ),
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Spacer(Modifier.height(12.dp))
                        }
                    }

                    OutlinedTextField(
                        value = email,
                        onValueChange = { email = it },
                        label = { Text("Email") },
                        leadingIcon = { Icon(Icons.Rounded.Email, null, modifier = Modifier.size(20.dp)) },
                        singleLine = true,
                        shape = fieldShape,
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Email,
                            imeAction = ImeAction.Next,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Spacer(Modifier.height(12.dp))

                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = { Text("Password") },
                        leadingIcon = { Icon(Icons.Rounded.Lock, null, modifier = Modifier.size(20.dp)) },
                        singleLine = true,
                        shape = fieldShape,
                        supportingText = if (creating) {
                            { Text("At least $MIN_PASSWORD characters") }
                        } else null,
                        visualTransformation = if (show) VisualTransformation.None else PasswordVisualTransformation(),
                        trailingIcon = {
                            IconButton(onClick = { show = !show }) {
                                Icon(
                                    if (show) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility,
                                    if (show) "Hide password" else "Show password",
                                )
                            }
                        },
                        keyboardOptions = KeyboardOptions(
                            keyboardType = KeyboardType.Password,
                            imeAction = if (creating) ImeAction.Next else ImeAction.Done,
                        ),
                        keyboardActions = KeyboardActions(onDone = { if (!creating) submit() }),
                        modifier = Modifier.fillMaxWidth(),
                    )

                    AnimatedVisibility(visible = creating) {
                        Column {
                            Spacer(Modifier.height(10.dp))
                            OutlinedTextField(
                                value = confirmPassword,
                                onValueChange = { confirmPassword = it },
                                label = { Text("Confirm password") },
                                leadingIcon = { Icon(Icons.Rounded.Shield, null, modifier = Modifier.size(20.dp)) },
                                singleLine = true,
                                shape = fieldShape,
                                isError = passwordsMismatch,
                                supportingText = if (passwordsMismatch) {
                                    { Text("Passwords don't match yet") }
                                } else null,
                                visualTransformation = if (show) VisualTransformation.None else PasswordVisualTransformation(),
                                keyboardOptions = KeyboardOptions(
                                    keyboardType = KeyboardType.Password,
                                    imeAction = ImeAction.Done,
                                ),
                                keyboardActions = KeyboardActions(onDone = { submit() }),
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                    }

                    if (error != null) {
                        Spacer(Modifier.height(12.dp))
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = MaterialTheme.colorScheme.error.copy(alpha = 0.11f),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.error.copy(alpha = 0.28f)),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Row(
                                Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.Top,
                            ) {
                                Icon(
                                    Icons.Rounded.ErrorOutline,
                                    null,
                                    tint = MaterialTheme.colorScheme.error,
                                    modifier = Modifier.size(18.dp).padding(top = 1.dp),
                                )
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    error!!,
                                    color = MaterialTheme.colorScheme.error,
                                    style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
                                )
                            }
                        }
                    }

                    if (info != null) {
                        Spacer(Modifier.height(12.dp))
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = MaterialTheme.colorScheme.primary.copy(alpha = 0.10f),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.28f)),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Row(
                                Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.Top,
                            ) {
                                Icon(
                                    Icons.Rounded.MarkEmailRead,
                                    null,
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(18.dp).padding(top = 1.dp),
                                )
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    info!!,
                                    color = MaterialTheme.colorScheme.onSurface,
                                    style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
                                )
                            }
                        }
                    }

                    Spacer(Modifier.height(18.dp))
                    Button(
                        onClick = ::submit,
                        enabled = !busy,
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.fillMaxWidth().height(54.dp),
                    ) {
                        if (busy) {
                            CircularProgressIndicator(
                                Modifier.size(22.dp),
                                strokeWidth = 2.dp,
                                color = MaterialTheme.colorScheme.onPrimary,
                            )
                        } else {
                            Text(
                                if (creating) "Create account" else "Sign in",
                                style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                            )
                        }
                    }
                }
            }

            Spacer(Modifier.height(10.dp))
            TextButton(enabled = !busy, onClick = { switchMode(!creating) }) {
                Text(if (creating) "Already have an account? Sign in" else "New here? Create an account")
            }
            Spacer(Modifier.height(4.dp))
            Text(
                "Private · protected by your account and row-level security",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
        }
    }
}

/** The launcher icon's two layers, drawn as a circle (painterResource can't load the adaptive-icon XML). */
@Composable
fun AppMark(modifier: Modifier = Modifier) {
    Box(modifier.clip(CircleShape)) {
        Image(
            painterResource(R.mipmap.ic_launcher_background),
            null,
            Modifier.fillMaxSize(),
            contentScale = ContentScale.Crop,
        )
        Image(
            painterResource(R.mipmap.ic_launcher_foreground),
            null,
            Modifier.fillMaxSize(),
            contentScale = ContentScale.Crop,
        )
    }
}

private fun signUpError(e: Exception): String = when {
    e is AuthRestException && e.error in setOf("user_already_exists", "email_exists") ->
        "There's already an account with that email. Sign in instead."
    e is AuthRestException && e.error == "weak_password" ->
        "That password is too easy to guess. Try a longer one."
    e is AuthRestException && e.error == "email_address_invalid" ->
        "That email address doesn't look right."
    e is AuthRestException && e.error == "signup_disabled" ->
        "New accounts aren't open right now."
    // Supabase's built-in mailer sends only a few confirmation emails an hour per project.
    e is AuthRestException && e.error == "over_email_send_rate_limit" ->
        "The confirmation email couldn't be sent: the hourly limit for sign-up emails is used up. Try again in about an hour."
    else -> signInError(e).replace("Couldn't sign in", "Couldn't create the account")
}

/**
 * Say what actually went wrong. "Check your connection" for every failure sent
 * people hunting for a Wi-Fi problem while the server itself was overloaded.
 */
private fun signInError(e: Exception): String = when {
    e is AuthRestException && e.errorCode == AuthErrorCode.InvalidCredentials -> "Wrong email or password."
    e is AuthRestException && e.errorCode == AuthErrorCode.EmailNotConfirmed -> "Confirm your email first, then sign in."
    e is RestException && e.statusCode >= 500 ->
        "The Life OS server isn't responding properly right now (error ${e.statusCode}). Your connection is fine. Try again in a minute."
    e is HttpRequestTimeoutException || (e is HttpRequestException && e.cause is HttpRequestTimeoutException) ->
        "The server took too long to answer. It may be busy; try again in a minute."
    e is HttpRequestException -> "Couldn't reach the server. Check that you're online."
    else -> "Couldn't sign in: " + (e.message?.lineSequence()?.firstOrNull()?.take(120) ?: e.javaClass.simpleName)
}
