// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material3.Text

@Composable
fun BalanceRow(
    name: String,
    tick: String,
    tickerColor: String,
    amountText: String,
    fiatText: String,
    fiatMode: Boolean,
    noPrice: Boolean,
    modifier: Modifier = Modifier,
    chainPipColor: Color = D5.Green,
    iconHash: String = "",
    image: (String) -> ByteArray? = { null },
) {
    val images = rememberDecodedCoinImageCache(image)
    BalanceRowContent(
        name = name,
        tick = tick,
        tickerColor = tickerColor,
        iconHash = iconHash,
        images = images,
        pipColor = chainPipColor,
        primary = BalanceRowRules.amountPrimary(fiatMode, amountText, fiatText),
        secondary = BalanceRowRules.amountSecondary(fiatMode, amountText, noPrice),
        modifier = modifier,
    )
}

/** A Design 5 balance row: ringed coin, name over ticker, amount on the right. */
@Composable
internal fun BalanceRowContent(
    name: String,
    tick: String,
    tickerColor: String?,
    iconHash: String?,
    images: DecodedCoinImageCache,
    pipColor: Color,
    primary: String,
    secondary: String?,
    modifier: Modifier = Modifier,
) {
    val stacked = BalanceRowRules.stacksNameOverAmount(LocalConfiguration.current.screenWidthDp)
    Row(
        modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        RowIcon(tick, tickerColor, iconHash, images, pipColor)
        if (stacked) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                NameAndTicker(name, tick, tickerColor)
                // Stacked rows set the amount under the name, clear of the round edge on the right.
                AmountCell(primary, secondary, Modifier.fillMaxWidth(), Alignment.Start)
            }
        } else {
            NameAndTicker(name, tick, tickerColor, Modifier.weight(1f))
            Spacer(Modifier.width(4.dp))
            AmountCell(primary, secondary)
        }
    }
}

@Composable
private fun NameAndTicker(name: String, tick: String, tickerColor: String?, modifier: Modifier = Modifier) {
    val ink = remember(tickerColor) { CoinInk.of(tickerColor) }
    Column(modifier) {
        Text(
            name,
            style = d5Style(14.sp, FontWeight.SemiBold),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(tick, style = d5Style(10.sp, color = ink.glow), maxLines = 1)
    }
}

@Composable
private fun AmountCell(
    primary: String,
    secondary: String?,
    modifier: Modifier = Modifier,
    alignment: Alignment.Horizontal = Alignment.End,
) {
    Column(modifier, horizontalAlignment = alignment) {
        // Amounts wrap rather than clip: a long balance takes a second line, never an ellipsis.
        Text(primary, style = d5Style(13.sp, FontWeight.Bold))
        secondary?.let { Text(it, style = d5Style(10.sp, color = D5.Secondary)) }
    }
}

@Composable
private fun RowIcon(
    tick: String,
    tickerColor: String?,
    iconHash: String?,
    images: DecodedCoinImageCache,
    pipColor: Color,
) {
    Box(Modifier.size(BalanceRowRules.ICON_DP.dp)) {
        CoinArtwork(tick, tickerColor, iconHash, images, BalanceRowRules.ICON_DP.dp)
        Box(
            Modifier.align(Alignment.BottomEnd).size(BalanceRowRules.PIP_DP.dp)
                .background(pipColor, CircleShape)
                .border(1.dp, Color.Black, CircleShape),
        )
    }
}
