package com.elvisnkrumah.lifeos.feature.vault

import com.elvisnkrumah.lifeos.core.lock.canLock
import androidx.fragment.app.FragmentActivity
import androidx.compose.foundation.layout.Box
import androidx.compose.material3.Surface
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.DropdownMenu
import androidx.compose.material.icons.rounded.Warning
import androidx.compose.material.icons.rounded.MoreVert
import com.elvisnkrumah.lifeos.core.ui.LocalUndo
import androidx.compose.ui.text.input.KeyboardCapitalization
import android.app.Activity
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PersistableBundle
import android.provider.OpenableColumns
import android.view.WindowManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.StickyNote2
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Description
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.Lock
import androidx.compose.material.icons.rounded.LockOpen
import androidx.compose.material.icons.rounded.Visibility
import androidx.compose.material.icons.rounded.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.data.str
import com.elvisnkrumah.lifeos.core.ui.EmptyState
import com.elvisnkrumah.lifeos.core.ui.IconTile
import com.elvisnkrumah.lifeos.core.ui.LifeCard
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.ui.LocalGraph
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

private val TYPES = listOf("document" to "Documents", "password" to "Passwords", "note" to "Notes")

/** Copy a secret, marked sensitive so Android hides it from the clipboard preview. */
private fun copySecret(context: android.content.Context, label: String, text: String) {
    val clip = ClipData.newPlainText(label, text)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
    }
    context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VaultScreen(nav: NavController) {
    val graph = LocalGraph.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    val unlocked by graph.vault.unlocked.collectAsState()
    val encrypting by graph.vault.encrypting.collectAsState()
    val lockOn = rememberAppLockOn()
    var menu by remember { mutableStateOf(false) }
    var settingPassphrase by remember { mutableStateOf(false) }
    var removing by remember { mutableStateOf(false) }
    var items by remember { mutableStateOf<List<VaultItem>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var adding by remember { mutableStateOf(false) }
    var editing by remember { mutableStateOf<VaultItem?>(null) }
    var deleting by remember { mutableStateOf<VaultItem?>(null) }
    var revealed by remember { mutableStateOf(setOf<String>()) }
    var uploadLabel by remember { mutableStateOf("") }

    // No screenshots or screen recording while the vault is on screen.
    DisposableEffect(Unit) {
        val window = (context as? Activity)?.window
        window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        onDispose { window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE) }
    }

    suspend fun reload() {
        error = null
        items = runCatching { graph.vault.list() }.getOrElse { error = "The vault needs a connection: it isn't stored on the phone."; items }
    }
    LaunchedEffect(unlocked) { reload() }

    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            runCatching {
                val cr = context.contentResolver
                val name = cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c -> if (c.moveToFirst()) c.getString(0) else null } ?: "document"
                val bytes = cr.openInputStream(uri)?.use { it.readBytes() } ?: error("Couldn't read the file.")
                require(bytes.size <= 25 * 1024 * 1024) { "Files over 25 MB can't go in the vault." }
                graph.vault.uploadDocument(uploadLabel, name, cr.getType(uri) ?: "application/octet-stream", bytes)
            }.onSuccess { snackbar.showSnackbar("Uploaded"); uploadLabel = ""; reload() }
                .onFailure { snackbar.showSnackbar(it.message ?: "Upload failed") }
        }
    }

    LifeScreen(
        title = "Vault",
        onBack = { nav.popBackStack() },
        snackbar = snackbar,
        actions = {
            if (unlocked && encrypting) IconButton(onClick = { graph.vault.lock(); revealed = emptySet() }) { Icon(Icons.Rounded.Lock, "Lock vault") }
            if (unlocked) Box {
                IconButton(onClick = { menu = true }) { Icon(Icons.Rounded.MoreVert, "Vault options") }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    if (!encrypting) DropdownMenuItem(text = { Text("Set a passphrase") }, onClick = { menu = false; settingPassphrase = true })
                    // Only with the app lock on: without it the passphrase is all that guards the vault.
                    if (encrypting && lockOn == true) DropdownMenuItem(text = { Text("Remove passphrase") }, onClick = { menu = false; removing = true })
                    if (encrypting && lockOn != true) DropdownMenuItem(text = { Text("Turn on the app lock to make the passphrase optional") }, enabled = false, onClick = {})
                }
            }
        },
        floatingActionButton = {
            if (unlocked || TYPES[tab].first == "document") ExtendedFloatingActionButton(
                onClick = { if (TYPES[tab].first == "document") pick.launch(arrayOf("*/*")) else adding = true },
                icon = { Icon(Icons.Rounded.Add, null) }, text = { Text(if (TYPES[tab].first == "document") "Upload" else "Add") },
            )
        },
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize()) {
            PrimaryTabRow(selectedTabIndex = tab, containerColor = MaterialTheme.colorScheme.background) {
                TYPES.forEachIndexed { i, (_, label) -> Tab(tab == i, { tab = i }, text = { Text(label) }) }
            }
            val type = TYPES[tab].first
            if (!unlocked && type != "document") { UnlockPanel(lockOn); return@Column }
            // No passphrase: say plainly what that means, with the way out.
            if (unlocked && !encrypting && type != "document") Surface(color = MaterialTheme.colorScheme.secondaryContainer, modifier = Modifier.fillMaxWidth()) {
                Row(Modifier.padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("No vault passphrase: passwords and notes are saved unencrypted, guarded by your sign-in and the app lock.",
                        style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSecondaryContainer, modifier = Modifier.weight(1f))
                    TextButton(onClick = { settingPassphrase = true }) { Text("Set one") }
                }
            }
            val list = items?.filter { it.type == type }
            LazyColumn(contentPadding = PaddingValues(16.dp, 12.dp, 16.dp, 96.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (error != null) item { Text(error!!, color = MaterialTheme.colorScheme.error) }
                if (list == null && error == null) item { Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) { CircularProgressIndicator() } }
                if (list != null && list.isEmpty()) item {
                    EmptyState(if (type == "document") Icons.Rounded.Description else if (type == "password") Icons.Rounded.Key else Icons.AutoMirrored.Rounded.StickyNote2,
                        "Nothing here", when {
                            type == "document" -> "Upload IDs, certificates and receipts. Files are private to your account."
                            encrypting -> "Encrypted on this phone with your passphrase before it's saved."
                            else -> "Saved to your account, guarded by your sign-in and the app lock."
                        })
                }
                items(list ?: emptyList(), key = { it.id }) { item ->
                    val show = item.id in revealed
                    LifeCard(Modifier.fillMaxWidth()) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            IconTile(when (type) { "document" -> Icons.Rounded.Description; "password" -> Icons.Rounded.Key; else -> Icons.AutoMirrored.Rounded.StickyNote2 }, MaterialTheme.colorScheme.primary)
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text(item.label, style = MaterialTheme.typography.titleSmall)
                                val sub = when (type) {
                                    "document" -> listOfNotNull(item.fileName, item.fileSize.takeIf { it > 0 }?.let { "%.1f MB".format(it / 1_048_576) }).joinToString(" · ")
                                    "password" -> (item.plain as? JsonObject)?.str("username") ?: if (item.plain == null) "Locked" else ""
                                    else -> if (item.plain == null) "Locked" else "Note"
                                }
                                if (sub.isNotEmpty()) Text(sub, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            if (type != "document" && item.plain != null) IconButton(onClick = { revealed = if (show) revealed - item.id else revealed + item.id }) {
                                Icon(if (show) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility, if (show) "Hide" else "Show")
                            }
                        }
                        if (show && type == "password") (item.plain as? JsonObject)?.let { p ->
                            Spacer(Modifier.height(8.dp))
                            p.str("site")?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(p.str("password") ?: "", style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                                IconButton(onClick = { copySecret(context, item.label, p.str("password") ?: ""); scope.launch { snackbar.showSnackbar("Password copied") } }) { Icon(Icons.Rounded.ContentCopy, "Copy password") }
                            }
                            p.str("notes")?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        }
                        if (show && type == "note") {
                            Spacer(Modifier.height(8.dp))
                            val text = (item.plain as? JsonPrimitive)?.content ?: item.plain.toString()
                            Text(text, style = MaterialTheme.typography.bodyMedium)
                            Row {
                                TextButton(onClick = { copySecret(context, item.label, text); scope.launch { snackbar.showSnackbar("Copied") } }) { Text("Copy") }
                                TextButton(onClick = { editing = item }) { Text("Edit") }
                            }
                        }
                        Row {
                            if (type == "document") TextButton(onClick = {
                                scope.launch {
                                    runCatching { graph.vault.signedUrl(item) }.getOrNull()?.let { url ->
                                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                                    } ?: snackbar.showSnackbar("Couldn't open the file.")
                                }
                            }) { Text("Open") }
                            if (type == "password" && show) TextButton(onClick = { editing = item }) { Text("Edit") }
                            TextButton(onClick = { deleting = item }) { Text("Delete", color = MaterialTheme.colorScheme.error) }
                        }
                    }
                }
            }
        }
    }

    if (settingPassphrase) PassphraseDialog { settingPassphrase = false; scope.launch { reload() } }
    if (removing) AlertDialog(
        onDismissRequest = { removing = false },
        title = { Text("Remove the vault passphrase?") },
        text = { Text("Your passwords and notes will be saved unencrypted on your account, guarded by your sign-in and the app lock instead. On the website the vault opens without a passphrase until you set one again.") },
        confirmButton = {
            TextButton(onClick = {
                removing = false
                scope.launch {
                    val left = runCatching { graph.vault.removePassphrase() }.getOrElse { snackbar.showSnackbar("Couldn't remove it. Check your connection."); return@launch }
                    reload()
                    snackbar.showSnackbar(if (left == 0) "Passphrase removed" else "Passphrase removed. $left entries made with a different passphrase stay encrypted.")
                }
            }) { Text("Remove") }
        },
        dismissButton = { TextButton(onClick = { removing = false }) { Text("Cancel") } },
    )
    if (adding || editing != null) EntryDialog(TYPES[tab].first, editing, onDone = { scope.launch { reload() } }) { adding = false; editing = null }
    deleting?.let { item ->
        AlertDialog(
            onDismissRequest = { deleting = null },
            title = { Text("Delete \"${item.label}\"?") },
            text = { Text(if (item.type == "document") "The file is deleted from storage too." else "It can't be brought back.") },
            confirmButton = { TextButton(onClick = { scope.launch { runCatching { graph.vault.delete(item) }; deleting = null; reload() } }) { Text("Delete", color = MaterialTheme.colorScheme.error) } },
            dismissButton = { TextButton(onClick = { deleting = null }) { Text("Cancel") } },
        )
    }
}

