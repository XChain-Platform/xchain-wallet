// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.nav

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.wear.compose.navigation.SwipeDismissableNavHost
import androidx.wear.compose.navigation.composable
import androidx.wear.compose.navigation.rememberSwipeDismissableNavController
import io.xchain.wallet.android.wear.data.DataLayerClient
import io.xchain.wallet.android.wear.data.Detail
import io.xchain.wallet.android.wear.data.DetailRequestIntent
import io.xchain.wallet.android.wear.data.MarkReadIntent
import io.xchain.wallet.android.wear.data.OpenOnPhoneIntent
import io.xchain.wallet.android.wear.data.Snapshot
import io.xchain.wallet.android.wear.data.SnapshotStore
import io.xchain.wallet.android.wear.data.StoredDetails
import io.xchain.wallet.android.wear.data.WatchPrefs
import io.xchain.wallet.android.wear.nav.WatchScreenGraph.Screen
import io.xchain.wallet.android.wear.ui.AlertDetailScreen
import io.xchain.wallet.android.wear.ui.AlertsPresenter
import io.xchain.wallet.android.wear.ui.AlertsScreen
import io.xchain.wallet.android.wear.ui.AmountsChoiceScreen
import io.xchain.wallet.android.wear.ui.BalanceCoin
import io.xchain.wallet.android.wear.ui.BalancesDisplay
import io.xchain.wallet.android.wear.ui.BalancesPresenter
import io.xchain.wallet.android.wear.ui.BalancesScreen
import io.xchain.wallet.android.wear.ui.NotSetUpScreen
import io.xchain.wallet.android.wear.ui.ReceiveScreen
import io.xchain.wallet.android.wear.ui.StatusRows
import io.xchain.wallet.android.wear.ui.StatusScreen
import io.xchain.wallet.android.wear.ui.TokenDetailPresenter
import io.xchain.wallet.android.wear.ui.TokenDetailScreen
import io.xchain.wallet.android.wear.ui.WatchMenuScreen
import io.xchain.wallet.android.wear.ui.balancesText
import io.xchain.wallet.android.wear.ui.rememberAmbientRedaction
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.decodeFromJsonElement

@Composable
fun WatchNav() {
    val context = LocalContext.current
    val store = remember(context) { SnapshotStore(context) }
    val snapshot = collectSnapshot(store)
    val detailsRevision by StoredDetails.revision.collectAsState()
    val artworkRevision by StoredDetails.artworkRevision.collectAsState()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle, store) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                store.reload()
                StoredDetails.reload()
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    val appVersion = remember(context) {
        context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty()
    }
    val client = remember(context) { DataLayerClient(context) }
    val scope = rememberCoroutineScope()
    var reachable by remember { mutableStateOf(false) }
    LaunchedEffect(client, appVersion) {
        reachable = runCatching { client.start(appVersion) }.getOrDefault(false)
    }
    val send: (Any) -> Unit = { intent ->
        scope.launch { runCatching { client.sendIntent(intent) } }
    }
    WatchNav(
        snapshot,
        WatchPrefs(context),
        appVersion,
        phoneReachable = reachable,
        details = remember(context, detailsRevision) { StoredDetails.read(context.filesDir) },
        artwork = remember(context, artworkRevision) { StoredDetails.artwork(context.filesDir) },
        onRequestDetail = { send(DetailRequestIntent(it)) },
        onMarkRead = { send(MarkReadIntent(it)) },
        onOpenOnPhone = { send(OpenOnPhoneIntent(it)) },
    )
}

@Composable
internal fun collectSnapshot(store: SnapshotStore): Snapshot? {
    val storedSnapshot by store.snapshots.collectAsState()
    return remember(storedSnapshot) {
        storedSnapshot?.let { runCatching { Json.decodeFromJsonElement<Snapshot>(it) }.getOrNull() }
    }
}

