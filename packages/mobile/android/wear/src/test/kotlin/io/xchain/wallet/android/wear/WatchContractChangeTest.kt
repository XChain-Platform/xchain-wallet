// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import io.xchain.wallet.android.wear.data.SnapshotRow
import io.xchain.wallet.android.wear.data.SnapshotTotals
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WatchContractChangeTest {
    @Test
    fun decodesOptionalRowAndTotalChanges() {
        val row = Json.decodeFromString<SnapshotRow>(
            """{
                "id":"bitcoin-mainnet:BTC","chainId":"bitcoin-mainnet","tick":"BTC",
                "displayName":"Bitcoin","amountText":"0.50 BTC","fiatText":"$20,000.00",
                "changeText":"+4.75%","up":true,"noPrice":false,"pendingText":"",
                "unavailable":false,"iconHash":"","tickerColor":"#F7931A","hasDetail":true
            }""".trimIndent(),
        )
        val totals = Json.decodeFromString<SnapshotTotals>(
            """{
                "fiatText":"$20,000.00","unitsText":"Balances",
                "changeText":"-2.10%","up":false
            }""".trimIndent(),
        )

        assertEquals("+4.75%", row.changeText)
        assertEquals(true, row.up)
        assertEquals("-2.10%", totals.changeText)
        assertEquals(false, totals.up)
    }

    @Test
    fun decodesOlderContractWithoutChanges() {
        val row = Json.decodeFromString<SnapshotRow>(
            """{
                "id":"bitcoin-mainnet:BTC","chainId":"bitcoin-mainnet","tick":"BTC",
                "displayName":"Bitcoin","amountText":"0.50 BTC","fiatText":"$20,000.00",
                "noPrice":false,"pendingText":"","unavailable":false,"iconHash":"",
                "tickerColor":"#F7931A","hasDetail":true
            }""".trimIndent(),
        )
        val totals = Json.decodeFromString<SnapshotTotals>(
            """{"fiatText":"$20,000.00","unitsText":"Balances"}""",
        )

        assertNull(row.changeText)
        assertNull(row.up)
        assertNull(totals.changeText)
        assertNull(totals.up)
    }
}
