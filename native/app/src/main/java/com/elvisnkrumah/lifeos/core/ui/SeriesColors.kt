package com.elvisnkrumah.lifeos.core.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import com.elvisnkrumah.lifeos.domain.money.AssetClass

/**
 * Series colours for charts: the dataviz palette's categorical slots, in
 * fixed order, validated against this app's card surfaces in each mode (CVD
 * and contrast). Light mode's aqua and yellow sit under 3:1, so anything
 * drawn in them also says its value in text.
 */
data class SeriesColors(val blue: Color, val orange: Color, val aqua: Color, val yellow: Color) {
    /** Colour follows the asset class, never its rank, so a class keeps its colour everywhere. */
    fun of(c: AssetClass): Color = when (c) {
        AssetClass.LocalStock -> blue
        AssetClass.ForeignStock -> orange
        AssetClass.Crypto -> aqua
        AssetClass.Fund -> yellow
    }
}

@Composable
fun seriesColors(): SeriesColors =
    if (MaterialTheme.colorScheme.background.luminance() < 0.5f) SeriesColors(Color(0xFF3987E5), Color(0xFFD95926), Color(0xFF199E70), Color(0xFFC98500))
    else SeriesColors(Color(0xFF2A78D6), Color(0xFFEB6834), Color(0xFF1BAF7A), Color(0xFFEDA100))
