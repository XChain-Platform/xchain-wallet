// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.ui

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.material3.Text
import io.xchain.wallet.android.wear.R
import io.xchain.wallet.android.wear.data.MarkReadIntent

@Composable
fun AlertsScreen(
    display: AlertsDisplay,
    now: Long,
    markRead: (MarkReadIntent) -> Unit,
    onOpen: (String) -> Unit,
) = AlertsScreen(display, now, markRead, onOpen, ::alertsText)

@Composable
internal fun AlertsScreen(
    display: AlertsDisplay,
    now: Long,
    markRead: (MarkReadIntent) -> Unit,
    onOpen: (String) -> Unit,
    text: @Composable (String) -> String,
) {
    val state = rememberTransformingLazyColumnState()
    MenuColumn(state) {
        item {
            Text(
                text("w3.title"),
                style = d5Style(17.sp, FontWeight.Bold),
                modifier = Modifier.fillMaxWidth().padding(horizontal = TITLE_INSET),
            )
        }
        display.emptyTextKey?.let { key ->
            item {
                Text(
                    text(key),
                    style = d5Style(15.sp, FontWeight.Bold),
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(top = 12.dp),
                )
            }
        } ?: items(display.rows.take(MAX_ALERT_ROWS), key = { it.id }) { alert ->
            AlertRow(
                alert = alert,
                now = now,
                onOpen = {
                    markRead(MarkReadIntent(alert.id))
                    onOpen(alert.id)
                },
                text = text,
            )
        }
    }
}

private const val MAX_ALERT_ROWS = 20

@Composable
private fun alertsText(key: String): String = stringResource(
    when (key) {
        "w3.title" -> R.string.w3_title
        "w3.empty" -> R.string.w3_empty
        "w3.timeJustNow" -> R.string.w3_time_just_now
        "w3.timeMinutes" -> R.string.w3_time_minutes
        "w3.timeHours" -> R.string.w3_time_hours
        "w3.timeDays" -> R.string.w3_time_days
        else -> error("Unknown alerts text: $key")
    },
)
