// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.ui

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material3.Text
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Design 5 colours, matched to the Apple Watch app's dark system palette. */
internal object D5 {
    val Background = Color.Black
    val Primary = Color.White
    val Secondary = Color.White.copy(alpha = 0.6f)
    val Tertiary = Color.White.copy(alpha = 0.58f)
    val Pill = Color.White.copy(alpha = 0.055f)
    val ModePill = Color.White.copy(alpha = 0.13f)
    val Teal = Color(0xFF40C8E0)
    val Red = Color(0xFFFF453A)
    val Purple = Color(0xFFBF5AF2)
    val Green = Color(0xFF30D158)
    val Orange = Color(0xFFFF9F0A)
    val BannerBackground = Orange.copy(alpha = 0.16f)
    val StripBand = Color.Black.copy(alpha = 0.72f)
}

/** Text in the watch's tight line height, so stacks measure like the Apple Watch ones. */
internal fun d5Style(size: TextUnit, weight: FontWeight = FontWeight.Normal, color: Color = D5.Primary) =
    TextStyle(
        fontSize = size,
        fontWeight = weight,
        color = color,
        lineHeight = 1.18.em,
        letterSpacing = 0.sp,
    )

/** The coin's inks: the Apple Watch CoinArtInk, computed in HSV from the ticker colour. */
internal data class CoinInk(val fill: Color, val deep: Color, val glow: Color, val onFill: Color) {
    companion object {
        fun of(hex: String?): CoinInk {
            val rgb = TokenGlyph.rgb(hex?.uppercase()) ?: doubleArrayOf(0xF7 / 255.0, 0x93 / 255.0, 0x1A / 255.0)
            val hsv = FloatArray(3)
            android.graphics.Color.RGBToHSV(
                (rgb[0] * 255).toInt(),
                (rgb[1] * 255).toInt(),
                (rgb[2] * 255).toInt(),
                hsv,
            )
            val saturation = if (hsv[1] < 0.08f) 0.35f else maxOf(hsv[1], 0.35f)
            val brightness = hsv[2].coerceIn(0.45f, 0.8f)
            fun hsvColor(s: Float, v: Float) = Color(android.graphics.Color.HSVToColor(floatArrayOf(hsv[0], s, v)))
            return CoinInk(
                fill = hsvColor(saturation, brightness),
                deep = hsvColor(saturation, brightness * 0.45f),
                glow = hsvColor(maxOf(saturation, 0.6f), 1f),
                onFill = if (brightness > 0.62f) Color.Black else Color.White,
            )
        }
    }
}

internal const val COIN_IMAGE_TAG = "coin-image"
internal const val COIN_GLYPH_TAG = "coin-glyph"

/** Decoded balance artwork, shared by every list, stage and strip rendering in one screen. */
internal class DecodedCoinImageCache(private val data: (String) -> ByteArray?) {
    private val decoded = mutableMapOf<String, ImageBitmap?>()
    private val loaded = mutableSetOf<String>()

    suspend fun image(hash: String): ImageBitmap? = withContext(Dispatchers.IO) {
        synchronized(this@DecodedCoinImageCache) {
            if (loaded.add(hash)) {
                decoded[hash] = runCatching {
                    data(hash)?.takeIf(ByteArray::hasImageSignature)?.let { bytes ->
                        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
                    }
                }.getOrNull()
            }
            decoded[hash]
        }
    }
}

private fun ByteArray.hasImageSignature(): Boolean {
    fun startsWith(vararg signature: Int): Boolean =
        size >= signature.size && signature.indices.all { (this[it].toInt() and 0xFF) == signature[it] }
    return startsWith(0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A) ||
        startsWith(0xFF, 0xD8, 0xFF) ||
        startsWith(0x47, 0x49, 0x46, 0x38) ||
        startsWith(0x42, 0x4D) ||
        startsWith(0x00, 0x00, 0x01, 0x00) ||
        (size >= 12 && startsWith(0x52, 0x49, 0x46, 0x46) &&
            sliceArray(8..11).contentEquals(byteArrayOf(0x57, 0x45, 0x42, 0x50))) ||
        (size >= 12 && sliceArray(4..7).contentEquals(byteArrayOf(0x66, 0x74, 0x79, 0x70)))
}

@Composable
internal fun rememberDecodedCoinImageCache(data: (String) -> ByteArray?): DecodedCoinImageCache =
    remember(data) { DecodedCoinImageCache(data) }

