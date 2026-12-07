// Copyright © 2025–2026 Dankest, LLC
// Based on XChain Platform by Dankest, LLC – https://dankest.llc
//
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// This file is part of XChain Platform. Licensed under the GNU Affero
// General Public License v3.0 or later; see LICENSE.md. A commercial
// license (without AGPL source-disclosure terms) is available -
// contact legal@dankest.llc.

package io.xchain.wallet.android.wear

import io.xchain.wallet.android.wear.data.OpenOnPhoneIntent
import io.xchain.wallet.android.wear.data.OpenOnPhoneRoutes
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Test

class OpenOnPhoneRoutesTest {
    @Test
    fun routesKeepIdsVerbatimAndEncodeForThePhone() {
        assertEquals("/asset/BTC:XCHAIN", OpenOnPhoneRoutes.token("BTC:XCHAIN"))
        assertEquals(
            "/alerts/notification:tx-confirmed:send-01",
            OpenOnPhoneRoutes.alert("notification:tx-confirmed:send-01"),
        )
        assertEquals("/request/req-01", OpenOnPhoneRoutes.request("req-01"))
        assertEquals(
            """{"route":"/asset/BTC:XCHAIN"}""",
            Json.encodeToString(OpenOnPhoneIntent(OpenOnPhoneRoutes.token("BTC:XCHAIN"))),
        )
    }
}
