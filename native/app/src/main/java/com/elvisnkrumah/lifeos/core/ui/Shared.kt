package com.elvisnkrumah.lifeos.core.ui

import androidx.compose.animation.AnimatedVisibilityScope
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Modifier

/**
 * Container transforms: a card you tap grows into the screen it opens, and
 * shrinks back into place on the way out. The app's NavHost sits inside a
 * SharedTransitionLayout ([LocalSharedScope]); each screen that takes part
 * provides its navigation animation ([LocalNavScope]).
 */
@OptIn(ExperimentalSharedTransitionApi::class)
val LocalSharedScope = compositionLocalOf<SharedTransitionScope?> { null }
val LocalNavScope = compositionLocalOf<AnimatedVisibilityScope?> { null }

/**
 * Marks this as the shared container for [key]. The same key on the card in
 * a list and on the hero of the screen it opens links the two. Outside a
 * screen that provides the scopes it does nothing.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
fun Modifier.sharedCard(key: String): Modifier {
    val shared = LocalSharedScope.current ?: return this
    val nav = LocalNavScope.current ?: return this
    return with(shared) {
        this@sharedCard.sharedBounds(
            rememberSharedContentState(key),
            animatedVisibilityScope = nav,
            enter = fadeIn(tween(250, delayMillis = 60)),
            exit = fadeOut(tween(150)),
            resizeMode = SharedTransitionScope.ResizeMode.RemeasureToBounds,
        )
    }
}
