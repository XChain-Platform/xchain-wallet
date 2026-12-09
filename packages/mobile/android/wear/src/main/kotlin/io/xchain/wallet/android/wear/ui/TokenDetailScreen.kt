// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.ui

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.wear.compose.material3.Text
import io.xchain.wallet.android.wear.R

@Composable
fun TokenDetailScreen(display: TokenDetailDisplay, artwork: ByteArray?, onOpenOnPhone: () -> Unit) =
    TokenDetailScreen(
        display,
        artwork,
        stringResource(R.string.w2_open_on_phone),
        display.notice?.let { stringResource(noticeText(it)) },
        stringResource(R.string.state_amount_hidden),
        onOpenOnPhone,
    )

@Composable
internal fun TokenDetailScreen(
    display: TokenDetailDisplay,
    artwork: ByteArray?,
    openText: String,
    noticeText: String?,
    hiddenText: String = "",
    onOpenOnPhone: () -> Unit,
) {
    val bitmap = remember(artwork) {
        artwork?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }
    }
    var fullScreen by remember { mutableStateOf(false) }
    var showValue by remember { mutableStateOf(false) }
    val art: @Composable (Modifier) -> Unit = { modifier ->
        if (bitmap != null) {
            Image(bitmap, display.displayName, modifier)
        } else {
            // Without artwork the coin shows as the Design 5 ringed coin in its ticker colour.
            Box(modifier, Alignment.Center) {
                BoxWithConstraints(Modifier.fillMaxSize(), Alignment.Center) {
                    CoinArt(display.glyph ?: display.tick, glyphHex(display.glyphRgb), minOf(maxWidth, maxHeight) * 0.8f)
                }
            }
        }
    }
    if (fullScreen) {
        Box(Modifier.fillMaxSize().clickable { fullScreen = false }, Alignment.Center) { art(Modifier.fillMaxSize()) }
        return
    }
    val state = rememberTransformingLazyColumnState()
    val centered = Modifier.fillMaxWidth()
    MenuColumn(state) {
        item {
            BoxWithConstraints(Modifier.fillMaxWidth(), Alignment.Center) {
                val side = (InscribedSquare.side(maxWidth.value.toDouble()) * 0.62).dp
                art(Modifier.size(side).clickable { fullScreen = true })
            }
        }
        item {
            Text(
                display.displayName,
                centered.semantics { contentDescription = AccessibilityLabels.tokenIdentity(display) },
                style = d5Style(17.sp, FontWeight.Bold),
                textAlign = TextAlign.Center,
            )
        }
        item {
            Text(
                display.tick,
                centered.semantics { contentDescription = AccessibilityLabels.tokenIdentity(display) },
                style = d5Style(11.sp, color = D5.Secondary),
                textAlign = TextAlign.Center,
            )
        }
        item {
            Text(
                if (showValue) display.valueText else display.amountText,
                centered
                    .clickable { showValue = !showValue }
                    .semantics {
                        contentDescription = AccessibilityLabels.tokenAmount(display, showValue, hiddenText)
                    },
                style = d5Style(20.sp, FontWeight.ExtraBold),
                textAlign = TextAlign.Center,
            )
        }
        display.changeText?.let {
            item { Text(it, centered, style = d5Style(11.sp, FontWeight.SemiBold, D5.Tertiary), textAlign = TextAlign.Center) }
        }
        display.chart?.let { item { PriceLine(it, Modifier.fillMaxWidth().height(48.dp).testTag("price-line")) } }
        display.priceSourceText?.let {
            item { Text(it, centered, style = d5Style(11.sp, color = D5.Secondary), textAlign = TextAlign.Center) }
        }
        noticeText?.let {
            item { Text(it, centered, style = d5Style(12.sp, color = D5.Secondary), textAlign = TextAlign.Center) }
        }
        items(display.facts.size) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(50))
                    .background(D5.Pill)
                    .padding(horizontal = 10.dp, vertical = 6.dp)
                    .semantics(mergeDescendants = true) { contentDescription = AccessibilityLabels.fact(display.facts[it]) },
            ) {
                Text("${display.facts[it].label}: ${display.facts[it].value}", style = d5Style(12.sp))
            }
        }
        display.description?.let {
            item { Text(it, centered, style = d5Style(12.sp, color = D5.Secondary)) }
        }
        item {
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(50))
                    .background(D5.ModePill)
                    .clickable(role = Role.Button, onClick = onOpenOnPhone)
                    .padding(horizontal = 12.dp, vertical = 9.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                GlyphIcon(Glyph.PHONE, D5.Primary, 13.dp)
                Text(openText, style = d5Style(13.sp, FontWeight.Bold))
            }
        }
    }
}

/** The ticker colour back as #RRGGBB, for the coin art. */
internal fun glyphHex(rgb: List<Double>?): String? = rgb?.takeIf { it.size == 3 }?.let { channels ->
    "#" + channels.joinToString("") { "%02X".format((it * 255).toInt().coerceIn(0, 255)) }
}

private fun noticeText(notice: TokenDetailNotice) = when (notice) {
    TokenDetailNotice.MORE_DETAILS_WHEN_NEAR -> R.string.w2_more_details
    TokenDetailNotice.DETAILS_UNAVAILABLE -> R.string.w2_details_unavailable
}
