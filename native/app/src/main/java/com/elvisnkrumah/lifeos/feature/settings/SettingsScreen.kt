package com.elvisnkrumah.lifeos.feature.settings

import android.content.Intent
import android.os.Build
import android.provider.Settings
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Logout
import androidx.compose.material.icons.rounded.Alarm
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.Download
import androidx.compose.material.icons.rounded.Upload
import androidx.compose.material.icons.rounded.Widgets
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material.icons.automirrored.rounded.KeyboardArrowRight
import androidx.compose.material3.Icon
import com.elvisnkrumah.lifeos.ui.ProfileRoute
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import com.elvisnkrumah.lifeos.core.sync.Backup
import androidx.compose.material.icons.rounded.Fingerprint
import androidx.compose.material.icons.rounded.Info
import androidx.compose.material.icons.rounded.Mail
import androidx.compose.material.icons.rounded.Notifications
import androidx.compose.material.icons.rounded.Palette
import androidx.compose.material.icons.rounded.Sync
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.fragment.app.FragmentActivity
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.BuildConfig
import com.elvisnkrumah.lifeos.core.lock.lockMethod
import com.elvisnkrumah.lifeos.core.lock.promptUnlock
import com.elvisnkrumah.lifeos.core.prefs.AppPrefs
import com.elvisnkrumah.lifeos.core.prefs.ThemeMode
import com.elvisnkrumah.lifeos.core.ui.Avatar
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.core.ui.RowDivider
import com.elvisnkrumah.lifeos.core.ui.SettingsGroup
import com.elvisnkrumah.lifeos.core.ui.SettingsRow
import com.elvisnkrumah.lifeos.core.ui.SwitchRow
import com.elvisnkrumah.lifeos.ui.LocalGraph
import io.github.jan.supabase.auth.auth
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant

private fun ago(t: Instant?): String {
    if (t == null) return "Not yet this session"
    val s = Duration.between(t, Instant.now()).seconds
    return when {
        s < 45 -> "Synced just now"
        s < 3600 -> "Synced ${s / 60} min ago"
        else -> "Synced ${s / 3600} h ago"
    }
}

