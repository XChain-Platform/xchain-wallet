// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.rotary.onRotaryScrollEvent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.TransformingLazyColumn
import androidx.wear.compose.foundation.lazy.TransformingLazyColumnState
import androidx.wear.compose.foundation.lazy.itemsIndexed
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.foundation.rotary.RotaryScrollableDefaults
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text
import io.xchain.wallet.android.wear.R
import io.xchain.wallet.android.wear.ui.BalancesModeRules.Mode
import kotlin.math.abs

/** The coin facts a balances line draws beside its text: ticker, colour, chain and day change. */
data class BalanceCoin(
    val tick: String,
    val tickerColor: String?,
    val chainId: String,
    val changeText: String? = null,
    val iconHash: String = "",
)

@Composable
fun BalancesScreen(
    display: BalancesDisplay,
    onMenu: () -> Unit,
) = BalancesScreen(display, onMenu, null) { balancesText(it) }

/**
 * Layout 4: the balances list with a mode pill that opens one coin at a time. The crown scrolls
 * the list; in coin mode it steps coin to coin, and going back to the list lands on that coin.
 */
@Composable
internal fun BalancesScreen(
    display: BalancesDisplay,
    onMenu: () -> Unit,
    onLineClick: ((Int) -> Unit)? = null,
    coins: List<BalanceCoin?> = emptyList(),
    hidden: Boolean = false,
    image: (String) -> ByteArray? = { null },
    text: @Composable (String) -> String,
) {
    val listState = rememberTransformingLazyColumnState()
    val images = rememberDecodedCoinImageCache(image)
    var mode by rememberSaveable { mutableStateOf(Mode.LIST) }
    var selected by rememberSaveable { mutableIntStateOf(0) }
    val rows = display.lines.withIndex().filter { it.value.name != null }
    val resolvedLabelText = mutableMapOf<String, String>()
    for ((_, line) in rows) {
        val primaryKey = line.primary?.key
        if (primaryKey != null) {
            resolvedLabelText[primaryKey] = text(primaryKey)
            if (primaryKey == "state.hidden") {
                resolvedLabelText[SpokenLabels.HIDDEN_KEY] = text(SpokenLabels.HIDDEN_KEY)
            }
        }
        val secondaryKey = line.secondary?.key
        if (secondaryKey != null) resolvedLabelText[secondaryKey] = text(secondaryKey)
    }
    val labels = AccessibilityLabels.balanceLines(display, resolvedLabelText::getValue)
    val bannerKeys = headerBannerKeys(display.banners, hidden)
    val total = if (hidden) text("state.hidden") else display.header?.let { resolved(it, text) }.orEmpty()
    val strings = HeaderText(
        walletTotal = text("w1.walletTotal"),
        menu = text("w1.menu"),
        coins = text("w1.coins"),
        list = text("w1.list"),
        showCoins = text("w1.showCoins"),
        showList = text("w1.showList"),
    )
    val banners = bannerKeys.map { text(it) }
    val positionFormat = text("w1.coinPosition")

    // The coin the list was last returned to; it holds until the wearer scrolls the list.
    var kept by rememberSaveable { mutableStateOf<Int?>(null) }
    if (mode == Mode.LIST) {
        LaunchedEffect(listState) {
            snapshotFlow { listState.isScrollInProgress }.collect { scrolling -> if (scrolling) kept = null }
        }
    }

    fun toggle() {
        when (mode) {
            Mode.LIST -> {
                selected = kept ?: BalancesModeRules.coinIndex(listRow(listState, rows.size), rows.size)
                mode = Mode.COIN
            }
            Mode.COIN -> {
                kept = selected
                listState.requestScrollToItem(BalancesModeRules.listPosition(selected) + LIST_HEADER_ITEMS)
                mode = Mode.LIST
            }
        }
    }

    when (mode) {
        Mode.LIST -> ScreenScaffold(scrollState = listState) { _ ->
            FaceBox { face ->
                ListMode(
                    face = face,
                    listState = listState,
                    rows = rows,
                    labels = labels,
                    coins = coins,
                    images = images,
                    banners = banners,
                    bannerKeys = bannerKeys,
                    total = total,
                    strings = strings,
                    onMenu = onMenu,
                    onToggle = ::toggle,
                    onLineClick = onLineClick,
                    text = text,
                )
            }
        }
        Mode.COIN -> ScreenScaffold(timeText = {}) { _ ->
            FaceBox { face ->
                CoinMode(
                    face = face,
                    rows = rows,
                    coins = coins,
                    images = images,
                    selected = BalancesModeRules.step(selected, rows.size, 0),
                    onSelect = { selected = BalancesModeRules.step(it, rows.size, 0) },
                    banners = banners,
                    bannerKeys = bannerKeys,
                    total = total,
                    strings = strings,
                    positionFormat = positionFormat,
                    onToggle = ::toggle,
                    onLineClick = onLineClick,
                    text = text,
                )
            }
        }
    }
}

