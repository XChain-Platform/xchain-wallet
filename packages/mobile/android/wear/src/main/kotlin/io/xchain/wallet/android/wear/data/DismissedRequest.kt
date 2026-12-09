// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

package io.xchain.wallet.android.wear.data

import android.content.Context

class DismissedRequest(context: Context) {
    private val preferences = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    val dismissedId: String?
        get() = preferences.getString(DISMISSED_REQUEST_ID_KEY, null)

    fun dismiss(id: String) {
        if (id.isNotBlank()) {
            preferences.edit().putString(DISMISSED_REQUEST_ID_KEY, id).apply()
        }
    }

    fun isWaiting(requestId: String?): Boolean = isWaiting(requestId, dismissedId)

    fun waitingCount(requestId: String?): Int = if (isWaiting(requestId)) 1 else 0

    internal companion object {
        const val PREFS_NAME = "dismissed_request"
        private const val DISMISSED_REQUEST_ID_KEY = "dismissed_request_id"

        fun isWaiting(requestId: String?, dismissedId: String?): Boolean =
            !requestId.isNullOrEmpty() && requestId != dismissedId
    }
}
