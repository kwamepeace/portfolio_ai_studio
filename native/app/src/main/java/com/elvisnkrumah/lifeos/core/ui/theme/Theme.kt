package com.elvisnkrumah.lifeos.core.ui.theme

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.elvisnkrumah.lifeos.R
import com.elvisnkrumah.lifeos.core.prefs.ThemeMode

/**
 * High-contrast flagship fintech & life-OS color system.
 * Light mode layers pure white cards with crisp hairline borders over cool porcelain slate.
 * Dark mode layers elevated slate cards with subtle rim borders over deep obsidian navy.
 */

private val Light = lightColorScheme(
    primary = Color(0xFF1F4FF2),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFDCE5FF),
    onPrimaryContainer = Color(0xFF0A1D66),
    secondary = Color(0xFF4F6DF5),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFE4EAFE),
    onSecondaryContainer = Color(0xFF16275A),
    tertiary = Color(0xFF0D9488),
    onTertiary = Color.White,
    background = Color(0xFFEEF2F8),
    onBackground = Color(0xFF0A1120),
    surface = Color(0xFFEEF2F8),
    onSurface = Color(0xFF0A1120),
    surfaceVariant = Color(0xFFE7ECF5),
    onSurfaceVariant = Color(0xFF566178),
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color(0xFFFAFBFD),
    surfaceContainer = Color(0xFFFFFFFF),
    surfaceContainerHigh = Color(0xFFF3F6FC),
    surfaceContainerHighest = Color(0xFFE3E9F4),
    outline = Color(0xFFC5CFE0),
    outlineVariant = Color(0xFFDCE3F0),
    error = Color(0xFFDC3B45),
    onError = Color.White,
)

private val Dark = darkColorScheme(
    primary = Color(0xFF6B8CFF),
    onPrimary = Color(0xFF06102B),
    primaryContainer = Color(0xFF1E2D5E),
    onPrimaryContainer = Color(0xFFDCE5FF),
    secondary = Color(0xFF8FA8FF),
    onSecondary = Color(0xFF070B14),
    secondaryContainer = Color(0xFF1A2545),
    onSecondaryContainer = Color(0xFFDCE5FF),
    tertiary = Color(0xFF2DD4BF),
    onTertiary = Color(0xFF04201E),
    background = Color(0xFF070B14),
    onBackground = Color(0xFFF2F5FC),
    surface = Color(0xFF070B14),
    onSurface = Color(0xFFF2F5FC),
    surfaceVariant = Color(0xFF172137),
    onSurfaceVariant = Color(0xFF94A1BD),
    surfaceContainerLowest = Color(0xFF0B101D),
    surfaceContainerLow = Color(0xFF0F1627),
    surfaceContainer = Color(0xFF111A2E),
    surfaceContainerHigh = Color(0xFF17223A),
    surfaceContainerHighest = Color(0xFF202E4C),
    outline = Color(0xFF334466),
    outlineVariant = Color(0xFF212E48),
    error = Color(0xFFFF6370),
    onError = Color(0xFF2B060B),
)

@Immutable
data class LifeColors(
    val isDark: Boolean,
    val positive: Color,
    val negative: Color,
    val warning: Color,
    val gold: Color,
    val violet: Color,
    val momo: Color,
    val bank: Color,
    val cash: Color,
    val cardBorder: Color,
    val warmSurface: Color,
    val warmBorder: Color,
    val hero: Brush,
    val heroEmerald: Brush,
    val heroWarm: Brush,
    val heroGlow: Color,
    val onHero: Color,
    val series: List<Color>,
)

private val LightLife = LifeColors(
    isDark = false,
    positive = Color(0xFF0F9D58),
    negative = Color(0xFFDC3B45),
    warning = Color(0xFFD97706),
    gold = Color(0xFFB8841E),
    violet = Color(0xFF6D4AFF),
    momo = Color(0xFFD48806),
    bank = Color(0xFF1F4FF2),
    cash = Color(0xFF0F9D58),
    cardBorder = Color(0xFFDDE4F0),
    warmSurface = Color(0xFFFFFCF4),
    warmBorder = Color(0xFFEDE0BE),
    hero = Brush.linearGradient(listOf(Color(0xFF102463), Color(0xFF1A43CE), Color(0xFF2962FF))),
    heroEmerald = Brush.linearGradient(listOf(Color(0xFF0B2B2B), Color(0xFF0E5A54), Color(0xFF12806A))),
    heroWarm = Brush.linearGradient(listOf(Color(0xFF271A38), Color(0xFF472759), Color(0xFF7B3354))),
    heroGlow = Color(0xFF7FA8FF),
    onHero = Color.White,
    series = listOf(Color(0xFF1F4FF2), Color(0xFF7C4DFF), Color(0xFF0D9488), Color(0xFFD97706), Color(0xFFDB2777), Color(0xFF0F9D58)),
)

