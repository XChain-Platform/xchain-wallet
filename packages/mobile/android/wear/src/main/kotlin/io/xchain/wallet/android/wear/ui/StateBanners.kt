package io.xchain.wallet.android.wear.ui

import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import io.xchain.wallet.android.wear.R
import io.xchain.wallet.android.wear.ui.StateBannerRules.AgeLine
import io.xchain.wallet.android.wear.ui.StateBannerRules.Banner

private val AgeAmber = Color(0xFFFFB300)

@Composable
fun StateBanners(
    banners: List<Banner>,
    modifier: Modifier = Modifier,
    textFor: @Composable (Banner) -> String = { stringResource(it.stringRes()) },
) {
    Column(modifier = modifier) {
        banners.forEach { banner ->
            Text(
                text = textFor(banner),
                style = MaterialTheme.typography.labelSmall,
            )
        }
    }
}

@Composable
fun Age(line: AgeLine, text: String, modifier: Modifier = Modifier) {
    Text(
        text = text,
        modifier = modifier,
        color = if (line == AgeLine.AGE_AMBER) AgeAmber else MaterialTheme.colorScheme.onBackground,
        style = MaterialTheme.typography.labelSmall,
    )
}

@Composable
fun Hidden(
    hidden: Boolean,
    modifier: Modifier = Modifier,
    hiddenText: @Composable () -> String = { stringResource(R.string.state_hidden) },
) {
    if (hidden) {
        Text(text = hiddenText(), modifier = modifier)
    }
}

@StringRes
private fun Banner.stringRes(): Int = when (this) {
    Banner.LOADING -> R.string.state_loading
    Banner.LOCKED -> R.string.state_locked
    Banner.UNREACHABLE -> R.string.state_unreachable
    Banner.STALE_24H -> R.string.state_stale24h
}

/** The icon a balances banner carries, matching the Apple Watch BalanceNotice. */
internal fun bannerGlyph(key: String): Glyph = when (key) {
    "state.locked" -> Glyph.LOCK
    "state.unreachable" -> Glyph.PHONE_SLASH
    "state.amountHidden" -> Glyph.EYE_SLASH
    else -> Glyph.PHONE
}

/** One dark state banner: orange text and icon on a dim orange capsule. */
@Composable
internal fun BalanceNotice(text: String, glyph: Glyph, modifier: Modifier = Modifier, compact: Boolean = false) {
    // Long notices (the day-old refresh prompt) and the narrow top of the coin stage take smaller type.
    val small = compact || text.length > LONG_NOTICE
    val size = if (small) 11.sp else 13.sp
    Row(
        modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(50))
            .background(D5.BannerBackground)
            .padding(horizontal = 10.dp, vertical = if (small) 4.dp else 6.dp)
            .semantics(mergeDescendants = true) { contentDescription = text },
        horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        GlyphIcon(glyph, D5.Orange, if (small) 11.dp else 13.dp)
        Text(
            text,
            style = d5Style(size, FontWeight.Bold, D5.Orange),
            textAlign = TextAlign.Center,
            maxLines = 3,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

private const val LONG_NOTICE = 20

/** The banners above the balances header, one per state key. */
@Composable
internal fun BalanceHeaderBanners(
    keys: List<String>,
    text: @Composable (String) -> String,
    modifier: Modifier = Modifier,
) {
    if (keys.isEmpty()) return
    Column(modifier, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        keys.forEach { key -> BalanceNotice(text(key), bannerGlyph(key)) }
    }
}