private data class HeaderText(
    val walletTotal: String,
    val menu: String,
    val coins: String,
    val list: String,
    val showCoins: String,
    val showList: String,
)

/** The banner keys above the header: the display's state banners, plus Amount hidden. */
internal fun headerBannerKeys(banners: List<String>, hidden: Boolean): List<String> =
    if (hidden && SpokenLabels.HIDDEN_KEY !in banners) banners + SpokenLabels.HIDDEN_KEY else banners

/**
 * The row coin mode opens on: the first coin at the top of the list, the last coin at its end,
 * and otherwise the row nearest the middle of the round face.
 */
private fun listRow(state: TransformingLazyColumnState, count: Int): Int? = when {
    count <= 0 -> null
    !state.canScrollBackward -> 0
    !state.canScrollForward -> count - 1
    else -> centerRow(state)?.coerceIn(0, count - 1)
}

/** The coin row nearest the middle of the viewport, excluding the leading header item. */
private fun centerRow(state: TransformingLazyColumnState): Int? {
    val info = state.layoutInfo
    val items = info.visibleItems
    if (items.isEmpty()) return null
    val middle = (info.viewportSize.height) / 2
    return items.minByOrNull { abs(it.offset + it.measuredHeight / 2 - middle) }
        ?.index
        ?.minus(LIST_HEADER_ITEMS)
        ?.coerceAtLeast(0)
}

private const val LIST_HEADER_ITEMS = 1

/** Top of the header, below the time on a round face. */
private fun headerTop(face: Face, withTime: Boolean): Float =
    if (!face.round) (if (withTime) 26f else 8f) else face.diameter * (if (withTime) 0.15f else 0.075f)

