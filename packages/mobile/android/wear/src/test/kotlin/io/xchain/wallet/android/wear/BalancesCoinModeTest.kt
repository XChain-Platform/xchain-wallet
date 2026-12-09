// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import android.view.ViewConfiguration
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.isSelected
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.performRotaryScrollInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import io.xchain.wallet.android.wear.ui.BalanceLine
import io.xchain.wallet.android.wear.ui.BalanceText
import io.xchain.wallet.android.wear.ui.BalancesDisplay
import io.xchain.wallet.android.wear.ui.BalancesScreen
import kotlin.math.abs
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Layout 4 on the device: the crown steps coin to coin and the list keeps the coin's place. */
@OptIn(ExperimentalTestApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w227dp-h227dp-round-watch-xhdpi")
class BalancesCoinModeTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    private lateinit var activity: ComponentActivity
    private val count = 12

    @Before
    fun setUp() {
        activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
    }

    @Test
    fun crownStepsCoinToCoinAndTheStripFollows() {
        open()
        position("1 of $count")
        chip("Coin 1")

        crown(3)
        position("4 of $count")
        chip("Coin 4")

        crown(-1)
        position("3 of $count")
    }

    @Test
    fun theLastCoinIsReachableAndShownInTheStrip() {
        open()
        crown(count + 10)
        position("$count of $count")
        chip("Coin $count")

        crown(1)
        position("$count of $count")
    }

    @Test
    fun goingBackToTheListKeepsTheViewedCoinVisible() {
        open()
        crown(7)
        position("8 of $count")

        compose.onNodeWithContentDescription("Show the list").performClick()
        compose.onNodeWithText("Coin 8").assertIsDisplayed()
    }

    @Test
    fun crowningTheListAfterReturningOpensTheCoinNowInView() {
        open()
        crown(7)
        compose.onNodeWithContentDescription("Show the list").performClick()
        compose.waitForIdle()

        // Crown the list back to its top; Coins must follow the list, not the coin left earlier.
        crown(-40)
        compose.onNodeWithContentDescription("Show one coin at a time").performClick()
        compose.waitForIdle()
        position("1 of $count")
    }

    @Test
    fun swipingTheListAfterReturningOpensTheCoinNowInView() {
        open()
        crown(7)
        compose.onNodeWithContentDescription("Show the list").performClick()
        compose.waitForIdle()

        repeat(4) { compose.onNode(hasScrollToNodeAction()).performTouchInput { swipeDown() } }
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Show one coin at a time").performClick()
        compose.waitForIdle()
        position("1 of $count")
    }

    @Test
    fun theLastCoinKeepsItsPlaceInTheList() {
        open()
        crown(count + 10)
        compose.onNodeWithContentDescription("Show the list").performClick()
        compose.onNodeWithText("Coin $count").assertIsDisplayed()
    }

    @Test
    fun switchingModesAfterListScrollUsesTheCenteredCoin() {
        activity.setContent { screen() }
        val unit = ViewConfiguration.get(activity).scaledVerticalScrollFactor

        compose.onRoot().performRotaryScrollInput { rotateToScrollVertically(unit) }
        compose.waitForIdle()
        val centered = centeredCoin()
        compose.onNodeWithContentDescription("Show one coin at a time").assertIsDisplayed().performClick()

        position("$centered of $count")
    }

    private fun open() {
        activity.setContent { screen() }
        compose.onNodeWithContentDescription("Show one coin at a time").performClick()
        compose.waitForIdle()
    }

    /** Turns the crown by whole coin steps; a positive count moves toward the last coin. */
    private fun crown(steps: Int) {
        val unit = ViewConfiguration.get(activity).scaledVerticalScrollFactor
        compose.onRoot().performRotaryScrollInput { rotateToScrollVertically(unit * steps) }
        compose.waitForIdle()
    }

    /** The selected strip chip carries the coin's name. */
    private fun chip(name: String) {
        compose.onNode(hasContentDescription(name) and isSelected()).assertExists()
    }

    private fun position(text: String) {
        compose.onNodeWithText(text, substring = true, useUnmergedTree = true).assertExists()
    }

    private fun centeredCoin(): Int {
        val middle = compose.onRoot().fetchSemanticsNode().boundsInRoot.center.y
        return (1..count).mapNotNull { coin ->
            compose.onAllNodes(androidx.compose.ui.test.hasText("Coin $coin"))
                .fetchSemanticsNodes()
                .firstOrNull()
                ?.let { coin to abs(it.boundsInRoot.center.y - middle) }
        }.minBy { it.second }.first
    }

    @Composable
    private fun screen() = BalancesScreen(
        display = BalancesDisplay(
            header = BalanceText(text = "\$1,200.00"),
            lines = (1..count).map { BalanceLine(name = "Coin $it", primary = BalanceText(text = "\$$it.00")) },
            banners = emptyList(),
            ageLine = null,
            requestKey = null,
        ),
        onMenu = {},
        text = ::text,
    )

    @Composable
    private fun text(key: String): String = mapOf(
        "state.amountHidden" to "Amount hidden",
        "w1.coinPosition" to "%1\$d of %2\$d",
        "w1.coins" to "Coins",
        "w1.list" to "List",
        "w1.menu" to "Menu",
        "w1.showCoins" to "Show one coin at a time",
        "w1.showList" to "Show the list",
        "w1.walletTotal" to "Wallet total",
    ).getValue(key)
}