/** Whether the app lock is on and can actually lock (a fingerprint or screen lock is set); null while loading. */
@Composable
private fun rememberAppLockOn(): Boolean? {
    val graph = LocalGraph.current
    val activity = LocalContext.current as? FragmentActivity
    val prefs by graph.prefs.flow.collectAsState(initial = null)
    return prefs?.let { it.appLock && activity != null && canLock(activity) }
}

@Composable
private fun UnlockPanel(lockOn: Boolean?) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    var first by remember { mutableStateOf<Boolean?>(null) }
    var forgot by remember { mutableStateOf(false) }
    var doomed by remember { mutableStateOf(0) }
    // No passphrase and the app lock guards the phone: the passphrase is optional, so just open.
    LaunchedEffect(first, lockOn) { if (first == true && lockOn == true) graph.vault.openWithoutPassphrase() }
    var pass by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var show by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val bar = LocalUndo.current
    LaunchedEffect(Unit) { first = runCatching { !graph.vault.hasPassphrase() }.getOrElse { error = "The vault needs a connection."; null } }

    if (first == true && lockOn != false) {
        Box(Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        return
    }
    Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Icon(Icons.Rounded.LockOpen, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(48.dp))
        Text(if (first == true) "Set a vault passphrase" else "Unlock the vault", style = MaterialTheme.typography.titleLarge)
        if (first == true && lockOn == false) Text(
            "This phone has no app lock, so the vault needs its own passphrase. Turn on the app lock in Settings to make it optional.",
            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            if (first == true) "Passwords and notes are encrypted with it on this phone before they're saved. The passphrase itself is never stored or sent: only a one-way check that can't reveal it, so every device can confirm it's typed right. Forget it and your entries can't be recovered."
            else "Use the same passphrase as on the website. It stays on this phone.",
            style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        OutlinedTextField(pass, { pass = it }, label = { Text("Passphrase") }, singleLine = true,
            visualTransformation = if (show) VisualTransformation.None else PasswordVisualTransformation(),
            trailingIcon = { IconButton(onClick = { show = !show }) { Icon(if (show) Icons.Rounded.VisibilityOff else Icons.Rounded.Visibility, null) } },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
        if (first == true) OutlinedTextField(confirm, { confirm = it }, label = { Text("Type it again") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
        if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
        Button(enabled = !busy && first != null && pass.isNotEmpty(), onClick = {
            busy = true; error = null
            scope.launch {
                val result = runCatching { graph.vault.unlock(pass, if (first == true) confirm else null) }.getOrElse { Unlock("The vault needs a connection.") }
                error = result.error
                result.note?.let { bar.host.showSnackbar(it) }
                busy = false
                if (error == null) { pass = ""; confirm = "" }
            }
        }, modifier = Modifier.fillMaxWidth().height(52.dp)) {
            if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp) else Text(if (first == true) "Set passphrase" else "Unlock")
        }
        if (first == false) TextButton(enabled = !busy, onClick = {
            scope.launch { doomed = runCatching { graph.vault.encryptedCount() }.getOrDefault(0); forgot = true }
        }) { Text("Forgot your passphrase? Start over") }
    }

    // Deleting what can never be read again is final, so this one asks first (there's nothing to undo to).
    if (forgot) AlertDialog(
        onDismissRequest = { if (!busy) forgot = false },
        icon = { Icon(Icons.Rounded.Warning, null, tint = MaterialTheme.colorScheme.error) },
        title = { Text("Start over without your passphrase?") },
        text = {
            Text(
                (if (doomed == 0) "Nothing is encrypted with it yet, so nothing is lost."
                else "Your $doomed encrypted ${if (doomed == 1) "entry" else "entries"} (passwords and notes) can't be read by anyone without the passphrase, so ${if (doomed == 1) "it is" else "they are"} deleted for good, on every device.") +
                    " Documents and your contact details aren't encrypted and stay. Then you can carry on without a passphrase (with the app lock on) or set a new one."
            )
        },
        confirmButton = {
            TextButton(enabled = !busy, onClick = {
                busy = true
                scope.launch {
                    val gone = runCatching { graph.vault.startOver() }
                    busy = false; forgot = false
                    gone.onSuccess { n ->
                        first = true; pass = ""; confirm = ""; error = null
                        bar.host.showSnackbar(if (n == 0) "Passphrase cleared" else "Passphrase cleared and $n encrypted ${if (n == 1) "entry" else "entries"} deleted")
                    }.onFailure { error = "Couldn't start over. Check your connection." }
                }
            }) { Text(if (doomed == 0) "Start over" else "Delete $doomed and start over", color = MaterialTheme.colorScheme.error) }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = { forgot = false }) { Text("Cancel") } },
    )
}

/** Set a passphrase for a vault that has none; it also encrypts what was saved without one. */
@Composable
private fun PassphraseDialog(onDone: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    var pass by remember { mutableStateOf("") }
    var confirm by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = { if (!busy) onDone() },
        title = { Text("Set a vault passphrase") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Your passwords and notes, including the ones already saved, are encrypted with it on this phone. Forget it and they can't be recovered.",
                    style = MaterialTheme.typography.bodyMedium)
                OutlinedTextField(pass, { pass = it }, label = { Text("Passphrase") }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
                OutlinedTextField(confirm, { confirm = it }, label = { Text("Type it again") }, singleLine = true, visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
                if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = {
            TextButton(enabled = !busy && pass.isNotEmpty(), onClick = {
                busy = true; error = null
                scope.launch {
                    val result = runCatching { graph.vault.unlock(pass, confirm) }.getOrElse { Unlock("The vault needs a connection.") }
                    busy = false
                    if (result.error == null) onDone() else error = result.error
                }
            }) { Text(if (busy) "Encrypting…" else "Set passphrase") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDone) { Text("Cancel") } },
    )
}

@Composable
private fun EntryDialog(type: String, existing: VaultItem?, onDone: () -> Unit, onDismiss: () -> Unit) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val p = existing?.plain as? JsonObject
    var label by remember { mutableStateOf(existing?.label ?: "") }
    var site by remember { mutableStateOf(p?.str("site") ?: "") }
    var user by remember { mutableStateOf(p?.str("username") ?: "") }
    var pass by remember { mutableStateOf(p?.str("password") ?: "") }
    var notes by remember { mutableStateOf(p?.str("notes") ?: "") }
    var text by remember { mutableStateOf((existing?.plain as? JsonPrimitive)?.content ?: "") }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (existing == null) (if (type == "password") "New password" else "New note") else "Edit") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedTextField(label, { label = it }, label = { Text("Name") }, singleLine = true, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                if (type == "password") {
                    OutlinedTextField(site, { site = it }, label = { Text("Website or app") }, singleLine = true)
                    OutlinedTextField(user, { user = it }, label = { Text("Username") }, singleLine = true)
                    OutlinedTextField(pass, { pass = it }, label = { Text("Password") }, singleLine = true, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
                    OutlinedTextField(notes, { notes = it }, label = { Text("Notes (optional)") }, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                } else OutlinedTextField(text, { text = it }, label = { Text("Note") }, minLines = 5, keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences))
                if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = {
            TextButton(enabled = label.isNotBlank(), onClick = {
                scope.launch {
                    runCatching {
                        if (type == "password") graph.vault.savePassword(existing, label, site, user, pass, notes)
                        else graph.vault.saveNote(existing, label, text)
                    }.onSuccess { onDone(); onDismiss() }.onFailure { error = it.message ?: "Couldn't save." }
                }
            }) { Text("Save") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}