@Composable
private fun ListMode(
    face: Face,
    listState: TransformingLazyColumnState,
    rows: List<IndexedValue<BalanceLine>>,
    labels: List<String>,
    coins: List<BalanceCoin?>,
    images: DecodedCoinImageCache,
    banners: List<String>,
    bannerKeys: List<String>,
    total: String,
    strings: HeaderText,
    onMenu: () -> Unit,
    onToggle: () -> Unit,
    onLineClick: ((Int) -> Unit)?,
    text: @Composable (String) -> String,
) {
    val top = headerTop(face, withTime = true)
    val bannerHeight = 30f * banners.size
    val headerHeight = 34f
    val rowInset = if (face.round) face.diameter * 0.075f else 4f
    val bottomPadding = if (face.round) {
        BalancesModeRules.listBottomPadding(face.diameter.toDouble(), (face.width - 2 * rowInset - 16).toDouble()).toFloat()
    } else {
        8f
    }
    val bannerInset = (face.insetAt(top, bannerHeight) - rowInset).coerceAtLeast(0f)
    val headerInset = (maxOf(face.insetAt(top + bannerHeight + 8f), rowInset + 4f) - rowInset)
        .coerceAtLeast(0f)
    TransformingLazyColumn(
        modifier = Modifier.fillMaxSize(),
        state = listState,
        contentPadding = androidx.compose.foundation.layout.PaddingValues(
            start = rowInset.dp,
            end = rowInset.dp,
            top = top.dp,
            bottom = bottomPadding.dp,
        ),
        rotaryScrollableBehavior = RotaryScrollableDefaults.behavior(listState),
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        item(key = "header") {
            Column(Modifier.fillMaxWidth()) {
                if (banners.isNotEmpty()) {
                    Column(
                        Modifier.padding(horizontal = bannerInset.dp).padding(bottom = 3.dp),
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        banners.forEachIndexed { index, banner ->
                            BalanceNotice(banner, bannerGlyph(bannerKeys[index]))
                        }
                    }
                }
                ModeHeader(
                    mode = Mode.LIST,
                    total = total,
                    strings = strings,
                    compact = face.diameter < 210,
                    onMenu = onMenu,
                    onToggle = onToggle,
                    modifier = Modifier.heightIn(min = headerHeight.dp).padding(horizontal = headerInset.dp),
                )
            }
        }
        itemsIndexed(rows) { position, row ->
            val coin = coins.getOrNull(row.index)
            val click = onLineClick?.let { { it(row.index) } }
            BalanceListRow(row.value, coin, images, labels[position], click, text)
        }
    }
}

@Composable
private fun BalanceListRow(
    line: BalanceLine,
    coin: BalanceCoin?,
    images: DecodedCoinImageCache,
    label: String,
    onClick: (() -> Unit)?,
    text: @Composable (String) -> String,
) {
    val clickModifier = if (onClick == null) Modifier else Modifier.clickable(onClick = onClick)
    val primary = resolved(requireNotNull(line.primary), text)
    val secondary = line.secondary?.let { resolved(it, text) }
    BalanceRowContent(
        name = requireNotNull(line.name),
        tick = coin?.tick ?: TokenGlyph.letter(line.name),
        tickerColor = coin?.tickerColor,
        iconHash = coin?.iconHash,
        images = images,
        pipColor = coin?.chainId?.let(::chainPipColor) ?: D5.Green,
        primary = primary,
        secondary = secondary,
        modifier = Modifier
            .then(clickModifier)
            .padding(vertical = 2.dp)
            .semantics(mergeDescendants = true) { contentDescription = label },
    )
}

