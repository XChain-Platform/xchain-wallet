// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import io.xchain.wallet.android.wear.data.GlanceSummary
import io.xchain.wallet.android.wear.data.Snapshot
import io.xchain.wallet.android.wear.debug.DebugSurfaceActivity
import io.xchain.wallet.android.wear.debug.DebugSurfaceText
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class DebugSurfaceTextTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val snapshot = fixture("snapshot-capped.json")
    private val summary = GlanceSummary.from(snapshot, snapshot.balancesAt)

    @Test
    fun complicationShowsTheServiceText() {
        val content = DebugSurfaceText.build(
            context,
            DebugSurfaceActivity.SURFACE_COMPLICATION,
            summary,
        )

        assertEquals("$1,275.00", content?.text)
        assertEquals("complication $1,275.00", content?.description)
    }

    @Test
    fun tileShowsTheServiceLayoutText() {
        val content = DebugSurfaceText.build(
            context,
            DebugSurfaceActivity.SURFACE_TILE,
            summary,
        )

        assertEquals(
            "$1,275.00 Token 01 $1.00 Token 02 $2.00 Token 03 $3.00 Updated just now",
            content?.text,
        )
        assertEquals("tile ${content?.text}", content?.description)
    }

    @Test
    fun rejectsAnUnspecifiedSurface() {
        assertNull(DebugSurfaceText.build(context, "alerts", summary))
    }

    private fun fixture(name: String): Snapshot {
        val resource = requireNotNull(javaClass.classLoader?.getResource(name))
        return Json.decodeFromString(resource.readText())
    }
}
