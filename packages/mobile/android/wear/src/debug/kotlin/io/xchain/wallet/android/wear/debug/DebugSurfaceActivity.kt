// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.debug

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import androidx.wear.protolayout.LayoutElementBuilders
import androidx.wear.watchface.complications.data.ComplicationType
import androidx.wear.watchface.complications.data.ShortTextComplicationData
import io.xchain.wallet.android.wear.R
import io.xchain.wallet.android.wear.complication.WalletComplicationService
import io.xchain.wallet.android.wear.data.GlanceSummary
import io.xchain.wallet.android.wear.data.RelativeTimeKeys
import io.xchain.wallet.android.wear.data.Snapshot
import io.xchain.wallet.android.wear.data.SnapshotStore
import io.xchain.wallet.android.wear.data.WatchAge
import io.xchain.wallet.android.wear.tile.BalanceTileLayout
import io.xchain.wallet.android.wear.tile.BalanceTileService
import java.time.Instant
import kotlinx.serialization.json.Json

class DebugSurfaceActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        show(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        show(intent)
    }

    private fun show(intent: Intent) {
        val surface = intent.getStringExtra(EXTRA_SURFACE)
        val content = DebugSurfaceText.current(this, surface) ?: run {
            finish()
            return
        }
        setContent {
            MaterialTheme {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .semantics { contentDescription = content.description }
                        .padding(24.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(text = content.text, textAlign = TextAlign.Center)
                }
            }
        }
    }

    class Receiver : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val surface = intent.getStringExtra(EXTRA_SURFACE)
                ?.takeIf { it == SURFACE_COMPLICATION || it == SURFACE_TILE }
                ?: return
            context.startActivity(
                Intent(context, DebugSurfaceActivity::class.java)
                    .putExtra(EXTRA_SURFACE, surface)
                    .addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP or
                            Intent.FLAG_ACTIVITY_SINGLE_TOP,
                    ),
            )
        }
    }

    internal companion object {
        const val EXTRA_SURFACE = "surface"
        const val SURFACE_COMPLICATION = "complication"
        const val SURFACE_TILE = "tile"
    }
}

internal data class DebugSurfaceContent(val text: String, val description: String)

internal object DebugSurfaceText {
    private val json = Json { ignoreUnknownKeys = true }

    fun current(context: Context, surface: String?): DebugSurfaceContent? {
        val summary = SnapshotStore(context).latest
            ?.let { runCatching { json.decodeFromJsonElement(Snapshot.serializer(), it) }.getOrNull() }
            ?.let { GlanceSummary.from(it, System.currentTimeMillis()) }
        return build(context, surface, summary)
    }

    fun build(context: Context, surface: String?, summary: GlanceSummary?): DebugSurfaceContent? {
        val text = when (surface) {
            DebugSurfaceActivity.SURFACE_COMPLICATION -> complication(context, summary)
            DebugSurfaceActivity.SURFACE_TILE -> tile(context, summary)
            else -> return null
        }
        return DebugSurfaceContent(text, "$surface $text")
    }

    private fun complication(context: Context, summary: GlanceSummary?): String {
        val data = WalletComplicationService.dataFor(ComplicationType.SHORT_TEXT, summary, null)
        return (data as? ShortTextComplicationData)
            ?.text
            ?.getTextAt(context.resources, Instant.EPOCH)
            ?.toString()
            ?: context.getString(R.string.state_loading)
    }

    private fun tile(context: Context, summary: GlanceSummary?): String {
        val open = BalanceTileService.launchOpenW1(context.packageName)
        val layout = summary
            ?.let { BalanceTileLayout.build(it, ageText(context, it.age), open) }
            ?: BalanceTileLayout.message(context.getString(R.string.state_loading), open)
        return layout.contents.joinToString(" ") {
            (it as LayoutElementBuilders.Text).text!!.value
        }
    }

    private fun ageText(context: Context, age: WatchAge.Age): String = when (age.bucket) {
        WatchAge.Bucket.JUST_NOW -> context.getString(R.string.state_age_just_now)
        WatchAge.Bucket.MINUTES -> RelativeTimeKeys.fill(
            context.getString(R.string.state_age_minutes),
            age.n.toInt(),
        )
        WatchAge.Bucket.HOURS -> RelativeTimeKeys.fill(
            context.getString(R.string.state_age_hours),
            age.n.toInt(),
        )
        WatchAge.Bucket.DAY -> context.getString(R.string.state_stale24h)
    }
}