/** Real cached artwork when available, otherwise the existing ringed ticker glyph. */
@Composable
internal fun CoinArtwork(
    tick: String,
    tickerColor: String?,
    iconHash: String?,
    images: DecodedCoinImageCache,
    diameter: Dp,
    modifier: Modifier = Modifier,
) {
    val bitmap by produceState<ImageBitmap?>(null, iconHash, images) {
        value = iconHash?.takeIf(String::isNotBlank)?.let { images.image(it) }
    }
    if (bitmap == null) {
        CoinArt(tick, tickerColor, diameter, modifier.testTag(COIN_GLYPH_TAG))
        return
    }

    val ink = remember(tickerColor) { CoinInk.of(tickerColor) }
    Box(
        modifier
            .size(diameter)
            .drawBehind { drawCoinHalo(ink) }
            .testTag(COIN_IMAGE_TAG),
    ) {
        Image(
            bitmap = requireNotNull(bitmap),
            contentDescription = null,
            contentScale = ContentScale.Crop,
            modifier = Modifier.fillMaxSize().clip(CircleShape),
        )
    }
}

/** The ringed coin disc used by the list rows, the coin stage and the strip. */
@Composable
internal fun CoinArt(tick: String, tickerColor: String?, diameter: Dp, modifier: Modifier = Modifier) {
    val ink = remember(tickerColor) { CoinInk.of(tickerColor) }
    val letterSize = with(LocalDensity.current) { (min(38f, diameter.value * 0.38f)).dp.toSp() }
    Box(
        modifier
            .size(diameter)
            .drawBehind {
                // A soft halo, as the Apple Watch's coloured shadow.
                drawCoinHalo(ink)
                // Close the sweep on the colour it starts with so no seam shows at three o'clock.
                drawCircle(Brush.sweepGradient(listOf(ink.deep, ink.glow, ink.fill, ink.deep, ink.glow, ink.deep)))
                // A band, not a disc: the inner fill covers the middle, and a translucent disc leaves
                // hairline seams at three and nine o'clock.
                drawCircle(
                    Color.Black.copy(alpha = 0.34f),
                    radius = size.minDimension / 2 - 5.5.dp.toPx(),
                    style = Stroke(3.5.dp.toPx()),
                )
                drawCircle(
                    Brush.radialGradient(
                        listOf(ink.fill, ink.deep),
                        center = Offset(7.dp.toPx(), 7.dp.toPx()),
                        radius = size.minDimension,
                    ),
                    radius = size.minDimension / 2 - 7.dp.toPx(),
                )
                drawCircle(
                    ink.glow.copy(alpha = 0.8f),
                    radius = size.minDimension / 2 - 1.dp.toPx(),
                    style = Stroke(2.dp.toPx()),
                )
            },
        contentAlignment = Alignment.Center,
    ) {
        Text(
            TokenGlyph.letter(tick),
            style = d5Style(letterSize, FontWeight.Black, ink.onFill),
            textAlign = TextAlign.Center,
        )
    }
}

private fun DrawScope.drawCoinHalo(ink: CoinInk) {
    val radius = size.minDimension / 2 + 13.dp.toPx()
    drawCircle(
        Brush.radialGradient(
            listOf(ink.glow.copy(alpha = 0.45f), Color.Transparent),
            center = center,
            radius = radius,
        ),
        radius = radius,
    )
}

/** The full-screen glow behind the coin stage. */
@Composable
internal fun CoinGlow(tickerColor: String?, strength: Float = 0.5f, modifier: Modifier = Modifier) {
    val ink = remember(tickerColor) { CoinInk.of(tickerColor) }
    Canvas(modifier.fillMaxSize()) {
        val centre = Offset(size.width * 0.5f, size.height * 0.42f)
        drawRect(
            Brush.radialGradient(
                listOf(
                    ink.glow.copy(alpha = strength),
                    ink.glow.copy(alpha = strength * 0.28f),
                    Color.Transparent,
                ),
                center = centre,
                radius = 145.dp.toPx(),
            ),
        )
    }
}

/** The small hue pip on a row icon that tells chains apart. */
internal fun chainPipColor(chainId: String): Color {
    var hue = 0
    for (byte in chainId.toByteArray(Charsets.UTF_8)) {
        hue = (hue * 31 + (byte.toInt() and 0xFF)) % 360
    }
    return Color(android.graphics.Color.HSVToColor(floatArrayOf(hue.toFloat(), 0.8f, 0.95f)))
}

/** Line glyphs drawn in place of the Apple Watch's SF Symbols. */
internal enum class Glyph {
    GEAR, GRID, LIST, QR, BELL, EYE, EYE_SLASH, INFO, CHECK, CHEVRON, LOCK, PHONE, PHONE_SLASH, REQUEST, COIN_B
}

