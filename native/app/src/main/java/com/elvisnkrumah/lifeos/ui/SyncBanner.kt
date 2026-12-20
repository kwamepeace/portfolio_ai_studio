package com.elvisnkrumah.lifeos.ui

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CloudOff
import androidx.compose.material.icons.rounded.CloudSync
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.elvisnkrumah.lifeos.core.ui.theme.LifeTheme

/**
 * A sleek floating pill above the bottom dock when offline or syncing pending edits.
 */
@Composable
fun SyncBanner(modifier: Modifier = Modifier) {
    val graph = LocalGraph.current
    val online by graph.sync.online.collectAsState()
    val state by graph.sync.state.collectAsState()
    val pending by graph.db.mutations().observeCount().collectAsState(initial = 0)
    val offline = !online
    val syncing = online && state.running && pending > 0

    AnimatedVisibility(
        offline || syncing,
        modifier,
        enter = expandVertically() + fadeIn(),
        exit = shrinkVertically() + fadeOut(),
    ) {
        Surface(
            color = if (offline) MaterialTheme.colorScheme.surfaceContainerHigh else MaterialTheme.colorScheme.primaryContainer,
            shape = RoundedCornerShape(18.dp),
            border = BorderStroke(1.dp, LifeTheme.colors.cardBorder),
            shadowElevation = 4.dp,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        ) {
            AnimatedContent(offline, transitionSpec = { fadeIn() togetherWith fadeOut() }, label = "sync banner") { off ->
                val fg = if (off) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onPrimaryContainer
                Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 9.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(if (off) Icons.Rounded.CloudOff else Icons.Rounded.CloudSync, null, Modifier.size(17.dp), tint = fg)
                    Spacer(Modifier.width(10.dp))
                    val waiting = "$pending change${if (pending == 1) "" else "s"}"
                    Text(
                        when {
                            off && pending > 0 -> "Offline · $waiting saved locally, will sync automatically"
                            off -> "Offline · all changes stay safe on this device"
                            else -> "Back online · syncing $waiting"
                        },
                        style = MaterialTheme.typography.labelMedium,
                        color = fg,
                    )
                }
            }
        }
    }
}
