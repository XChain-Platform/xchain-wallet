// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.sync

import android.content.Context
import io.xchain.wallet.android.wear.data.DataLayerClient
import io.xchain.wallet.android.wear.data.MarkReadIntent
import io.xchain.wallet.android.wear.data.OpenOnPhoneIntent
import io.xchain.wallet.android.wear.data.OpenOnPhoneRoutes
import io.xchain.wallet.android.wear.data.SnapshotStore
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

internal class WatchRequestActions(
    private val context: Context,
    private val send: suspend (Any) -> Boolean = { DataLayerClient(context).sendIntent(it) },
) {
    private val preferences = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

    suspend fun openCurrentOnPhone(): Boolean {
        val id = currentRequestId() ?: return false
        return runCatching { send(OpenOnPhoneIntent(OpenOnPhoneRoutes.request(id))) }
            .getOrDefault(false)
    }

    suspend fun dismissCurrent(): Boolean {
        val store = SnapshotStore(context)
        val snapshot = store.latest ?: return false
        val id = requestId(snapshot) ?: return false
        preferences.edit().putString(DISMISSED_ID, id).apply()
        val saved = store.save(filter(snapshot.toString().encodeToByteArray()))
        runCatching { send(MarkReadIntent(id)) }
        return saved
    }

    fun filter(data: ByteArray): ByteArray {
        val snapshot = runCatching { Json.parseToJsonElement(data.decodeToString()).jsonObject }
            .getOrNull() ?: return data
        val id = requestId(snapshot) ?: return data
        if (id != preferences.getString(DISMISSED_ID, null)) return data
        return JsonObject(snapshot - "request").toString().encodeToByteArray()
    }

    private fun currentRequestId(): String? = SnapshotStore(context).latest?.let(::requestId)

    private fun requestId(snapshot: JsonObject): String? = runCatching {
        snapshot["request"]?.jsonObject?.get("id")?.jsonPrimitive?.contentOrNull
            ?.takeIf(String::isNotEmpty)
    }.getOrNull()

    private companion object {
        const val PREFERENCES = "dismissed_request"
        const val DISMISSED_ID = "dismissed_request_id"
    }
}