@Composable
internal fun GlyphIcon(glyph: Glyph, color: Color, size: Dp, modifier: Modifier = Modifier) {
    Canvas(modifier.size(size)) { drawGlyph(glyph, color) }
}

private fun DrawScope.drawGlyph(glyph: Glyph, color: Color) {
    val s = size.minDimension
    fun p(x: Float, y: Float) = Offset(x * s, y * s)
    fun line(a: Offset, b: Offset, width: Float = 0.12f) =
        drawLine(color, a, b, strokeWidth = width * s, cap = StrokeCap.Round)
    fun polyline(points: List<Offset>, width: Float = 0.13f) {
        val path = Path().apply {
            moveTo(points[0].x, points[0].y)
            points.drop(1).forEach { lineTo(it.x, it.y) }
        }
        drawPath(path, color, style = Stroke(width * s, cap = StrokeCap.Round, join = androidx.compose.ui.graphics.StrokeJoin.Round))
    }
    when (glyph) {
        Glyph.GEAR -> {
            for (i in 0 until 8) {
                val angle = i * Math.PI / 4
                val inner = p(0.5f + 0.24f * cos(angle).toFloat(), 0.5f + 0.24f * sin(angle).toFloat())
                val outer = p(0.5f + 0.44f * cos(angle).toFloat(), 0.5f + 0.44f * sin(angle).toFloat())
                line(inner, outer, 0.17f)
            }
            drawCircle(color, radius = 0.3f * s, center = p(0.5f, 0.5f))
            drawCircle(Color.Black, radius = 0.12f * s, center = p(0.5f, 0.5f))
        }
        Glyph.GRID -> listOf(0.27f to 0.27f, 0.73f to 0.27f, 0.27f to 0.73f, 0.73f to 0.73f).forEach { (x, y) ->
            drawCircle(color, radius = 0.2f * s, center = p(x, y))
        }
        Glyph.LIST -> listOf(0.22f, 0.5f, 0.78f).forEach { y ->
            drawCircle(color, radius = 0.075f * s, center = p(0.12f, y))
            line(p(0.32f, y), p(0.9f, y), 0.12f)
        }
        Glyph.QR -> {
            listOf(0.08f to 0.08f, 0.56f to 0.08f, 0.08f to 0.56f).forEach { (x, y) ->
                drawRoundRect(color, p(x, y), Size(0.36f * s, 0.36f * s), CornerRadius(0.06f * s), style = Stroke(0.09f * s))
                drawRect(color, p(x + 0.12f, y + 0.12f), Size(0.12f * s, 0.12f * s))
            }
            listOf(0.58f to 0.58f, 0.8f to 0.8f, 0.8f to 0.58f, 0.58f to 0.8f).forEach { (x, y) ->
                drawRect(color, p(x, y), Size(0.13f * s, 0.13f * s))
            }
        }
        Glyph.BELL -> {
            val bell = Path().apply {
                moveTo(0.16f * s, 0.74f * s)
                lineTo(0.84f * s, 0.74f * s)
                lineTo(0.74f * s, 0.6f * s)
                lineTo(0.74f * s, 0.42f * s)
                cubicTo(0.74f * s, 0.24f * s, 0.63f * s, 0.12f * s, 0.5f * s, 0.12f * s)
                cubicTo(0.37f * s, 0.12f * s, 0.26f * s, 0.24f * s, 0.26f * s, 0.42f * s)
                lineTo(0.26f * s, 0.6f * s)
                close()
            }
            drawPath(bell, color)
            drawCircle(color, radius = 0.1f * s, center = p(0.5f, 0.82f))
        }
        Glyph.EYE, Glyph.EYE_SLASH -> {
            val eye = Path().apply {
                moveTo(0.04f * s, 0.5f * s)
                quadraticTo(0.5f * s, 0.02f * s, 0.96f * s, 0.5f * s)
                quadraticTo(0.5f * s, 0.98f * s, 0.04f * s, 0.5f * s)
                close()
            }
            if (glyph == Glyph.EYE) {
                drawPath(eye, color)
                drawCircle(Color.Black.copy(alpha = 0.75f), radius = 0.17f * s, center = p(0.5f, 0.5f))
                drawCircle(color, radius = 0.08f * s, center = p(0.5f, 0.5f))
            } else {
                drawPath(eye, color, style = Stroke(0.1f * s))
                drawCircle(color, radius = 0.12f * s, center = p(0.5f, 0.5f))
                line(p(0.12f, 0.1f), p(0.88f, 0.9f), 0.11f)
            }
        }
        Glyph.INFO -> {
            drawCircle(color, radius = 0.46f * s, center = p(0.5f, 0.5f))
            drawCircle(Color.Black, radius = 0.07f * s, center = p(0.5f, 0.28f))
            drawLine(Color.Black, p(0.5f, 0.44f), p(0.5f, 0.74f), 0.13f * s, StrokeCap.Round)
        }
        Glyph.CHECK -> polyline(listOf(p(0.16f, 0.54f), p(0.4f, 0.78f), p(0.86f, 0.24f)))
        Glyph.CHEVRON -> polyline(listOf(p(0.34f, 0.16f), p(0.68f, 0.5f), p(0.34f, 0.84f)), width = 0.15f)
        Glyph.LOCK -> {
            drawArc(
                color, 180f, 180f, false, p(0.3f, 0.1f), Size(0.4f * s, 0.46f * s),
                style = Stroke(0.11f * s),
            )
            line(p(0.3f, 0.33f), p(0.3f, 0.46f), 0.11f)
            line(p(0.7f, 0.33f), p(0.7f, 0.46f), 0.11f)
            drawRoundRect(color, p(0.18f, 0.44f), Size(0.64f * s, 0.48f * s), CornerRadius(0.1f * s))
        }
        Glyph.PHONE, Glyph.PHONE_SLASH -> {
            drawRoundRect(
                color, p(0.28f, 0.06f), Size(0.44f * s, 0.88f * s), CornerRadius(0.1f * s),
                style = Stroke(0.09f * s),
            )
            if (glyph == Glyph.PHONE_SLASH) line(p(0.1f, 0.12f), p(0.9f, 0.88f), 0.1f)
        }
        Glyph.REQUEST -> {
            drawRoundRect(color, p(0.08f, 0.1f), Size(0.84f * s, 0.64f * s), CornerRadius(0.18f * s))
            val tail = Path().apply {
                moveTo(0.24f * s, 0.7f * s)
                lineTo(0.24f * s, 0.92f * s)
                lineTo(0.46f * s, 0.72f * s)
                close()
            }
            drawPath(tail, color)
            drawLine(Color.Black, p(0.5f, 0.24f), p(0.5f, 0.46f), 0.11f * s, StrokeCap.Round)
            drawCircle(Color.Black, radius = 0.06f * s, center = p(0.5f, 0.6f))
        }
        Glyph.COIN_B -> drawCircle(color, radius = 0.42f * s, center = p(0.5f, 0.5f), style = Stroke(0.1f * s))
    }
}

