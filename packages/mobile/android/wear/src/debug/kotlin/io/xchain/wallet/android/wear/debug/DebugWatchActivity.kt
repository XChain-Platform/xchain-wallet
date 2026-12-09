// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.debug

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.remember
import androidx.wear.compose.material3.AppScaffold
import androidx.wear.compose.material3.MaterialTheme
import io.xchain.wallet.android.wear.data.Snapshot
import io.xchain.wallet.android.wear.data.SnapshotStore
import io.xchain.wallet.android.wear.data.StoredDetails
import io.xchain.wallet.android.wear.data.WatchPrefs
import io.xchain.wallet.android.wear.nav.WatchNav
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.decodeFromJsonElement

/**
 * Debug builds only: the watch app over the stored snapshot with the phone link state taken
 * from the launch intent, so emulators without a paired phone can show every screen.
 * `am start -n <pkg>/io.xchain.wallet.android.wear.debug.DebugWatchActivity --ez reachable true`
 */
class DebugWatchActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val reachable = intent.getBooleanExtra(EXTRA_REACHABLE, true)
        val activity = this
        setContent {
            MaterialTheme {
                AppScaffold {
                    val snapshot = remember {
                        SnapshotStore(activity).latest?.let {
                            runCatching { Json.decodeFromJsonElement<Snapshot>(it) }.getOrNull()
                        }
                    }
                    val appVersion = remember {
                        packageManager.getPackageInfo(packageName, 0).versionName.orEmpty()
                    }
                    WatchNav(
                        snapshot,
                        WatchPrefs(activity),
                        appVersion,
                        phoneReachable = reachable,
                        details = remember { StoredDetails.read(filesDir) },
                        artwork = remember { StoredDetails.artwork(filesDir) },
                    )
                }
            }
        }
    }

    private companion object {
        const val EXTRA_REACHABLE = "reachable"
    }
}
