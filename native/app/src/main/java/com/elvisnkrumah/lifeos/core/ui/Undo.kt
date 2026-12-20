package com.elvisnkrumah.lifeos.core.ui

import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.staticCompositionLocalOf
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * Delete now, offer Undo after: a snackbar above the bottom bar for every
 * screen, instead of an "Are you sure?" before each delete. It runs on the
 * app's scope, so it outlives the screen that deleted (a detail screen that
 * closes itself, say) and the undo still lands.
 */
class UndoController(private val scope: CoroutineScope) {
    val host = SnackbarHostState()

    fun offer(message: String, undo: suspend () -> Unit) {
        scope.launch {
            // A newer delete replaces the older offer; the older one stays deleted.
            host.currentSnackbarData?.dismiss()
            val result = host.showSnackbar(message, actionLabel = "Undo", withDismissAction = true, duration = SnackbarDuration.Long)
            if (result == SnackbarResult.ActionPerformed) undo()
        }
    }
}

val LocalUndo = staticCompositionLocalOf<UndoController> { error("UndoController not provided") }
