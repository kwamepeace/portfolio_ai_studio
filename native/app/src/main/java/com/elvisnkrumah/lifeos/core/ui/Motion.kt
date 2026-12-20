package com.elvisnkrumah.lifeos.core.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.animateFloat
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ProgressIndicatorDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import com.elvisnkrumah.lifeos.core.prefs.Privacy
import kotlinx.coroutines.delay

/**
 * The app's motion, in one place so it stays consistent: amounts count to
 * their value, bars fill, cards sink a little under a finger, and a screen's
 * cards ease in one after another the first time it opens. All of it is short
 * (under half a second) and none of it delays a tap.
 */

/** Material's emphasized curves: in fast and settle slowly (decelerate), or gather and leave (accelerate). */
val EmphasizedDecelerate = CubicBezierEasing(0.05f, 0.7f, 0.1f, 1f)
val EmphasizedAccelerate = CubicBezierEasing(0.3f, 0f, 0.8f, 0.15f)

/** Springy but settled, for anything that follows a finger or a value. */
val LifeSpring = spring<Float>(dampingRatio = Spring.DampingRatioLowBouncy, stiffness = Spring.StiffnessMediumLow)

/**
 * An amount that counts from its last value to the new one. The final frame
 * always shows the exact figure, so rounding during the count never sticks.
 */
@Composable
fun AnimatedAmount(value: Double, format: (Double) -> String, style: TextStyle, color: Color = Color.Unspecified, modifier: Modifier = Modifier) {
    val numStyle = style.copy(fontFeatureSettings = "tnum")
    // Privacy mode shows no figure, so there is nothing to count.
    if (Privacy.hidden) { Text(format(value), style = numStyle, color = color, modifier = modifier); return }
    val shown by animateFloatAsState(value.toFloat(), tween(650, easing = FastOutSlowInEasing), label = "amount")
    val settled = shown == value.toFloat()
    Text(format(if (settled) value else shown.toDouble()), style = numStyle, color = color, modifier = modifier)
}

/** A progress bar that fills to its value instead of jumping there. */
@Composable
fun AnimatedBar(progress: Float, color: Color = MaterialTheme.colorScheme.primary, modifier: Modifier = Modifier) {
    val p by animateFloatAsState(progress.coerceIn(0f, 1f), tween(700, easing = FastOutSlowInEasing), label = "bar")
    LinearProgressIndicator(
        progress = { p },
        color = color,
        trackColor = MaterialTheme.colorScheme.surfaceContainerHighest,
        strokeCap = ProgressIndicatorDefaults.LinearStrokeCap,
        modifier = modifier.height(7.dp).clip(CircleShape),
    )
}

/** Sinks slightly while pressed, like a physical card. Pair with the same interaction source as the click. */
@Composable
fun Modifier.pressScale(source: MutableInteractionSource): Modifier {
    val pressed by source.collectIsPressedAsState()
    val s by animateFloatAsState(if (pressed) 0.97f else 1f, LifeSpring, label = "press")
    return graphicsLayer { scaleX = s; scaleY = s }
}

/**
 * Eases a card in (fade + a short rise) when it first appears, staggered by
 * [index] so a screen's cards arrive one after another.
 */
@Composable
fun Modifier.enter(index: Int = 0): Modifier {
    // Saveable, so a card that scrolls out of a list and back doesn't fade in a second time.
    var played by rememberSaveable { mutableStateOf(false) }
    val a = remember { Animatable(if (played) 1f else 0f) }
    LaunchedEffect(Unit) {
        if (played) return@LaunchedEffect
        delay((index.coerceAtMost(8) * 45).toLong())
        a.animateTo(1f, tween(380, easing = FastOutSlowInEasing))
        played = true
    }
    return graphicsLayer {
        alpha = a.value
        translationY = (1f - a.value) * 18.dp.toPx()
    }
}

