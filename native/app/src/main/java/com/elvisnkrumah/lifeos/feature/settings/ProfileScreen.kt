package com.elvisnkrumah.lifeos.feature.settings

import com.elvisnkrumah.lifeos.feature.vault.rememberContact
import com.elvisnkrumah.lifeos.feature.vault.ContactFields
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.elvisnkrumah.lifeos.core.prefs.HomeCard
import com.elvisnkrumah.lifeos.core.prefs.TAB_OPTIONS
import com.elvisnkrumah.lifeos.core.ui.Avatar
import com.elvisnkrumah.lifeos.core.ui.LifeScreen
import com.elvisnkrumah.lifeos.domain.money.CORE_ACCOUNTS
import com.elvisnkrumah.lifeos.feature.faith.HABITS
import com.elvisnkrumah.lifeos.feature.faith.rememberFaith
import com.elvisnkrumah.lifeos.feature.wallet.AccountChips
import com.elvisnkrumah.lifeos.ui.LocalGraph
import io.github.jan.supabase.auth.auth
import kotlinx.coroutines.launch

/**
 * Your profile: what the app calls you, where new money starts, what Home
 * shows, and which disciplines Faith tracks. Saved to your account, so it
 * follows you to the website and to any phone you sign in on.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ProfileScreen(nav: NavController) {
    val graph = LocalGraph.current
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    val start = remember { graph.profile.current() }
    val faith = rememberFaith()
    val email = graph.supabase.auth.currentUserOrNull()?.email ?: ""

    var name by rememberSaveable { mutableStateOf(start.name) }
    var account by rememberSaveable { mutableStateOf(start.defaultAccount) }
    var hidden by remember { mutableStateOf(start.hiddenHome) }
    var tabs by remember { mutableStateOf(start.tabs) }
    var habits by remember(faith.settings.rowId) { mutableStateOf(faith.settings.habits) }
    var saving by remember { mutableStateOf(false) }
    val contact = rememberContact()

    LifeScreen(title = "Profile", onBack = { nav.popBackStack() }, snackbar = snackbar) { padding ->
        Column(Modifier.padding(padding).verticalScroll(rememberScrollState()).padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Avatar((name.ifBlank { email }).take(2).uppercase().ifEmpty { "LO" })
                Spacer(Modifier.width(16.dp))
                Column {
                    Text(name.ifBlank { "Your name" }, style = MaterialTheme.typography.titleLarge)
                    Text(email, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }

            OutlinedTextField(name, { name = it }, label = { Text("What should Life OS call you?") }, singleLine = true,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words), modifier = Modifier.fillMaxWidth())

            ContactFields(contact)

            Text("New transactions start in", style = MaterialTheme.typography.titleSmall)
            AccountChips(account, CORE_ACCOUNTS) { account = it }

            Text("Bottom bar", style = MaterialTheme.typography.titleSmall)
            Text("Pick three, in the order you tap them. Home and More are always there; the rest live in More.",
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for ((id, label) in TAB_OPTIONS) {
                    val pos = tabs.indexOf(id)
                    FilterChip(
                        selected = pos >= 0,
                        onClick = { tabs = if (pos >= 0) tabs - id else if (tabs.size < 3) tabs + id else tabs.drop(1) + id },
                        label = { Text(if (pos >= 0) "${pos + 1}. $label" else label) },
                    )
                }
            }

            Text("On Home", style = MaterialTheme.typography.titleSmall)
            for (card in HomeCard.entries) Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Text(card.label, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                Switch(card.id !in hidden, { on -> hidden = if (on) hidden - card.id else hidden + card.id })
            }

            Text("Disciplines you track", style = MaterialTheme.typography.titleSmall)
            Text("Shown on Faith's Today tab. Your history for the others is kept.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                for (h in HABITS) {
                    val on = h.id in habits
                    FilterChip(on, { habits = if (on) habits - h.id else habits + h.id },
                        leadingIcon = { Icon(h.icon, null, Modifier.size(18.dp), tint = h.color) }, label = { Text(h.label) })
                }
            }

            Spacer(Modifier.height(4.dp))
            Button(enabled = !saving, onClick = {
                saving = true
                scope.launch {
                    val ok = runCatching {
                        graph.profile.save(start.copy(name = name, defaultAccount = account, hiddenHome = hidden, tabs = tabs.ifEmpty { com.elvisnkrumah.lifeos.core.prefs.DEFAULT_TABS }))
                        if (habits != faith.settings.habits) graph.faith.saveSettings(mapOf("habits" to habits))
                        if (contact.changed) contact.save()
                    }
                    saving = false
                    snackbar.showSnackbar(if (ok.isSuccess) "Saved" else "Couldn't save your profile. It needs a connection.")
                }
            }, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text(if (saving) "Saving…" else "Save") }
        }
    }
}
