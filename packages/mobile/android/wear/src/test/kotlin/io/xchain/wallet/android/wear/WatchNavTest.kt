// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import io.xchain.wallet.android.wear.data.Snapshot
import io.xchain.wallet.android.wear.data.SnapshotStore
import io.xchain.wallet.android.wear.nav.BalancesDestination
import io.xchain.wallet.android.wear.nav.WatchNavActions
import io.xchain.wallet.android.wear.nav.WatchNavGraph
import io.xchain.wallet.android.wear.nav.WatchNavRoutes
import io.xchain.wallet.android.wear.nav.WatchScreenGraph
import io.xchain.wallet.android.wear.nav.WatchScreenGraph.Screen
import io.xchain.wallet.android.wear.nav.collectSnapshot
import io.xchain.wallet.android.wear.ui.BalancesPresenter
import java.io.File
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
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
@Config(sdk = [35], qualifiers = "w227dp-h227dp-round-watch-xhdpi")
class WatchNavTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    private lateinit var activity: ComponentActivity

    @Before
    fun setUp() {
        activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
    }

    @Test
    fun balanceRowDispatchesItsTokenId() {
        val snapshot = fixture("snapshot-capped.json")
        val opened = mutableListOf<String>()
        activity.setContent {
            MaterialTheme {
                BalancesDestination(
                    snapshot = snapshot,
                    display = BalancesPresenter.present(snapshot, now = snapshot.builtAt),
                    onToken = opened::add,
                    onMenu = {},
                    text = ::testText,
                )
            }
        }

        compose.onNodeWithText("Token 01").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(listOf("bitcoin-mainnet:T01"), opened) }
    }

    @Test
    fun collectedSnapshotRedrawsBalancesAfterSaveWithoutRecreatingContent() {
        val store = SnapshotStore(java.nio.file.Files.createTempDirectory("watch-nav-live-").toFile())
        assertTrue(store.save(resource("snapshot-empty.json").readBytes()))
        var compositions = 0
        activity.setContent {
            val snapshot = collectSnapshot(store)
            compositions++
            MaterialTheme {
                Text("Balance rows: ${snapshot?.rows?.size}")
            }
        }

        compose.onNodeWithText("Balance rows: 0").assertIsDisplayed()
        val beforeSave = compositions

        compose.runOnIdle { assertTrue(store.save(twoRowSnapshot())) }

        compose.onNodeWithText("Balance rows: 2").assertIsDisplayed()
        compose.runOnIdle { assertTrue(compositions > beforeSave) }
    }

    @Test
    fun navigationActionsProduceEveryPushAndPreserveDetailIds() {
        val routes = mutableListOf<String>()
        val actions = WatchNavActions(routes::add)

        actions.menu()
        actions.tokenDetail("bitcoin-mainnet:T01")
        actions.alerts()
        actions.alertDetail("request/42")
        actions.receive()
        actions.status()

        assertEquals("menu", routes[0])
        assertEquals("bitcoin-mainnet:T01", WatchNavRoutes.argument(routes[1], Screen.TOKEN_DETAIL))
        assertEquals(Screen.ALERTS.route(), routes[2])
        assertEquals("request/42", WatchNavRoutes.argument(routes[3], Screen.ALERT_DETAIL))
        assertEquals(Screen.RECEIVE.route(), routes[4])
        assertEquals(Screen.STATUS.route(), routes[5])
    }

    @Test
    fun swipeDismissableGraphHostsEveryPushDestination() {
        lateinit var actions: WatchNavActions
        activity.setContent {
            MaterialTheme {
                WatchNavGraph(
                    startDestination = Screen.BALANCES.route(),
                    balances = {
                        actions = it
                        Text("balances destination")
                    },
                    menu = { Text("menu destination") },
                    tokenDetail = { Text("token destination $it") },
                    alerts = { Text("alerts destination") },
                    alertDetail = { Text("alert destination $it") },
                    receive = { Text("receive destination") },
                    status = { Text("status destination") },
                    notSetUp = { Text("not set up destination") },
                )
            }
        }

        compose.onNodeWithText("balances destination").assertIsDisplayed()
        compose.runOnIdle { actions.menu() }
        compose.onNodeWithText("menu destination").assertIsDisplayed()
        compose.runOnIdle { actions.tokenDetail("bitcoin-mainnet:T01") }
        compose.onNodeWithText("token destination bitcoin-mainnet:T01").assertIsDisplayed()
        compose.runOnIdle { actions.alerts() }
        compose.onNodeWithText("alerts destination").assertIsDisplayed()
        compose.runOnIdle { actions.alertDetail("request/42") }
        compose.onNodeWithText("alert destination request/42").assertIsDisplayed()
        compose.runOnIdle { actions.receive() }
        compose.onNodeWithText("receive destination").assertIsDisplayed()
        compose.runOnIdle { actions.status() }
        compose.onNodeWithText("status destination").assertIsDisplayed()
    }

    @Test
    fun swipeDismissableGraphHostsNotSetUpRoot() {
        activity.setContent {
            MaterialTheme {
                WatchNavGraph(
                    startDestination = Screen.NOT_SET_UP.route(),
                    balances = {},
                    menu = {},
                    tokenDetail = {},
                    alerts = {},
                    alertDetail = {},
                    receive = {},
                    status = {},
                    notSetUp = { Text("not set up destination") },
                )
            }
        }

        compose.onNodeWithText("not set up destination").assertIsDisplayed()
    }

    @Test
    fun rootSelectionMatchesSnapshotAvailabilityAndSetting() {
        assertEquals(Screen.NOT_SET_UP, WatchScreenGraph.root(false, true))
        assertEquals(Screen.NOT_SET_UP, WatchScreenGraph.root(true, false))
        assertEquals(Screen.BALANCES, WatchScreenGraph.root(true, true))
    }

    @Test
    fun mainActivityHostsWatchNavInComposeContent() {
        val source = source(
            "packages/mobile/android/wear/src/main/kotlin/io/xchain/wallet/android/wear/MainActivity.kt",
        )

        assertTrue(source.contains("setContent"))
        assertTrue(source.contains("WatchNav()"))
    }

    @Test
    fun watchNavUsesSwipeDismissableHostForItsScreenGraph() {
        val source = source(
            "packages/mobile/android/wear/src/main/kotlin/io/xchain/wallet/android/wear/nav/WatchNav.kt",
        )

        assertTrue(source.contains("internal fun WatchNavGraph("))
        assertTrue(source.contains("SwipeDismissableNavHost("))
    }

    private fun fixture(name: String): Snapshot =
        Json.decodeFromString(resource(name).readText())

    private fun twoRowSnapshot(): ByteArray {
        val source = Json.parseToJsonElement(resource("snapshot-capped.json").readText()).jsonObject
        return JsonObject(
            source + ("rows" to JsonArray(source.getValue("rows").jsonArray.take(2))),
        ).toString().encodeToByteArray()
    }

    private fun resource(name: String): File =
        checkNotNull(javaClass.classLoader?.getResource(name)).toURI().let(::File)

    private fun source(path: String): String {
        var directory = File(checkNotNull(System.getProperty("user.dir")))
        while (true) {
            val candidate = directory.resolve(path)
            if (candidate.isFile) return candidate.readText()
            directory = directory.parentFile ?: error("Could not locate $path")
        }
    }

    @androidx.compose.runtime.Composable
    private fun testText(key: String): String = mapOf(
        "state.age" to "Updated just now",
        "state.ageAmber" to "Updated just now",
        "state.moreOnPhone" to "More on phone",
        "w1.menu" to "Menu",
        "state.amountHidden" to "Amount hidden",
        "state.locked" to "Locked on phone",
        "state.stale24h" to "Open XChain Wallet on your phone to refresh",
        "state.unreachable" to "Phone not in range",
        "w1.coinPosition" to "{n} of {total}",
        "w1.coins" to "Coins",
        "w1.list" to "List",
        "w1.showCoins" to "Show one coin at a time",
        "w1.showList" to "Show the list",
        "w1.walletTotal" to "Wallet total",
        "w1.receive" to "Receive",
        "w3.title" to "Alerts",
    ).getValue(key)
}