@Composable
private fun ModeHeader(
    mode: Mode,
    total: String,
    strings: HeaderText,
    compact: Boolean,
    onMenu: (() -> Unit)?,
    onToggle: () -> Unit,
    modifier: Modifier = Modifier,
    notice: Pair<Glyph, String>? = null,
) {
    val listSize = if (compact) 13f else 15f
    val totalSize = if (mode == Mode.COIN) listSize * 0.7f else listSize
    Row(
        modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        // Coin mode has no room for full banners above the stage; the state shows as one
        // orange glyph beside the total, and every banner is still spoken in full.
        notice?.let { (glyph, spoken) ->
            Box(
                Modifier
                    .size(20.dp)
                    .background(D5.BannerBackground, CircleShape)
                    .semantics { contentDescription = spoken },
                contentAlignment = Alignment.Center,
            ) { GlyphIcon(glyph, D5.Orange, 11.dp) }
        }
        BoxWithConstraints(Modifier.weight(1f)) {
            // The total shrinks to the room beside the controls, so a large balance on the
            // small face or at a large font scale never runs under the gear or the pill.
            val measurer = rememberTextMeasurer()
            val room = constraints.maxWidth
            fun fit(text: String, size: Float, weight: FontWeight): Float {
                var fitted = size
                while (fitted > size * 0.55f &&
                    measurer.measure(text, d5Style(fitted.sp, weight), maxLines = 1, softWrap = false)
                        .size.width > room
                ) {
                    fitted -= 0.5f
                }
                return fitted
            }
            val labelSize = remember(strings.walletTotal, room) { fit(strings.walletTotal, 9f, FontWeight.Medium) }
            val totalFitted = remember(total, totalSize, room) { fit(total, totalSize, FontWeight.Bold) }
            Column {
                Text(
                    strings.walletTotal,
                    style = d5Style(labelSize.sp, FontWeight.Medium, D5.Secondary),
                    maxLines = 1,
                    softWrap = false,
                )
                Text(total, style = d5Style(totalFitted.sp, FontWeight.Bold), maxLines = 1, softWrap = false)
            }
        }
        if (mode == Mode.LIST && onMenu != null) {
            Box(
                Modifier
                    .size(26.dp)
                    .clip(CircleShape)
                    .clickable(onClick = onMenu)
                    .semantics { contentDescription = strings.menu },
                contentAlignment = Alignment.Center,
            ) { GlyphIcon(Glyph.GEAR, D5.Secondary, 17.dp) }
        }
        val toList = mode == Mode.COIN
        Row(
            Modifier
                .clip(RoundedCornerShape(50))
                .background(D5.ModePill)
                .clickable(onClick = onToggle)
                .semantics(mergeDescendants = true) {
                    contentDescription = if (toList) strings.showList else strings.showCoins
                }
                .padding(horizontal = if (compact) 7.dp else 8.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            GlyphIcon(if (toList) Glyph.LIST else Glyph.GRID, D5.Primary, 10.dp)
            Text(
                if (toList) strings.list else strings.coins,
                style = d5Style((if (compact) 9.5f else 10f).sp, FontWeight.Bold),
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun CoinMode(
    face: Face,
    rows: List<IndexedValue<BalanceLine>>,
    coins: List<BalanceCoin?>,
    images: DecodedCoinImageCache,
    selected: Int,
    onSelect: (Int) -> Unit,
    banners: List<String>,
    bannerKeys: List<String>,
    total: String,
    strings: HeaderText,
    positionFormat: String,
    onToggle: () -> Unit,
    onLineClick: ((Int) -> Unit)?,
    text: @Composable (String) -> String,
) {
    val focus = remember { FocusRequester() }
    val haptics = LocalHapticFeedback.current
    val context = LocalContext.current
    val density = LocalDensity.current
    // One unit of crown or bezel scroll moves one coin, whatever the device's scroll factor.
    val stepPixels = remember(context, density) {
        android.view.ViewConfiguration.get(context).scaledVerticalScrollFactor
            .takeIf { it > 0f } ?: with(density) { BalancesModeRules.ROTARY_STEP_DP.dp.toPx() }
    }
    var accumulated by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    val row = rows.getOrNull(selected)
    val coin = row?.let { coins.getOrNull(it.index) }
    val compact = face.width < 210
    val visible = BalancesModeRules.stripWindow(selected, rows.size, BalancesModeRules.STRIP_WIDTH)
    val selectedSlot = visible.indexOf(selected).coerceAtLeast(0)

    val top = headerTop(face, withTime = false)
    val headerHeight = 26f
    val stageTop = top + headerHeight + 2f
    val textBottom = if (face.round) {
        BalancesModeRules.arcTextBottom(visible.size, selectedSlot, face.diameter.toDouble(), COIN_TEXT_HALF_WIDTH).toFloat() - 4f
    } else {
        BalancesModeRules.stripFrame(face.height.toDouble())[0].toFloat()
    }
    val art = BalancesModeRules.coinArtDiameter(face.width.toDouble(), stageTop.toDouble(), textBottom.toDouble()).toFloat()

    Box(
        Modifier
            .fillMaxSize()
            .onRotaryScrollEvent { event ->
                val result = BalancesModeRules.rotarySteps(
                    accumulated.toDouble(),
                    event.verticalScrollPixels.toDouble(),
                    stepPixels.toDouble(),
                )
                accumulated = result[1].toFloat()
                val steps = result[0].toInt()
                if (steps != 0) {
                    val next = BalancesModeRules.step(selected, rows.size, steps * BalancesModeRules.CROWN_STEP)
                    if (next != selected) {
                        onSelect(next)
                        haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                    } else {
                        accumulated = 0f
                    }
                }
                true
            }
            .focusRequester(focus)
            .focusable(),
    ) {
        coin?.let { CoinGlow(it.tickerColor) }
        Column(Modifier.fillMaxSize()) {
            Spacer(Modifier.height(top.dp))
            ModeHeader(
                mode = Mode.COIN,
                total = total,
                strings = strings,
                compact = compact,
                onMenu = null,
                onToggle = onToggle,
                modifier = Modifier.heightIn(min = headerHeight.dp).padding(horizontal = face.insetAt(top + 6f).dp),
                notice = bannerKeys.firstOrNull()?.let { bannerGlyph(it) to banners.joinToString(". ") },
            )
        }
        if (row != null) {
            val name = requireNotNull(row.value.name)
            val amount = row.value.primary?.let { resolved(it, text) }.orEmpty()
            val position = String.format(positionFormat, selected + 1, maxOf(rows.size, 1))
            Column(
                Modifier
                    .fillMaxWidth()
                    .offset(y = stageTop.dp)
                    .padding(horizontal = 20.dp)
                    .let { base -> onLineClick?.let { click -> base.clickable { click(row.index) } } ?: base }
                    .semantics(mergeDescendants = true) { contentDescription = name },
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                CoinArtwork(coin?.tick ?: name, coin?.tickerColor, coin?.iconHash, images, art.dp)
                Text(name, style = d5Style((if (compact) 15f else 17f).sp, FontWeight.Bold), maxLines = 1, textAlign = TextAlign.Center)
                Text(
                    amount,
                    style = d5Style((if (compact) 19f else 22f).sp, FontWeight.ExtraBold),
                    maxLines = 1,
                    textAlign = TextAlign.Center,
                )
                Text(
                    listOfNotNull(position, coin?.changeText).joinToString("  •  "),
                    style = d5Style(9.sp, FontWeight.SemiBold, D5.Tertiary),
                    maxLines = 1,
                    textAlign = TextAlign.Center,
                )
            }
        }
        if (face.round) {
            ArcStrip(face, rows, coins, images, visible, selected, onSelect)
        } else {
            StraightStrip(face, rows, coins, images, visible, selected, selectedSlot, onSelect)
        }
    }
}

private const val COIN_TEXT_HALF_WIDTH = 40.0

@Composable
private fun ArcStrip(
    face: Face,
    rows: List<IndexedValue<BalanceLine>>,
    coins: List<BalanceCoin?>,
    images: DecodedCoinImageCache,
    visible: List<Int>,
    selected: Int,
    onSelect: (Int) -> Unit,
) {
    if (visible.isEmpty()) return
    val diameter = face.diameter.toDouble()
    val radius = BalancesModeRules.arcRadius(diameter).toFloat()
    val spread = Math.toDegrees((visible.size - 1) / 2.0 * BalancesModeRules.ARC_PITCH / radius).toFloat() + 14f
    Canvas(Modifier.fillMaxSize()) {
        val r = radius.dp.toPx()
        val c = Offset(size.width / 2, size.height / 2)
        drawArc(
            D5.StripBand,
            startAngle = 90f - spread,
            sweepAngle = 2 * spread,
            useCenter = false,
            topLeft = Offset(c.x - r, c.y - r),
            size = Size(2 * r, 2 * r),
            style = Stroke(BalancesModeRules.STRIP_HEIGHT.dp.toPx(), cap = StrokeCap.Butt),
        )
    }
    visible.forEachIndexed { slot, index ->
        val point = BalancesModeRules.arcSlotCenter(slot, visible.size, diameter)
        StripChip(rows, coins, images, index, index == selected, point[0].toFloat(), point[1].toFloat(), onSelect)
    }
}

@Composable
private fun StraightStrip(
    face: Face,
    rows: List<IndexedValue<BalanceLine>>,
    coins: List<BalanceCoin?>,
    images: DecodedCoinImageCache,
    visible: List<Int>,
    selected: Int,
    selectedSlot: Int,
    onSelect: (Int) -> Unit,
) {
    val frame = BalancesModeRules.stripFrame(face.height.toDouble())
    val inset = BalancesModeRules.STRIP_EDGE_INSET
    Box(
        Modifier
            .offset(y = frame[0].toFloat().dp)
            .fillMaxWidth()
            .height((face.height - frame[0].toFloat()).dp)
            .background(D5.StripBand),
    )
    visible.forEachIndexed { slot, index ->
        val x = inset + BalancesModeRules.stripSlotX(
            slot, selectedSlot, visible.size,
            BalancesModeRules.SLOT_WIDTH, BalancesModeRules.SLOT_SPACING,
            maxOf(face.width - 2 * inset, 0.0),
        )
        StripChip(
            rows,
            coins,
            images,
            index,
            index == selected,
            x.toFloat(),
            ((frame[0] + frame[1]) / 2).toFloat(),
            onSelect,
        )
    }
}

@Composable
private fun StripChip(
    rows: List<IndexedValue<BalanceLine>>,
    coins: List<BalanceCoin?>,
    images: DecodedCoinImageCache,
    index: Int,
    isSelected: Boolean,
    centerX: Float,
    centerY: Float,
    onSelect: (Int) -> Unit,
) {
    val row = rows[index]
    val coin = coins.getOrNull(row.index)
    val slot = BalancesModeRules.SLOT_WIDTH.toFloat()
    val diameter = if (isSelected) BalancesModeRules.SELECTED_CHIP_DIAMETER else BalancesModeRules.CHIP_DIAMETER
    Box(
        Modifier
            .offset(x = (centerX - slot / 2).dp, y = (centerY - slot / 2).dp)
            .size(slot.dp)
            .clip(CircleShape)
            .clickable { onSelect(index) }
            .semantics {
                contentDescription = row.value.name.orEmpty()
                this.selected = isSelected
            },
        contentAlignment = Alignment.Center,
    ) {
        CoinArtwork(
            coin?.tick ?: row.value.name.orEmpty(),
            coin?.tickerColor,
            coin?.iconHash,
            images,
            diameter.dp,
        )
        if (isSelected) {
            Canvas(Modifier.size((diameter + 8).dp)) {
                drawCircle(Color.White, radius = size.minDimension / 2 - 1.dp.toPx(), style = Stroke(2.dp.toPx()))
            }
        }
    }
}

@Composable
private fun resolved(value: BalanceText, text: @Composable (String) -> String): String =
    value.text ?: text(requireNotNull(value.key))

@Composable
internal fun balancesText(key: String): String = stringResource(
    when (key) {
        "state.amountHidden" -> R.string.state_amount_hidden
        "state.balanceUnavailable" -> R.string.state_balance_unavailable
        "state.hidden" -> R.string.state_hidden
        "state.loading" -> R.string.state_loading
        "state.locked" -> R.string.state_locked
        "state.unreachable" -> R.string.state_unreachable
        "state.stale24h" -> R.string.state_stale24h
        "state.moreOnPhone" -> R.string.state_more_on_phone
        "state.watchDisabled" -> R.string.state_watch_disabled
        "w1.coinPosition" -> R.string.w1_coin_position
        "w1.coins" -> R.string.w1_coins
        "w1.empty" -> R.string.w1_empty
        "w1.list" -> R.string.w1_list
        "w1.menu" -> R.string.w1_menu
        "w1.showCoins" -> R.string.w1_show_coins
        "w1.showList" -> R.string.w1_show_list
        "w1.title" -> R.string.w1_title
        "w1.walletTotal" -> R.string.w1_wallet_total
        else -> error("Unknown balances text: $key")
    },
)