/** A small bounce each time [active] turns on, for a tab icon or a toggle. Not on first show, so a list doesn't bounce as it opens. */
@Composable
fun Modifier.popOn(active: Boolean): Modifier {
    val s = remember { Animatable(1f) }
    val first = remember { booleanArrayOf(true) }
    LaunchedEffect(active) {
        if (first[0]) { first[0] = false; return@LaunchedEffect }
        if (active) { s.snapTo(0.82f); s.animateTo(1f, spring(dampingRatio = 0.45f, stiffness = Spring.StiffnessMediumLow)) }
    }
    return graphicsLayer { scaleX = s.value; scaleY = s.value }
}

/** Three dots that rise and fall in turn, for "the assistant is thinking". */
@Composable
fun TypingDots(color: Color = MaterialTheme.colorScheme.onSurfaceVariant, modifier: Modifier = Modifier) {
    val t = rememberInfiniteTransition(label = "typing")
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        for (i in 0 until 3) {
            val y by t.animateFloat(
                0f, 1f,
                infiniteRepeatable(tween(900, delayMillis = 0, easing = FastOutSlowInEasing), RepeatMode.Restart, initialStartOffset = androidx.compose.animation.core.StartOffset(i * 150)),
                label = "dot$i",
            )
            // Up and back down in the first half of each cycle, then rest.
            val lift = if (y < 0.5f) kotlin.math.sin(y * 2 * Math.PI).toFloat() else 0f
            Box(
                Modifier.graphicsLayer { translationY = -lift * 5.dp.toPx(); alpha = 0.45f + 0.55f * lift }
                    .size(7.dp).clip(CircleShape).background(color),
            )
        }
    }
}

/** A soft pulse for placeholders while data loads, shared so every block on screen breathes together. */
@Composable
fun rememberPulse(): Float {
    val t = rememberInfiniteTransition(label = "pulse")
    val a by t.animateFloat(0.45f, 0.9f, infiniteRepeatable(tween(850, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "pulse")
    return a
}

/** A grey block standing in for content that is still loading. */
@Composable
fun Placeholder(modifier: Modifier = Modifier, pulse: Float = rememberPulse(), shape: androidx.compose.ui.graphics.Shape = MaterialTheme.shapes.medium) {
    Box(modifier.graphicsLayer { alpha = pulse }.clip(shape).background(MaterialTheme.colorScheme.surfaceContainerHighest))
}

/** The outline of a list of rows (icon, two lines, amount) while it loads. */
@Composable
fun PlaceholderRows(count: Int = 6, modifier: Modifier = Modifier) {
    val pulse = rememberPulse()
    androidx.compose.foundation.layout.Column(modifier, verticalArrangement = Arrangement.spacedBy(18.dp)) {
        repeat(count) { i ->
            Row(androidx.compose.ui.Modifier.padding(horizontal = 20.dp), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Placeholder(Modifier.size(40.dp), pulse, androidx.compose.foundation.shape.RoundedCornerShape(12.dp))
                androidx.compose.foundation.layout.Spacer(Modifier.width(14.dp))
                androidx.compose.foundation.layout.Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    // Varied widths, so it reads as text rather than a grid of bars.
                    Placeholder(Modifier.fillMaxWidth(if (i % 2 == 0) 0.6f else 0.45f).height(14.dp), pulse)
                    Placeholder(Modifier.fillMaxWidth(0.3f).height(10.dp), pulse)
                }
                Placeholder(Modifier.width(64.dp).height(14.dp), pulse)
            }
        }
    }
}

/** The outline of a screen of cards while it loads: one tall card, then a pair, then rows. */
@Composable
fun PlaceholderCards(modifier: Modifier = Modifier) {
    val pulse = rememberPulse()
    androidx.compose.foundation.layout.Column(modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Placeholder(Modifier.fillMaxWidth().height(150.dp), pulse, MaterialTheme.shapes.extraLarge)
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Placeholder(Modifier.weight(1f).height(76.dp), pulse, MaterialTheme.shapes.large)
            Placeholder(Modifier.weight(1f).height(76.dp), pulse, MaterialTheme.shapes.large)
        }
        Placeholder(Modifier.fillMaxWidth().height(76.dp), pulse, MaterialTheme.shapes.large)
    }
}
