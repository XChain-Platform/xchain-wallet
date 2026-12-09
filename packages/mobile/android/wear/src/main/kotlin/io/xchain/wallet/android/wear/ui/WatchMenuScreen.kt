// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.TransformingLazyColumn
import androidx.wear.compose.foundation.lazy.TransformingLazyColumnState
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.foundation.rotary.RotaryScrollableDefaults
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text
import androidx.wear.compose.foundation.lazy.TransformingLazyColumnScope
import io.xchain.wallet.android.wear.R
import io.xchain.wallet.android.wear.data.WatchDisplayRules.UnitsMode

/** Menu keys the Wear menu shows, in order, as on the Apple Watch. */
internal object WatchMenuRows {
    const val ABOUT_KEY = "w1.about"
    const val AMOUNTS_KEY = "w1.amounts"

    /** The label keys of the menu rows; Requests only while a request waits. */
    fun keys(waiting: Int): List<String> =
        listOfNotNull("w1.requests".takeIf { waiting > 0 }, "w1.receive", "w3.title", AMOUNTS_KEY, ABOUT_KEY)

    /** The detail beside Amounts names the current choice, always Fiat or Units. */
    fun amountsDetailKey(mode: UnitsMode): String =
        if (mode == UnitsMode.UNITS) AmountsChoiceRules.UNITS_KEY else AmountsChoiceRules.FIAT_KEY
}

/** The Show amounts in page's rules: Fiat and Units, Fiat closed on test networks. */
internal object AmountsChoiceRules {
    const val TITLE_KEY = "w1.showAmountsIn"
    const val FIAT_KEY = "w1.fiat"
    const val UNITS_KEY = "w1.units"
    const val NO_FIAT_TEST_NETWORKS_KEY = "w1.noFiatTestNetworks"

    fun canSelect(choice: UnitsMode, isTestNetwork: Boolean): Boolean = choice != UnitsMode.FIAT || !isTestNetwork

    /** The mode to store after a tap, or null when the tap changes nothing. */
    fun select(current: UnitsMode, choice: UnitsMode, isTestNetwork: Boolean): UnitsMode? =
        choice.takeIf { it != current && canSelect(it, isTestNetwork) }
}

@Composable
fun WatchMenuScreen(
    mode: UnitsMode,
    unread: Int,
    waiting: Int,
    walletName: String,
    onReceive: () -> Unit,
    onAlerts: () -> Unit,
    onRequests: () -> Unit,
    onAmounts: () -> Unit,
    onAbout: () -> Unit,
) = WatchMenuScreen(
    mode,
    unread,
    waiting,
    walletName,
    onReceive,
    onAlerts,
    onRequests,
    onAmounts,
    onAbout,
    ::menuText,
)

@Composable
internal fun WatchMenuScreen(
    mode: UnitsMode,
    unread: Int,
    waiting: Int,
    walletName: String,
    onReceive: () -> Unit,
    onAlerts: () -> Unit,
    onRequests: () -> Unit,
    onAmounts: () -> Unit,
    onAbout: () -> Unit,
    text: @Composable (String) -> String,
) {
    val state = rememberTransformingLazyColumnState()
    MenuColumn(state) {
        item { MenuTitle(walletName, text("w1.menu")) }
        if (waiting > 0) {
            item { MenuRow(text("w1.requests"), Glyph.REQUEST, D5.Orange, onRequests, count = waiting) }
        }
        item { MenuRow(text("w1.receive"), Glyph.QR, D5.Teal, onReceive) }
        item { MenuRow(text("w3.title"), Glyph.BELL, D5.Red, onAlerts, count = unread) }
        item {
            MenuRow(
                text(WatchMenuRows.AMOUNTS_KEY),
                Glyph.EYE,
                D5.Purple,
                onAmounts,
                detail = text(WatchMenuRows.amountsDetailKey(mode)),
            )
        }
        item { MenuRow(text(WatchMenuRows.ABOUT_KEY), Glyph.INFO, D5.Green, onAbout) }
    }
}

@Composable
fun AmountsChoiceScreen(
    mode: UnitsMode,
    isTestNetwork: Boolean,
    onModeChange: (UnitsMode) -> Unit,
) = AmountsChoiceScreen(mode, isTestNetwork, onModeChange, ::menuText)

