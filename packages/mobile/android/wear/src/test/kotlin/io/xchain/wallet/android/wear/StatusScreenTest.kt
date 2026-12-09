// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import io.xchain.wallet.android.wear.ui.StatusRows
import io.xchain.wallet.android.wear.ui.StatusScreen
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The About screen, which replaced Status in the menu. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w227dp-h227dp-round-watch-xhdpi")
class StatusScreenTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    private lateinit var activity: ComponentActivity

    @Before
    fun setUp() {
        activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
    }

    @Test
    fun aboutShowsAppWalletNetworkAndTogglesHideAmounts() {
        var hideAmounts = false
        activity.setContent {
            StatusScreen(
                reachable = true,
                hideAmounts = false,
                appVersion = "1.2.3",
                walletName = "Daily wallet",
                networkName = "Mainnet",
                onHideAmountsChange = { hideAmounts = it },
                text = ::text,
            )
        }

        compose.onNodeWithText("XChain Wallet").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Version 1.2.3").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Daily wallet").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Mainnet").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Connected").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Hide amounts").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(true, hideAmounts) }
    }

    @Test
    fun aboutShowsPhoneNotConnected() {
        activity.setContent {
            StatusScreen(
                reachable = false,
                hideAmounts = true,
                appVersion = "2.0",
                walletName = "Daily wallet",
                networkName = "Testnet",
                onHideAmountsChange = {},
                text = ::text,
            )
        }

        compose.onNodeWithText("Not connected").performScrollTo().assertIsDisplayed()
    }

    @Test
    fun aboutRulesNameThePhoneRowAndNetwork() {
        assertEquals(listOf(StatusRows.Row("about.phone", "about.connected")), StatusRows.rows(true))
        assertEquals(listOf(StatusRows.Row("about.phone", "about.notConnected")), StatusRows.rows(false))
        assertEquals("Mainnet", StatusRows.networkName("mainnet"))
        assertEquals("-", StatusRows.networkName(null))
        assertEquals("w1.about", StatusRows.TITLE_KEY)
    }

    @Composable
    private fun text(key: String): String = mapOf(
        "about.appName" to "XChain Wallet",
        "about.phone" to "Phone",
        "about.connected" to "Connected",
        "about.notConnected" to "Not connected",
        "state.hideAmounts" to "Hide amounts",
        "state.version" to "Version",
    ).getValue(key)
}
