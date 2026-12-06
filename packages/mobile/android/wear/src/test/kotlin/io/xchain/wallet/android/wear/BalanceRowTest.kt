// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import android.graphics.Bitmap
import android.graphics.Color
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.DpRect
import io.xchain.wallet.android.wear.ui.BalanceRow
import io.xchain.wallet.android.wear.ui.BalanceRowRules
import io.xchain.wallet.android.wear.ui.COIN_GLYPH_TAG
import io.xchain.wallet.android.wear.ui.COIN_IMAGE_TAG
import java.io.ByteArrayOutputStream
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class BalanceRowTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    private lateinit var activity: ComponentActivity

    @Before
    fun setUp() {
        activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
    }

    @Test
    @Config(qualifiers = "w192dp-h192dp-round-watch-xhdpi")
    fun smallRoundRendersCoinAmountAndStacksName() = assertRow(fiatMode = false, noPrice = false, stacked = true)

    @Test
    @Config(qualifiers = "w192dp-h192dp-round-watch-xhdpi")
    fun smallRoundRendersFiatAmountAndStacksName() = assertRow(fiatMode = true, noPrice = true, stacked = true)

    @Test
    @Config(qualifiers = "w227dp-h227dp-round-watch-xhdpi")
    fun largeRoundRendersCoinAmountBesideName() = assertRow(fiatMode = false, noPrice = false, stacked = false)

    @Test
    @Config(qualifiers = "w227dp-h227dp-round-watch-xhdpi")
    fun largeRoundRendersFiatAmountBesideName() = assertRow(fiatMode = true, noPrice = true, stacked = false)

    @Test
    fun usesDecodedImageForStoredIconHash() {
        setIconContent("bitcoin-icon") { png() }

        compose.waitUntil(5_000) {
            compose.onAllNodesWithTag(COIN_IMAGE_TAG, useUnmergedTree = true)
                .fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithTag(COIN_IMAGE_TAG, useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag(COIN_GLYPH_TAG, useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun emptyIconHashUsesGlyphWithoutReadingImageStore() {
        val reads = AtomicInteger()
        setIconContent("") {
            reads.incrementAndGet()
            png()
        }

        compose.onNodeWithTag(COIN_GLYPH_TAG, useUnmergedTree = true).assertIsDisplayed()
        compose.runOnIdle { assertEquals(0, reads.get()) }
    }

    @Test
    fun missingStoredImageUsesGlyph() {
        val reads = AtomicInteger()
        setIconContent("missing-icon") {
            reads.incrementAndGet()
            null
        }

        compose.waitUntil(5_000) { reads.get() == 1 }
        compose.onNodeWithTag(COIN_GLYPH_TAG, useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag(COIN_IMAGE_TAG, useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun undecodableStoredImageUsesGlyph() {
        val reads = AtomicInteger()
        setIconContent("broken-icon") {
            reads.incrementAndGet()
            byteArrayOf(0x01, 0x02, 0x03)
        }

        compose.waitUntil(5_000) { reads.get() == 1 }
        compose.onNodeWithTag(COIN_GLYPH_TAG, useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag(COIN_IMAGE_TAG, useUnmergedTree = true).assertDoesNotExist()
    }

    private fun assertRow(fiatMode: Boolean, noPrice: Boolean, stacked: Boolean) {
        val name = "Bitcoin"
        val amount = "0.5 BTC"
        val fiat = if (noPrice) "No price yet" else "\$32,000.00"
        val primary = BalanceRowRules.amountPrimary(fiatMode, amount, fiat)
        val secondary = BalanceRowRules.amountSecondary(fiatMode, amount, noPrice)
        activity.setContent {
            BalanceRow(name, "BTC", "#F7931A", amount, fiat, fiatMode, noPrice)
        }

        val nameBounds = bounds(name)
        val primaryBounds = bounds(primary)
        val secondaryBounds = secondary?.let(::bounds)
        if (secondary == null) {
            compose.onAllNodesWithText(fiat).assertCountEquals(0)
        }
        if (stacked) {
            assertTrue(nameBounds.bottom <= primaryBounds.top)
        } else {
            // Design 5 sets the ticker under the name; the amount centres on that pair.
            val tickBounds = bounds("BTC")
            assertTrue(nameBounds.bottom <= tickBounds.top)
            val identityCenter = (nameBounds.top.value + tickBounds.bottom.value) / 2f
            assertEquals(identityCenter, cellCenterY(primaryBounds, secondaryBounds), 1f)
        }
    }

    private fun setIconContent(iconHash: String, image: (String) -> ByteArray?) {
        activity.setContent {
            BalanceRow(
                name = "Bitcoin",
                tick = "BTC",
                tickerColor = "#F7931A",
                amountText = "0.5 BTC",
                fiatText = "\$32,000.00",
                fiatMode = false,
                noPrice = false,
                iconHash = iconHash,
                image = image,
            )
        }
    }

    private fun png(): ByteArray = ByteArrayOutputStream().use { output ->
        val bitmap = Bitmap.createBitmap(2, 2, Bitmap.Config.ARGB_8888)
        bitmap.eraseColor(Color.rgb(247, 147, 26))
        check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, output))
        output.toByteArray()
    }

    private fun bounds(text: String): DpRect = compose.onNodeWithText(text)
        .assertIsDisplayed()
        .getUnclippedBoundsInRoot()

    private fun cellCenterY(primary: DpRect, secondary: DpRect?): Float = secondary?.let {
        (minOf(primary.top, it.top).value + maxOf(primary.bottom, it.bottom).value) / 2f
    } ?: centerY(primary)

    private fun centerY(bounds: DpRect): Float = (bounds.top.value + bounds.bottom.value) / 2f
}
