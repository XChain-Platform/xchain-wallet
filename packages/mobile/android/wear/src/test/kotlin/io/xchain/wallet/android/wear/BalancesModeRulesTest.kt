// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import io.xchain.wallet.android.wear.ui.BalancesModeRules
import io.xchain.wallet.android.wear.ui.ReceivePages
import kotlin.math.hypot
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Layout 4 rules: coin stepping, keep-place, the last coin, and round-face geometry. */
class BalancesModeRulesTest {
    private val faces = listOf(192.0, 227.0)

    @Test
    fun stepMovesOneCoinAndStopsAtEitherEnd() {
        assertEquals(4, BalancesModeRules.step(3, 50, BalancesModeRules.CROWN_STEP))
        assertEquals(2, BalancesModeRules.step(3, 50, -BalancesModeRules.CROWN_STEP))
        assertEquals(0, BalancesModeRules.step(0, 50, -1))
        assertEquals(49, BalancesModeRules.step(49, 50, 1))
        assertEquals(0, BalancesModeRules.step(5, 0, 1))
    }

    @Test
    fun everyCoinIsReachableByCrownStepsIncludingTheLast() {
        val count = 50
        var index = 0
        val seen = mutableListOf(index)
        repeat(count + 5) {
            index = BalancesModeRules.step(index, count, BalancesModeRules.CROWN_STEP)
            if (seen.last() != index) seen += index
        }
        assertEquals((0 until count).toList(), seen)
        assertEquals(listOf(45, 46, 47, 48, 49), BalancesModeRules.stripWindow(49, count, BalancesModeRules.STRIP_WIDTH))
    }

    @Test
    fun stripWindowFollowsTheSelectedCoin() {
        assertEquals(listOf(0, 1, 2, 3, 4), BalancesModeRules.stripWindow(0, 50, 5))
        assertEquals(listOf(8, 9, 10, 11, 12), BalancesModeRules.stripWindow(10, 50, 5))
        assertEquals(listOf(0, 1, 2), BalancesModeRules.stripWindow(2, 3, 5))
        assertEquals(emptyList<Int>(), BalancesModeRules.stripWindow(0, 0, 5))
        (0 until 50).forEach { index ->
            assertTrue(index in BalancesModeRules.stripWindow(index, 50, 5))
        }
    }

    @Test
    fun returningToTheListKeepsTheCoinsPlace() {
        (0 until 50).forEach { coin ->
            assertEquals(coin, BalancesModeRules.coinIndex(BalancesModeRules.listPosition(coin), 50))
        }
        assertEquals(0, BalancesModeRules.coinIndex(null, 50))
        assertEquals(49, BalancesModeRules.coinIndex(70, 50))
        assertEquals(0, BalancesModeRules.coinIndex(-3, 50))
    }

    @Test
    fun rotaryScrollBecomesWholeCoinSteps() {
        assertArrayEquals(doubleArrayOf(1.0, 0.0), BalancesModeRules.rotarySteps(0.0, 64.0, 64.0), 1e-9)
        assertArrayEquals(doubleArrayOf(-2.0, -2.0), BalancesModeRules.rotarySteps(0.0, -130.0, 64.0), 1e-9)
        assertArrayEquals(doubleArrayOf(0.0, 60.0), BalancesModeRules.rotarySteps(30.0, 30.0, 64.0), 1e-9)
        assertArrayEquals(doubleArrayOf(1.0, 4.0), BalancesModeRules.rotarySteps(60.0, 8.0, 64.0), 1e-9)
        assertArrayEquals(doubleArrayOf(0.0, 0.0), BalancesModeRules.rotarySteps(10.0, 10.0, 0.0), 1e-9)
    }

    @Test
    fun arcStripChipsStayInsideBothRoundFaces() {
        faces.forEach { diameter ->
            val centre = diameter / 2
            (1..BalancesModeRules.STRIP_WIDTH).forEach { visible ->
                (0 until visible).forEach { slot ->
                    val point = BalancesModeRules.arcSlotCenter(slot, visible, diameter)
                    val reach = hypot(point[0] - centre, point[1] - centre) + BalancesModeRules.chipRadius(true)
                    assertTrue(
                        "slot $slot of $visible on $diameter reaches $reach",
                        reach <= centre - BalancesModeRules.ROUND_EDGE_MARGIN + 1e-9,
                    )
                    assertTrue("slot sits in the lower half", point[1] > centre)
                }
            }
        }
    }

    @Test
    fun arcChipsDoNotOverlapEachOther() {
        faces.forEach { diameter ->
            val visible = BalancesModeRules.STRIP_WIDTH
            (0 until visible - 1).forEach { slot ->
                val a = BalancesModeRules.arcSlotCenter(slot, visible, diameter)
                val b = BalancesModeRules.arcSlotCenter(slot + 1, visible, diameter)
                val gap = hypot(a[0] - b[0], a[1] - b[1]) -
                    BalancesModeRules.chipRadius(true) - BalancesModeRules.chipRadius(false)
                assertTrue("chips $slot and ${slot + 1} overlap on $diameter by $gap", gap >= 0)
            }
        }
    }

    @Test
    fun coinTextEndsAboveTheChipsBelowIt() {
        faces.forEach { diameter ->
            val visible = BalancesModeRules.STRIP_WIDTH
            (0 until visible).forEach { selected ->
                val bottom = BalancesModeRules.arcTextBottom(visible, selected, diameter, 40.0)
                (0 until visible).forEach { slot ->
                    val point = BalancesModeRules.arcSlotCenter(slot, visible, diameter)
                    val radius = BalancesModeRules.chipRadius(slot == selected)
                    if (kotlin.math.abs(point[0] - diameter / 2) - radius < 40.0) {
                        assertTrue(bottom <= point[1] - radius + 1e-9)
                    }
                }
            }
        }
    }

    @Test
    fun coinArtShrinksToFitButNeverBelowTheMinimum() {
        assertEquals(88.0, BalancesModeRules.coinArtDiameter(227.0, 20.0, 400.0), 1e-9)
        assertEquals(76.0, BalancesModeRules.coinArtDiameter(192.0, 20.0, 400.0), 1e-9)
        assertEquals(50.0, BalancesModeRules.coinArtDiameter(227.0, 20.0, 138.0), 1e-9)
        assertEquals(40.0, BalancesModeRules.coinArtDiameter(227.0, 20.0, 60.0), 1e-9)
    }

    @Test
    fun lastListRowCanScrollFullyInsideTheFace() {
        faces.forEach { diameter ->
            val rowWidth = diameter * 0.85 - 16
            val padding = BalancesModeRules.listBottomPadding(diameter, rowWidth)
            val half = BalancesModeRules.chordHalfWidth(diameter, diameter - padding)
            assertTrue("row corners leave the face on $diameter", half >= rowWidth / 2 - 1e-6)
            assertTrue(padding > 0 && padding < diameter / 2)
        }
    }

    @Test
    fun roundQrStaysInsideTheFace() {
        faces.forEach { diameter ->
            val top = diameter * ReceivePages.LABEL_TOP_FRACTION + ReceivePages.COIN_LABEL_HEIGHT +
                ReceivePages.CONTENT_SPACING
            val side = ReceivePages.roundQrSide(diameter, top)
            val centre = diameter / 2
            assertTrue("QR too small on $diameter: $side", side > diameter * 0.5)
            listOf(top, top + side).forEach { y ->
                val reach = hypot(side / 2, y - centre)
                assertTrue("QR corner at $y leaves $diameter face", reach <= centre + 1e-6)
            }
        }
    }
}