@Composable
fun SettingsScreen(nav: NavController) {
    val graph = LocalGraph.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val prefs by graph.prefs.flow.collectAsState(initial = AppPrefs())
    val sync by graph.sync.state.collectAsState()
    val online by graph.sync.online.collectAsState()
    val pending by graph.db.mutations().observeCount().collectAsState(initial = 0)
    val email = graph.supabase.auth.currentUserOrNull()?.email ?: ""
    val profile by graph.profile.profile.collectAsState(initial = graph.profile.current())
    val method = remember { (context as? FragmentActivity)?.let(::lockMethod) }
    var themeDialog by remember { mutableStateOf(false) }
    var signOutDialog by remember { mutableStateOf(false) }
    var signingOut by remember { mutableStateOf(false) }
    var unsynced by remember { mutableIntStateOf(0) }
    LaunchedEffect(signOutDialog) { if (signOutDialog) unsynced = graph.pendingChanges() }
    var backupStatus by remember { mutableStateOf<String?>(null) }
    var restoreUri by remember { mutableStateOf<android.net.Uri?>(null) }
    val saveBackup = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) scope.launch {
            backupStatus = runCatching { "Saved ${Backup.export(context, graph, uri)} records" }.getOrElse { it.message ?: "Backup failed" }
        }
    }
    val openBackup = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> restoreUri = uri }

    LifeScreen(title = "Settings", onBack = { nav.popBackStack() }) { padding ->
        LazyColumn(Modifier.padding(padding), contentPadding = PaddingValues(bottom = 24.dp)) {
            item {
                Surface(onClick = { nav.navigate(ProfileRoute) }, shape = MaterialTheme.shapes.extraLarge, color = MaterialTheme.colorScheme.surfaceContainer, modifier = Modifier.fillMaxWidth().padding(16.dp, 8.dp)) {
                    Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Avatar(profile.name.ifBlank { email }.take(2).uppercase().ifEmpty { "LO" })
                        Spacer(Modifier.width(16.dp))
                        Column(Modifier.weight(1f)) {
                            Text(profile.name.ifBlank { email.ifEmpty { "Signed in" } }, style = MaterialTheme.typography.titleMedium)
                            Text(if (profile.name.isBlank()) "Set up your profile" else email, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Icon(Icons.AutoMirrored.Rounded.KeyboardArrowRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            item {
                SettingsGroup("Appearance") {
                    SettingsRow(Icons.Rounded.DarkMode, "Theme", when (prefs.theme) {
                        ThemeMode.System -> "Follow system"; ThemeMode.Light -> "Light"; ThemeMode.Dark -> "Dark"
                    }, onClick = { themeDialog = true })
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        RowDivider()
                        SwitchRow(Icons.Rounded.Palette, "Wallpaper colours", "Use your wallpaper's colours (Material You)", prefs.dynamicColor, tint = Color(0xFFEC4899)) {
                            scope.launch { graph.prefs.setDynamicColor(it) }
                        }
                    }
                }
            }
            item {
                SettingsGroup("Security") {
                    SwitchRow(
                        Icons.Rounded.Fingerprint, "App lock",
                        if (method == null) "Set a fingerprint or screen lock on your phone to use this"
                        else "On open and after 30 seconds away · $method",
                        prefs.appLock && method != null, tint = Color(0xFF8B5CF6),
                    ) { on ->
                        val activity = context as? FragmentActivity
                        when {
                            !on -> scope.launch { graph.prefs.setAppLock(false) }
                            // Turning it on proves the unlock works first, so you can't lock yourself out.
                            activity != null && method != null -> promptUnlock(activity) { ok -> if (ok) scope.launch { graph.prefs.setAppLock(true) } }
                        }
                    }
                    RowDivider()
                    SwitchRow(
                        Icons.Rounded.VisibilityOff, "Hide amounts",
                        "Show ₵**** (one * per digit) instead of figures everywhere. The eye on Home flips it too",
                        prefs.hideAmounts, tint = Color(0xFF8B5CF6),
                    ) { scope.launch { graph.prefs.setHideAmounts(it) } }
                    RowDivider()
                    SwitchRow(
                        Icons.Rounded.Widgets, "Amounts on the balance widget",
                        "The widget sits outside the app lock; turn off to show ₵**** instead",
                        prefs.widgetAmounts, tint = Color(0xFF8B5CF6),
                    ) { scope.launch { graph.prefs.setWidgetAmounts(it) } }
                }
            }
            item {
                SettingsGroup("Notifications", note = "Sound, banners and do-not-disturb are managed by Android.") {
                    SwitchRow(Icons.Rounded.Alarm, "Daily reminders", "Daily Word at 6:00 and an evening check-in at 20:30", prefs.reminders, tint = Color(0xFF0A84FF)) {
                        scope.launch { graph.prefs.setReminders(it) }
                    }
                    RowDivider()
                    SettingsRow(Icons.Rounded.Notifications, "Notification settings", "Open Android's settings for Life OS", tint = Color(0xFF0A84FF), chevron = true, onClick = {
                        context.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
                    })
                }
            }
            item {
                SettingsGroup("Data & sync", note = "Your data is stored on Supabase in plain text, protected by your sign-in. This phone keeps a copy so the app works offline. Backups are plain JSON: keep them somewhere private.") {
                    SettingsRow(
                        Icons.Rounded.Sync, "Sync now",
                        when {
                            !online -> if (pending > 0) "Offline · $pending change${if (pending == 1) "" else "s"} will sync when you're back" else "Offline · nothing waiting to sync"
                            sync.running -> "Syncing…"
                            sync.lastError != null -> "Last sync failed: ${sync.lastError}"
                            pending > 0 -> "$pending change${if (pending == 1) "" else "s"} waiting · ${ago(sync.lastSynced)}"
                            else -> ago(sync.lastSynced)
                        },
                        tint = Color(0xFF0EA5A4),
                        onClick = { scope.launch { graph.sync.sync() } },
                        trailing = if (sync.running) ({ CircularProgressIndicator(strokeWidth = 2.dp, modifier = Modifier.width(20.dp)) }) else null,
                    )
                    RowDivider()
                    SettingsRow(Icons.Rounded.Download, "Back up to a file", backupStatus ?: "Everything as one JSON file, the same format as the website's",
                        tint = Color(0xFF2457F5), chevron = true, onClick = { saveBackup.launch("life_os_backup_${java.time.LocalDate.now()}.json") })
                    RowDivider()
                    SettingsRow(Icons.Rounded.Upload, "Restore from a file", "Rows in the backup replace the matching ones. Needs a connection.",
                        tint = Color(0xFFF59E0B), chevron = true, onClick = { openBackup.launch(arrayOf("application/json", "*/*")) })
                }
            }
            item {
                SettingsGroup("Account") {
                    SettingsRow(Icons.Rounded.Mail, "Email", email.ifEmpty { "—" }, tint = Color(0xFF6B7489))
                    RowDivider()
                    SettingsRow(Icons.AutoMirrored.Rounded.Logout, "Sign out", tint = MaterialTheme.colorScheme.error, titleColor = MaterialTheme.colorScheme.error, onClick = { signOutDialog = true })
                }
            }
            item {
                SettingsGroup("About") {
                    SettingsRow(Icons.Rounded.Info, "Version", "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})", tint = Color(0xFF6B7489))
                }
            }
        }
    }

    restoreUri?.let { uri ->
        var progress by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { if (progress == null) restoreUri = null },
            title = { Text("Restore this backup?") },
            text = { Text(progress ?: "Records in the file replace the matching records on your account, on every device. Records not in the file are left alone.") },
            confirmButton = {
                TextButton(enabled = progress == null, onClick = {
                    progress = "Reading backup…"
                    scope.launch {
                        backupStatus = runCatching { "Restored ${Backup.restore(context, graph, uri) { progress = it }} records" }.getOrElse { "Restore failed: ${it.message}" }
                        progress = null; restoreUri = null
                    }
                }) { Text("Restore") }
            },
            dismissButton = { TextButton(enabled = progress == null, onClick = { restoreUri = null }) { Text("Cancel") } },
        )
    }

    if (themeDialog) AlertDialog(
        onDismissRequest = { themeDialog = false },
        title = { Text("Theme") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                for ((mode, label) in listOf(ThemeMode.System to "Follow system", ThemeMode.Light to "Light", ThemeMode.Dark to "Dark")) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        RadioButton(selected = prefs.theme == mode, onClick = { scope.launch { graph.prefs.setTheme(mode) }; themeDialog = false })
                        Text(label, style = MaterialTheme.typography.bodyLarge)
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = { themeDialog = false }) { Text("Close") } },
    )

    if (signOutDialog) AlertDialog(
        onDismissRequest = { if (!signingOut) signOutDialog = false },
        title = { Text("Sign out?") },
        text = {
            Text(
                if (unsynced > 0) "$unsynced change${if (unsynced == 1) " hasn't" else "s haven't"} reached the server yet. Signing out syncs first, and won't go ahead until they're safely saved."
                else "This phone's copy of your data is removed. Everything stays on your account."
            )
        },
        confirmButton = {
            TextButton(enabled = !signingOut, onClick = {
                signingOut = true
                scope.launch {
                    val done = graph.signOut()
                    signingOut = false
                    if (done) signOutDialog = false else unsynced = graph.pendingChanges()
                }
            }) { Text("Sign out", color = MaterialTheme.colorScheme.error) }
        },
        dismissButton = { TextButton(enabled = !signingOut, onClick = { signOutDialog = false }) { Text("Cancel") } },
    )
}
