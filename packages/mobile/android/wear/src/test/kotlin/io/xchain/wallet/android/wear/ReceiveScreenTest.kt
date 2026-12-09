// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.onNodeWithContentDescription
import io.xchain.wallet.android.wear.data.SnapshotQr
import io.xchain.wallet.android.wear.data.SnapshotReceive
import io.xchain.wallet.android.wear.ui.ReceiveScreen
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ReceiveScreenTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    private lateinit var activity: ComponentActivity

    @Before
    fun setUp() {
        activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
    }

    @Test
    fun pagesThroughChainsWithAddresses() {
        activity.setContent {
            ReceiveScreen(
                listOf(receive("Bitcoin", "bc1q abcd"), receive("Ethereum", "0x12 3456")),
                emptyText = "Open the phone once",
            )
        }

        // The first screen is the coin name over a full QR that speaks its address, as on the
        // Apple Watch; the printed address sits just below the fold.
        compose.onNodeWithText("Bitcoin").assertIsDisplayed()
        compose.onNodeWithContentDescription("bc1q abcd").assertIsDisplayed()
        scrollTo(hasText("bc1q abcd"))
        compose.onNodeWithText("bc1q abcd").assertIsDisplayed()
        scrollTo(hasText("Ethereum"))
        compose.onNodeWithText("Ethereum").assertIsDisplayed()
        scrollTo(hasContentDescription("0x12 3456"))
        compose.onNodeWithContentDescription("0x12 3456").assertIsDisplayed()
        scrollTo(hasText("0x12 3456"))
        compose.onNodeWithText("0x12 3456").assertIsDisplayed()
    }

    @Test
    fun omitsMissingAddressesAndShowsTheEmptyPrompt() {
        activity.setContent {
            ReceiveScreen(listOf(receive("Bitcoin", "")), emptyText = "Open the phone once")
        }

        compose.onNodeWithText("Open the phone once").assertIsDisplayed()
    }

    private fun scrollTo(matcher: SemanticsMatcher) {
        compose.onNode(hasScrollToNodeAction()).performScrollToNode(matcher)
        compose.waitForIdle()
    }

    private fun receive(label: String, address: String) = SnapshotReceive(
        chainId = label.lowercase(),
        label = label,
        address = address,
        qr = SnapshotQr(size = 1, bits = "gA=="),
    )
}