/** The tinted round icon at the start of a menu row. */
@Composable
internal fun MenuRowIcon(glyph: Glyph?, color: Color, label: String? = null) {
    Box(
        Modifier.size(30.dp).background(color.copy(alpha = 0.22f), CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        if (glyph != null) GlyphIcon(glyph, color, 15.dp)
        if (label != null) Text(label, style = d5Style(16.sp, FontWeight.Bold, color))
    }
}

/** A Design 5 capsule row: icon, label, optional detail, chevron or check. */
@Composable
internal fun PillRow(
    modifier: Modifier = Modifier,
    content: @Composable RowScope.() -> Unit,
) {
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(50))
            .background(D5.Pill)
            .padding(horizontal = 7.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(9.dp),
        content = content,
    )
}

@Composable
internal fun RowScope.PillFill() = Spacer(Modifier.weight(1f))

@Composable
internal fun Chevron() = GlyphIcon(Glyph.CHEVRON, D5.Secondary, 9.dp, Modifier.width(9.dp))

/** Screen diameter in dp and whether the face is round, for the round-edge rules. */
internal data class Face(val width: Float, val height: Float, val round: Boolean) {
    val diameter: Float get() = min(width, height)

    /** Horizontal inset that keeps content of the given height inside the round edge at [top]. */
    fun insetAt(top: Float, height: Float = 0f): Float {
        if (!round) return 6f
        val y = if (top + height < diameter / 2) top else if (top > diameter / 2) top + height else diameter / 2
        val half = BalancesModeRules.chordHalfWidth(diameter.toDouble(), y.toDouble()).toFloat()
        return (diameter / 2 - half + 4f).coerceAtLeast(6f)
    }
}

@Composable
internal fun rememberFace(): Face {
    val configuration = LocalConfiguration.current
    return remember(configuration) {
        Face(
            configuration.screenWidthDp.toFloat(),
            configuration.screenHeightDp.toFloat(),
            configuration.isScreenRound,
        )
    }
}

/** Gives [content] the face measured from its own constraints. */
@Composable
internal fun FaceBox(modifier: Modifier = Modifier, content: @Composable (Face) -> Unit) {
    val round = LocalConfiguration.current.isScreenRound
    BoxWithConstraints(modifier.fillMaxSize()) {
        content(Face(maxWidth.value, maxHeight.value, round))
    }
}
