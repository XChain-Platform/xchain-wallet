// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.TransformingLazyColumn
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.foundation.rotary.RotaryScrollableDefaults
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text
import io.xchain.wallet.android.wear.R
import io.xchain.wallet.android.wear.data.SnapshotQr
import io.xchain.wallet.android.wear.data.SnapshotReceive

@Composable
fun ReceiveScreen(receive: List<SnapshotReceive>) =
    ReceiveScreen(receive, stringResource(R.string.w6_empty))

/**
 * Receive: each chain's coin name above a QR code as large as the round face allows, with the
 * address below it for the crown to reach. Chains follow one another down the screen.
 */
@Composable
internal fun ReceiveScreen(receive: List<SnapshotReceive>, emptyText: String) {
    val pages = remember(receive) { ReceivePages.pages(receive) }
    if (pages.isEmpty()) {
        Column(
            modifier = Modifier.fillMaxSize().padding(24.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) { Text(emptyText, style = d5Style(17.sp, FontWeight.Bold), textAlign = TextAlign.Center) }
        return
    }

    val state = rememberTransformingLazyColumnState()
    ScreenScaffold(scrollState = state) { _ ->
        FaceBox { face ->
            val top = if (face.round) face.diameter * ReceivePages.LABEL_TOP_FRACTION else 22f
            val qrTop = top + ReceivePages.COIN_LABEL_HEIGHT + ReceivePages.CONTENT_SPACING
            val side = if (face.round) {
                ReceivePages.roundQrSide(face.diameter.toDouble(), qrTop.toDouble()).toFloat()
            } else {
                ReceivePages.qrSide(face.width.toDouble(), (face.height - qrTop).toDouble()).toFloat()
            }
            TransformingLazyColumn(
                modifier = Modifier.fillMaxSize(),
                state = state,
                contentPadding = PaddingValues(top = top.dp, bottom = (face.diameter * 0.2f).dp),
                rotaryScrollableBehavior = RotaryScrollableDefaults.behavior(state),
                verticalArrangement = Arrangement.spacedBy(ReceivePages.CONTENT_SPACING.dp),
            ) {
                pages.forEachIndexed { index, page ->
                    if (index > 0) item { Box(Modifier.height(24.dp)) }
                    item { CoinLabel(page.label) }
                    item {
                        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                            QrCard(page.qr, Modifier.size(side.dp).semantics { contentDescription = page.address })
                        }
                    }
                    // The address starts just below the fold, so each chain first shows only its
                    // name and a full QR, as on the Apple Watch; the crown scrolls down to it.
                    val belowFold = face.height - (qrTop + side) - 2 * ReceivePages.CONTENT_SPACING
                    if (belowFold > 0f) item { Box(Modifier.height(belowFold.dp)) }
                    item {
                        Text(
                            page.address,
                            style = d5Style(9.sp, FontWeight.Medium).copy(fontFamily = FontFamily.Monospace),
                            textAlign = TextAlign.Center,
                            modifier = Modifier.fillMaxWidth().padding(horizontal = (face.diameter * 0.16f).dp, vertical = 6.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CoinLabel(label: String) {
    Row(
        Modifier.fillMaxWidth().height(ReceivePages.COIN_LABEL_HEIGHT.dp),
        horizontalArrangement = Arrangement.spacedBy(5.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(contentAlignment = Alignment.Center) {
            GlyphIcon(Glyph.COIN_B, D5.Primary, 12.dp)
            Text(TokenGlyph.letter(label), style = d5Style(7.sp, FontWeight.Bold))
        }
        Text(label, style = d5Style(11.sp, FontWeight.SemiBold), maxLines = 1)
    }
}

/** A QR code on a white rounded card, two modules of quiet zone, as the Apple Watch QRView. */
@Composable
internal fun QrCard(qr: SnapshotQr, modifier: Modifier = Modifier) {
    val modules = remember(qr) { QrModules.unpack(qr.size, qr.bits) } ?: return
    Canvas(modifier) {
        val side = size.minDimension
        val origin = Offset((size.width - side) / 2, (size.height - side) / 2)
        drawRoundRect(Color.White, origin, Size(side, side), CornerRadius(12.dp.toPx()))
        val moduleSide = side / (qr.size + ReceivePages.QUIET_ZONE_MODULES * 2)
        modules.forEachIndexed { index, filled ->
            if (filled) {
                val column = index % qr.size + ReceivePages.QUIET_ZONE_MODULES
                val row = index / qr.size + ReceivePages.QUIET_ZONE_MODULES
                drawRect(
                    Color.Black,
                    origin + Offset(column * moduleSide, row * moduleSide),
                    Size(moduleSide + 0.5f, moduleSide + 0.5f),
                )
            }
        }
    }
}
