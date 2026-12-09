// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import io.xchain.wallet.android.wear.data.WatchDisplayRules.UnitsMode
import io.xchain.wallet.android.wear.ui.AmountsChoiceRules
import io.xchain.wallet.android.wear.ui.AmountsChoiceScreen
import io.xchain.wallet.android.wear.ui.WatchMenuRows
import io.xchain.wallet.android.wear.ui.WatchMenuScreen
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w227dp-h227dp-round-watch-xhdpi")
class WatchMenuScreenTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    private lateinit var activity: ComponentActivity

    @Before
    fun setUp() {
        activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
    }

    @Test
    fun routesEveryRowAndShowsCounts() {
        val taps = mutableListOf<String>()
        activity.setContent {
            screen(
                onReceive = { taps += "receive" },
                onAlerts = { taps += "alerts" },
                onRequests = { taps += "requests" },
                onAmounts = { taps += "amounts" },
                onAbout = { taps += "about" },
            )
        }

        scrollTo("Daily wallet")
        listOf("Requests", "Receive", "Alerts", "Amounts", "About").forEach { label ->
            scrollTo(label).performClick()
        }
        scrollTo("2")
        scrollTo("1")

        compose.runOnIdle {
            assertEquals(listOf("requests", "receive", "alerts", "amounts", "about"), taps)
        }
    }

    @Test
    fun menuOffersAboutInPlaceOfStatus() {
        activity.setContent { screen() }

        scrollTo("About")
        compose.onNodeWithText("Status").assertDoesNotExist()
        assertEquals(
            listOf("w1.requests", "w1.receive", "w3.title", "w1.amounts", "w1.about"),
            WatchMenuRows.keys(1),
        )
        assertFalse(WatchMenuRows.keys(0).contains("w1.requests"))
        assertFalse(WatchMenuRows.keys(1).any { it.contains("status") })
    }

    @Test
    fun amountsRowNamesTheChoiceAsFiatNeverUsd() {
        activity.setContent { screen(mode = UnitsMode.FIAT) }

        scrollTo("Fiat")
        compose.onNodeWithText("USD").assertDoesNotExist()
        assertEquals("w1.fiat", WatchMenuRows.amountsDetailKey(UnitsMode.FIAT))
        assertEquals("w1.units", WatchMenuRows.amountsDetailKey(UnitsMode.UNITS))
    }

    @Test
    fun hidesRequestsWithoutWaitingWork() {
        activity.setContent { screen(waiting = 0) }

        compose.onNodeWithText("Requests").assertDoesNotExist()
    }

    @Test
    fun amountsPageOffersFiatAndUnitsAndSelectsUnits() {
        val modes = mutableListOf<UnitsMode>()
        activity.setContent {
            AmountsChoiceScreen(UnitsMode.FIAT, isTestNetwork = false, onModeChange = modes::add, text = ::text)
        }

        scrollTo("Show amounts in")
        scrollTo("Fiat").assertIsSelected()
        scrollTo("Units").assertIsNotSelected().performClick()
        compose.onNodeWithText("USD").assertDoesNotExist()

        compose.runOnIdle { assertEquals(listOf(UnitsMode.UNITS), modes) }
    }

    @Test
    fun amountsPageClosesFiatOnTestNetworks() {
        val modes = mutableListOf<UnitsMode>()
        activity.setContent {
            AmountsChoiceScreen(UnitsMode.UNITS, isTestNetwork = true, onModeChange = modes::add, text = ::text)
        }

        scrollTo("Fiat").assertIsNotEnabled()
        scrollTo("No fiat price on test networks")
        scrollTo("Units").assertIsSelected()
        compose.runOnIdle { assertEquals(emptyList<UnitsMode>(), modes) }
    }

    @Test
    fun amountsChoiceRulesStoreOnlyRealChanges() {
        assertEquals(UnitsMode.UNITS, AmountsChoiceRules.select(UnitsMode.FIAT, UnitsMode.UNITS, false))
        assertEquals(UnitsMode.FIAT, AmountsChoiceRules.select(UnitsMode.UNITS, UnitsMode.FIAT, false))
        assertNull(AmountsChoiceRules.select(UnitsMode.FIAT, UnitsMode.FIAT, false))
        assertNull(AmountsChoiceRules.select(UnitsMode.UNITS, UnitsMode.FIAT, true))
        assertTrue(AmountsChoiceRules.canSelect(UnitsMode.UNITS, true))
        assertFalse(AmountsChoiceRules.canSelect(UnitsMode.FIAT, true))
    }

    private fun scrollTo(label: String) = compose.onNode(hasScrollToNodeAction())
        .performScrollToNode(hasText(label))
        .let { compose.onNodeWithText(label).assertIsDisplayed() }

    @Composable
    private fun screen(
        mode: UnitsMode = UnitsMode.FIAT,
        waiting: Int = 1,
        onReceive: () -> Unit = {},
        onAlerts: () -> Unit = {},
        onRequests: () -> Unit = {},
        onAmounts: () -> Unit = {},
        onAbout: () -> Unit = {},
    ) = WatchMenuScreen(
        mode = mode,
        unread = 2,
        waiting = waiting,
        walletName = "Daily wallet",
        onReceive = onReceive,
        onAlerts = onAlerts,
        onRequests = onRequests,
        onAmounts = onAmounts,
        onAbout = onAbout,
        text = ::text,
    )

    @Composable
    private fun text(key: String): String = mapOf(
        "w1.about" to "About",
        "w1.amounts" to "Amounts",
        "w1.fiat" to "Fiat",
        "w1.menu" to "Menu",
        "w1.noFiatTestNetworks" to "No fiat price on test networks",
        "w1.receive" to "Receive",
        "w1.requests" to "Requests",
        "w1.showAmountsIn" to "Show amounts in",
        "w1.units" to "Units",
        "w3.title" to "Alerts",
    ).getValue(key)
}
