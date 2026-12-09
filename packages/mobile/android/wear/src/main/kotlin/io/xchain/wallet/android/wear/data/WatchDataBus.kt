// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.JsonObject

internal object WatchDataBus {
    private val mutableSnapshot = MutableStateFlow<JsonObject?>(null)
    private val mutableDetailsRevision = MutableStateFlow(0L)
    private val mutableArtworkRevision = MutableStateFlow(0L)

    val snapshot = mutableSnapshot.asStateFlow()
    val detailsRevision = mutableDetailsRevision.asStateFlow()
    val artworkRevision = mutableArtworkRevision.asStateFlow()

    fun publishSnapshot(value: JsonObject?) {
        mutableSnapshot.value = value
    }

    @Synchronized
    fun detailsChanged() {
        mutableDetailsRevision.value += 1
    }

    @Synchronized
    fun artworkChanged() {
        mutableArtworkRevision.value += 1
    }
}
