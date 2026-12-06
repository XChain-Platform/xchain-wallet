// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import androidx.wear.compose.material3.AppScaffold
import androidx.wear.compose.material3.MaterialTheme
import io.xchain.wallet.android.wear.data.SnapshotStore
import io.xchain.wallet.android.wear.nav.WatchNav
import io.xchain.wallet.android.wear.ui.WearBootScreen
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        super.onCreate(savedInstanceState)
        // Every cold start shows the wallet's loading screen, as the phone does; a resume or
        // configuration change goes straight back to the open screen.
        val stored = SnapshotStore(this).latest != null
        setContent {
            WearApp(
                showBootInitially = savedInstanceState == null,
                balancesReady = { stored || SnapshotStore(this).latest != null },
            )
        }
    }
}

@Composable
internal fun WearApp(
    showBootInitially: Boolean,
    bootDurationMillis: Long = BOOT_DURATION_MILLIS,
    balancesReady: () -> Boolean = { false },
    content: @Composable () -> Unit = { WatchNav() },
) {
    var bootPending by rememberSaveable { mutableStateOf(showBootInitially) }
    val showBoot = showBootInitially && bootPending
    LaunchedEffect(showBoot) {
        if (showBoot) {
            // Hold the logo long enough to be seen, then leave once balances can draw.
            delay(minOf(BOOT_MINIMUM_MILLIS, bootDurationMillis))
            withTimeoutOrNull(bootDurationMillis - minOf(BOOT_MINIMUM_MILLIS, bootDurationMillis)) {
                while (!balancesReady()) delay(BALANCES_READY_POLL_MILLIS)
            }
            bootPending = false
        }
    }

    MaterialTheme {
        if (showBoot) {
            WearBootScreen()
        } else {
            // The app scaffold shows the time on top of each screen, as the Apple Watch does.
            AppScaffold { content() }
        }
    }
}

internal const val BOOT_DURATION_MILLIS = 900L
internal const val BOOT_MINIMUM_MILLIS = 400L
private const val BALANCES_READY_POLL_MILLIS = 50L