@Composable
internal fun WatchNav(
    snapshot: Snapshot?,
    prefs: WatchPrefs,
    appVersion: String,
    phoneReachable: Boolean = true,
    details: Map<String, Detail> = emptyMap(),
    artwork: (String) -> ByteArray? = { null },
    onRequestDetail: (String) -> Unit = {},
    onMarkRead: (String) -> Unit = {},
    onOpenOnPhone: (String) -> Unit = {},
    now: Long = System.currentTimeMillis(),
) {
    val enabled = prefs.watchEnabled
    val start = WatchScreenGraph.root(snapshot != null, enabled)
    val unitDefault = snapshot?.unitDefault
    val isTest = snapshot?.network?.isTest ?: false
    var mode by remember(unitDefault, isTest) { mutableStateOf(prefs.unitsMode(unitDefault, isTest)) }
    var hideAmounts by remember { mutableStateOf(prefs.hideAmounts) }
    val redaction = rememberAmbientRedaction(snapshot?.hidden == true, hideAmounts)
    val shown = snapshot?.copy(hidden = redaction.redacted)
    val alerts = AlertsPresenter.present(snapshot?.inbox.orEmpty(), snapshot?.request, now)

    WatchNavGraph(
        start.route(),
        balances = { actions ->
            BalancesDestination(
                requireNotNull(snapshot),
                BalancesPresenter.present(shown, mode, phoneReachable, now),
                onToken = actions::tokenDetail,
                onMenu = actions::menu,
                hidden = redaction.redacted,
                image = artwork,
            )
        },
        menu = { actions ->
            val requestId = snapshot?.request?.id.orEmpty()
            WatchMenuScreen(
                mode = mode,
                unread = alerts.rows.count { it.unread },
                waiting = if (requestId.isEmpty()) 0 else 1,
                walletName = snapshot?.walletName.orEmpty(),
                onReceive = actions::receive,
                onAlerts = actions::alerts,
                onRequests = { if (requestId.isNotEmpty()) actions.alertDetail(requestId) },
                onAmounts = actions::amounts,
                onAbout = actions::status,
            )
        },
        amounts = {
            AmountsChoiceScreen(mode = mode, isTestNetwork = isTest) { selected ->
                if (selected != mode) mode = prefs.toggleUnits(unitDefault, isTest)
            }
        },
        tokenDetail = { id ->
            snapshot?.rows?.firstOrNull { it.id == id }?.let { row ->
                val detail = details[row.id]
                LaunchedEffect(row.id, detail) {
                    if (detail == null) onRequestDetail(row.id)
                }
                val art = detail?.artworkHash?.let(artwork)
                TokenDetailScreen(
                    TokenDetailPresenter.present(
                        row,
                        detail,
                        phoneReachable,
                        detail?.artworkHash?.takeIf { art != null }?.let(::setOf).orEmpty(),
                        redaction.redacted,
                    ),
                    art,
                ) { onOpenOnPhone("token/${row.id}") }
            }
        },
        alerts = { actions ->
            AlertsScreen(alerts, now, { onMarkRead(it.id) }) { id ->
                actions.alertDetail(id)
            }
        },
        alertDetail = { id ->
            val request = alerts.request.takeIf { snapshot?.request?.id == id }
            AlertDetailScreen(alerts.rows.firstOrNull { it.id == id }, request) {
                id?.let(onOpenOnPhone)
            }
        },
        receive = { ReceiveScreen(snapshot?.receive.orEmpty()) },
        status = {
            StatusScreen(
                reachable = phoneReachable,
                hideAmounts = hideAmounts,
                appVersion = appVersion,
                walletName = snapshot?.walletName.orEmpty(),
                networkName = StatusRows.networkName(snapshot?.network?.kind),
                onHideAmountsChange = {
                    hideAmounts = it
                    prefs.hideAmounts = it
                },
            )
        },
        notSetUp = {
            NotSetUpScreen(enabled = enabled)
        },
    )
}

internal class WatchNavActions(private val navigate: (String) -> Unit) {
    fun menu() = navigate(MENU_ROUTE)
    fun tokenDetail(id: String) = navigate(WatchNavRoutes.tokenDetail(id))
    fun alerts() = navigate(Screen.ALERTS.route())
    fun alertDetail(id: String) = navigate(WatchNavRoutes.alertDetail(id))
    fun receive() = navigate(Screen.RECEIVE.route())
    fun status() = navigate(Screen.STATUS.route())
    fun amounts() = navigate(AMOUNTS_ROUTE)
}

@Composable
internal fun WatchNavGraph(
    startDestination: String,
    balances: @Composable (WatchNavActions) -> Unit,
    menu: @Composable (WatchNavActions) -> Unit,
    amounts: @Composable () -> Unit = {},
    tokenDetail: @Composable (String?) -> Unit,
    alerts: @Composable (WatchNavActions) -> Unit,
    alertDetail: @Composable (String?) -> Unit,
    receive: @Composable () -> Unit,
    status: @Composable () -> Unit,
    notSetUp: @Composable () -> Unit,
) {
    val nav = rememberSwipeDismissableNavController()
    val actions = remember(nav) { WatchNavActions(nav::navigate) }
    SwipeDismissableNavHost(navController = nav, startDestination = startDestination) {
        composable(Screen.BALANCES.route()) { balances(actions) }
        composable(MENU_ROUTE) { menu(actions) }
        composable(AMOUNTS_ROUTE) { amounts() }
        composable(WatchNavRoutes.pattern(Screen.TOKEN_DETAIL)) { entry ->
            tokenDetail(entry.arguments?.getString(WatchNavRoutes.TOKEN_ID_ARG))
        }
        composable(Screen.ALERTS.route()) { alerts(actions) }
        composable(WatchNavRoutes.pattern(Screen.ALERT_DETAIL)) { entry ->
            alertDetail(entry.arguments?.getString(WatchNavRoutes.ALERT_ID_ARG))
        }
        composable(Screen.RECEIVE.route()) { receive() }
        composable(Screen.STATUS.route()) { status() }
        composable(Screen.NOT_SET_UP.route()) { notSetUp() }
    }
}

@Composable
internal fun BalancesDestination(
    snapshot: Snapshot,
    display: BalancesDisplay,
    onToken: (String) -> Unit,
    onMenu: () -> Unit,
    hidden: Boolean = snapshot.hidden,
    image: (String) -> ByteArray? = { null },
    text: @Composable (String) -> String = ::balancesText,
) = BalancesScreen(
    display = display,
    onMenu = onMenu,
    onLineClick = { index -> snapshot.rows.getOrNull(index)?.let { onToken(it.id) } },
    coins = snapshot.rows.map { BalanceCoin(it.tick, it.tickerColor, it.chainId, it.changeText, it.iconHash) },
    hidden = hidden,
    image = image,
    text = text,
)

private const val MENU_ROUTE = "menu"
private const val AMOUNTS_ROUTE = "amounts"