@Composable
internal fun AmountsChoiceScreen(
    mode: UnitsMode,
    isTestNetwork: Boolean,
    onModeChange: (UnitsMode) -> Unit,
    text: @Composable (String) -> String,
) {
    val state = rememberTransformingLazyColumnState()
    fun choose(choice: UnitsMode) {
        AmountsChoiceRules.select(mode, choice, isTestNetwork)?.let(onModeChange)
    }
    MenuColumn(state) {
        item {
            Text(
                text(AmountsChoiceRules.TITLE_KEY),
                style = d5Style(17.sp, FontWeight.Bold),
                modifier = Modifier.fillMaxWidth().padding(horizontal = TITLE_INSET).padding(bottom = 2.dp),
            )
        }
        item {
            ChoiceRow(
                text(AmountsChoiceRules.FIAT_KEY),
                "$",
                selected = mode == UnitsMode.FIAT,
                enabled = AmountsChoiceRules.canSelect(UnitsMode.FIAT, isTestNetwork),
            ) { choose(UnitsMode.FIAT) }
        }
        if (isTestNetwork) {
            item {
                Text(
                    text(AmountsChoiceRules.NO_FIAT_TEST_NETWORKS_KEY),
                    style = d5Style(11.sp, color = D5.Secondary),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 7.dp),
                )
            }
        }
        item {
            ChoiceRow(text(AmountsChoiceRules.UNITS_KEY), "#", selected = mode == UnitsMode.UNITS, enabled = true) {
                choose(UnitsMode.UNITS)
            }
        }
    }
}

/** Extra side room for a title line, which sits where the round face is narrowest. */
internal val TITLE_INSET = 14.dp

/** A Design 5 scrolling column: the round-face insets, the crown, and the time on top. */
@Composable
internal fun MenuColumn(
    state: TransformingLazyColumnState,
    content: TransformingLazyColumnScope.() -> Unit,
) {
    ScreenScaffold(scrollState = state) { _ ->
        FaceBox { face ->
            val side = if (face.round) face.diameter * 0.06f else 6f
            val bottom = if (face.round) {
                BalancesModeRules.listBottomPadding(face.diameter.toDouble(), (face.width - 2 * side - 24).toDouble()).toFloat()
            } else {
                8f
            }
            TransformingLazyColumn(
                modifier = Modifier.fillMaxSize(),
                state = state,
                contentPadding = PaddingValues(
                    start = side.dp,
                    end = side.dp,
                    top = (if (face.round) face.diameter * 0.15f else 26f).dp,
                    bottom = bottom.dp,
                ),
                rotaryScrollableBehavior = RotaryScrollableDefaults.behavior(state),
                verticalArrangement = Arrangement.spacedBy(5.dp),
                content = content,
            )
        }
    }
}

@Composable
private fun MenuTitle(walletName: String, menu: String) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = TITLE_INSET, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            walletName,
            style = d5Style(17.sp, FontWeight.Bold),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Text(menu, style = d5Style(11.sp, color = D5.Secondary), maxLines = 1)
    }
}

@Composable
private fun MenuRow(
    label: String,
    glyph: Glyph,
    color: Color,
    onClick: () -> Unit,
    count: Int? = null,
    detail: String? = null,
) {
    PillRow(Modifier.clip(RoundedCornerShape(50)).clickable(role = Role.Button, onClick = onClick)) {
        MenuRowIcon(glyph, color)
        Text(label, style = d5Style(14.sp, FontWeight.SemiBold), maxLines = 1, overflow = TextOverflow.Ellipsis)
        PillFill()
        count?.let { Text(it.toString(), style = d5Style(15.sp, color = D5.Secondary)) }
        detail?.let { Text(it, style = d5Style(11.sp, FontWeight.SemiBold, D5.Secondary), maxLines = 1) }
        Chevron()
    }
}

@Composable
private fun ChoiceRow(
    label: String,
    symbol: String,
    selected: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    PillRow(
        Modifier
            .clip(RoundedCornerShape(50))
            .clickable(enabled = enabled, role = Role.RadioButton, onClick = onClick)
            .semantics { this.selected = selected }
            .alpha(if (enabled) 1f else 0.4f),
    ) {
        MenuRowIcon(null, D5.Purple, label = symbol)
        Text(label, style = d5Style(14.sp, FontWeight.SemiBold), maxLines = 1)
        PillFill()
        if (selected) GlyphIcon(Glyph.CHECK, D5.Purple, 13.dp)
    }
}

@Composable
private fun menuText(key: String): String = stringResource(
    when (key) {
        "w1.about" -> R.string.w1_about
        "w1.amounts" -> R.string.w1_amounts
        "w1.fiat" -> R.string.w1_fiat
        "w1.menu" -> R.string.w1_menu
        "w1.noFiatTestNetworks" -> R.string.w1_no_fiat_test_networks
        "w1.receive" -> R.string.w1_receive
        "w1.requests" -> R.string.w1_requests
        "w1.showAmountsIn" -> R.string.w1_show_amounts_in
        "w1.units" -> R.string.w1_units
        "w3.title" -> R.string.w3_title
        else -> error("Unknown menu text: $key")
    },
)
