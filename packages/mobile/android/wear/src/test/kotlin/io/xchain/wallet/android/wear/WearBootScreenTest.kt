// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.wear.compose.material3.Text
import io.xchain.wallet.android.wear.ui.BOOT_PROGRESS_TAG
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w227dp-h227dp-round-watch-xhdpi")
class WearBootScreenTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    @Test
    fun mainActivityContentShowsBootThenBalancesWithoutRestart() {
        compose.mainClock.autoAdvance = false
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
        activity.setContent {
            WearApp(showBootInitially = true) { Text("balances content") }
        }

        compose.onNodeWithContentDescription("Opening XChain Wallet").assertIsDisplayed()
        compose.onNodeWithTag(BOOT_PROGRESS_TAG).assertIsDisplayed()

        compose.mainClock.advanceTimeBy(BOOT_DURATION_MILLIS + 1)
        compose.mainClock.advanceTimeByFrame()
        compose.waitForIdle()

        compose.onNodeWithContentDescription("Opening XChain Wallet").assertDoesNotExist()
        compose.onNodeWithText("balances content").assertIsDisplayed()
    }

    @Test
    fun readyBalancesEndBootBeforeTimeout() {
        compose.mainClock.autoAdvance = false
        var balancesReady = false
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
        activity.setContent {
            WearApp(
                showBootInitially = true,
                balancesReady = { balancesReady },
            ) { Text("ready balances") }
        }

        compose.onNodeWithContentDescription("Opening XChain Wallet").assertIsDisplayed()
        balancesReady = true
        compose.mainClock.advanceTimeBy(BOOT_MINIMUM_MILLIS + 51L)
        compose.mainClock.advanceTimeByFrame()
        compose.waitForIdle()

        compose.onNodeWithContentDescription("Opening XChain Wallet").assertDoesNotExist()
        compose.onNodeWithText("ready balances").assertIsDisplayed()
    }

    @Test
    fun storedBalancesStillShowTheLogoForTheMinimum() {
        compose.mainClock.autoAdvance = false
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
        activity.setContent {
            WearApp(showBootInitially = true, balancesReady = { true }) { Text("stored balances") }
        }

        compose.mainClock.advanceTimeBy(BOOT_MINIMUM_MILLIS - 100L)
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Opening XChain Wallet").assertIsDisplayed()

        compose.mainClock.advanceTimeBy(200L)
        compose.mainClock.advanceTimeByFrame()
        compose.waitForIdle()
        compose.onNodeWithContentDescription("Opening XChain Wallet").assertDoesNotExist()
        compose.onNodeWithText("stored balances").assertIsDisplayed()
    }
}