private val DarkLife = LifeColors(
    isDark = true,
    positive = Color(0xFF34D399),
    negative = Color(0xFFFF6B7A),
    warning = Color(0xFFFBBF24),
    gold = Color(0xFFE8BD5A),
    violet = Color(0xFFA78BFA),
    momo = Color(0xFFF5B731),
    bank = Color(0xFF6B8CFF),
    cash = Color(0xFF34D399),
    cardBorder = Color(0xFF212E48),
    warmSurface = Color(0xFF18171C),
    warmBorder = Color(0xFF3A3222),
    hero = Brush.linearGradient(listOf(Color(0xFF0F1A3F), Color(0xFF1B3380), Color(0xFF14566E))),
    heroEmerald = Brush.linearGradient(listOf(Color(0xFF091E22), Color(0xFF0E4145), Color(0xFF126959))),
    heroWarm = Brush.linearGradient(listOf(Color(0xFF1D132B), Color(0xFF3B1E4A), Color(0xFF632842))),
    heroGlow = Color(0xFF6B8CFF),
    onHero = Color.White,
    series = listOf(Color(0xFF6B8CFF), Color(0xFFA78BFA), Color(0xFF2DD4BF), Color(0xFFFBBF24), Color(0xFFF472B6), Color(0xFF34D399)),
)

val LocalLifeColors = staticCompositionLocalOf { LightLife }

@OptIn(ExperimentalTextApi::class)
private fun jakarta(weight: Int) = Font(
    R.font.plus_jakarta_sans,
    weight = FontWeight(weight),
    variationSettings = FontVariation.Settings(FontVariation.weight(weight)),
)

@OptIn(ExperimentalTextApi::class)
private fun lora(weight: Int, italic: Boolean) = Font(
    if (italic) R.font.lora_italic else R.font.lora,
    weight = FontWeight(weight),
    style = if (italic) FontStyle.Italic else FontStyle.Normal,
    variationSettings = FontVariation.Settings(FontVariation.weight(weight)),
)

val Jakarta = FontFamily(jakarta(400), jakarta(500), jakarta(600), jakarta(700), jakarta(800))
/** Scripture reads best in a book face. */
val Scripture = FontFamily(lora(400, false), lora(500, false), lora(600, false), lora(400, true), lora(500, true))

private val base = Typography()
private fun TextStyle.j(
    weight: FontWeight? = null,
    tracking: Float? = null,
    tabular: Boolean = false,
) = copy(
    fontFamily = Jakarta,
    fontWeight = weight ?: fontWeight,
    letterSpacing = tracking?.sp ?: letterSpacing,
    fontFeatureSettings = if (tabular) "tnum" else fontFeatureSettings,
)

private val LifeTypography = Typography(
    displayLarge = base.displayLarge.j(FontWeight.ExtraBold, tracking = -1.0f, tabular = true),
    displayMedium = base.displayMedium.j(FontWeight.ExtraBold, tracking = -0.8f, tabular = true),
    displaySmall = base.displaySmall.j(FontWeight.ExtraBold, tracking = -0.6f, tabular = true),
    headlineLarge = base.headlineLarge.j(FontWeight.Bold, tracking = -0.5f, tabular = true),
    headlineMedium = base.headlineMedium.j(FontWeight.Bold, tracking = -0.35f, tabular = true),
    headlineSmall = base.headlineSmall.j(FontWeight.Bold, tracking = -0.25f, tabular = true),
    titleLarge = base.titleLarge.j(FontWeight.Bold, tracking = -0.2f, tabular = true),
    titleMedium = base.titleMedium.j(FontWeight.SemiBold, tabular = true),
    titleSmall = base.titleSmall.j(FontWeight.SemiBold, tabular = true),
    bodyLarge = base.bodyLarge.j(),
    bodyMedium = base.bodyMedium.j(),
    bodySmall = base.bodySmall.j(),
    labelLarge = base.labelLarge.j(FontWeight.SemiBold, tabular = true),
    labelMedium = base.labelMedium.j(FontWeight.SemiBold, tabular = true),
    labelSmall = base.labelSmall.j(FontWeight.Bold, tracking = 0.4f, tabular = true),
)

private val LifeShapes = Shapes(
    extraSmall = RoundedCornerShape(10.dp),
    small = RoundedCornerShape(14.dp),
    medium = RoundedCornerShape(18.dp),
    large = RoundedCornerShape(22.dp),
    extraLarge = RoundedCornerShape(28.dp),
)

@Composable
fun LifeTheme(mode: ThemeMode, dynamicColor: Boolean, content: @Composable () -> Unit) {
    val dark = when (mode) {
        ThemeMode.System -> isSystemInDarkTheme()
        ThemeMode.Light -> false
        ThemeMode.Dark -> true
    }
    val context = LocalContext.current
    val scheme: ColorScheme = when {
        dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ->
            if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        dark -> Dark
        else -> Light
    }
    androidx.compose.runtime.CompositionLocalProvider(LocalLifeColors provides if (dark) DarkLife else LightLife) {
        MaterialTheme(colorScheme = scheme, typography = LifeTypography, shapes = LifeShapes, content = content)
    }
}

object LifeTheme {
    val colors: LifeColors
        @Composable get() = LocalLifeColors.current
}
