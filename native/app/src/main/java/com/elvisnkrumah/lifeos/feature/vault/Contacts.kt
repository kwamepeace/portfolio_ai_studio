package com.elvisnkrumah.lifeos.feature.vault

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.elvisnkrumah.lifeos.core.data.str
import com.elvisnkrumah.lifeos.ui.LocalGraph
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/**
 * Your own contact details, as the web's Contacts page keeps them (a plain
 * vault note), shown and saved on the Profile screen. Online only.
 */
class ContactState(private val store: VaultStore) {
    private var id: String? = null
    private var base = JsonObject(emptyMap())
    private var saved = Triple("", "", "")
    var phone by mutableStateOf("")
    var email by mutableStateOf("")
    var location by mutableStateOf("")
    var loaded by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set

    val changed get() = loaded && Triple(phone.trim(), email.trim(), location.trim()) != saved

    suspend fun load() {
        runCatching { store.contact() }.onSuccess { (rowId, info) ->
            id = rowId; base = info
            phone = info.str("phone") ?: ""; email = info.str("email") ?: ""; location = info.str("location") ?: ""
            saved = Triple(phone, email, location)
            loaded = true; error = null
        }.onFailure { error = "Contact details need a connection: they aren't stored on the phone." }
    }

    /** Throws when the save doesn't reach the server. */
    suspend fun save() {
        val info = JsonObject(base + mapOf("phone" to JsonPrimitive(phone.trim()), "email" to JsonPrimitive(email.trim()), "location" to JsonPrimitive(location.trim())))
        store.saveContact(id, info)
        base = info
        saved = Triple(phone.trim(), email.trim(), location.trim())
        if (id == null) id = store.contact().first
    }
}

@Composable
fun rememberContact(): ContactState {
    val graph = LocalGraph.current
    val state = remember { ContactState(graph.vault) }
    LaunchedEffect(Unit) { state.load() }
    return state
}

/** Phone, email and location, for the Profile screen; saved with the rest of the profile. */
@Composable
fun ContactFields(c: ContactState) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Contact details", style = MaterialTheme.typography.titleSmall)
        Text("The details you share, kept with your account.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        c.error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
        OutlinedTextField(c.phone, { c.phone = it }, label = { Text("Phone") }, singleLine = true, enabled = c.loaded,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), modifier = Modifier.fillMaxWidth())
        OutlinedTextField(c.email, { c.email = it }, label = { Text("Email") }, singleLine = true, enabled = c.loaded,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
        OutlinedTextField(c.location, { c.location = it }, label = { Text("Location") }, singleLine = true, enabled = c.loaded,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words), modifier = Modifier.fillMaxWidth())
    }
}
