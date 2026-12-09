// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.ui

import android.app.Activity
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.sp
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.wear.compose.foundation.lazy.itemsIndexed
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.material3.Text
import io.xchain.wallet.android.wear.R
import io.xchain.wallet.android.wear.sync.WatchRequestActions
import java.text.DateFormat
import java.util.Date
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun AlertDetailScreen(
    alert: AlertDisplay?,
    request: RequestDisplay?,
    onOpenOnPhone: () -> Unit,
) {
    val context = LocalContext.current
    val actions = remember(context) { WatchRequestActions(context) }
    val scope = rememberCoroutineScope()
    AlertDetailScreen(
        alert,
        request,
        onOpenOnPhone = {
            if (request == null) onOpenOnPhone()
            else scope.launch { actions.openCurrentOnPhone() }
        },
        text = ::alertDetailText,
        dismissLabel = alertDetailText("w4.dismiss"),
        formatAt = {
            DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT)
                .format(Date(it))
        },
        onDismissRequest = {
            scope.launch {
                if (actions.dismissCurrent()) (context as? Activity)?.recreate()
            }
        },
    )
}

@Composable
internal fun AlertDetailScreen(
    alert: AlertDisplay?,
    request: RequestDisplay?,
    onOpenOnPhone: () -> Unit,
    text: @Composable (String) -> String,
    onDismissRequest: () -> Unit = {},
    dismissLabel: String = "Dismiss",
    formatAt: (Long) -> String,
) {
    var confirmationGeneration by remember { mutableIntStateOf(0) }
    var confirmationVisible by remember { mutableStateOf(false) }
    LaunchedEffect(confirmationGeneration) {
        if (confirmationGeneration == 0) return@LaunchedEffect
        delay(OPEN_CONFIRMATION_MS)
        confirmationVisible = false
    }
    val family = alert?.family ?: "request"
    val requestText = request?.lines
        ?.flatMap { line -> listOfNotNull(line.label?.key, line.value.key) }
        ?.distinct()
        ?.associateWith { key -> text(key) }
        .orEmpty()
    val state = rememberTransformingLazyColumnState()
    MenuColumn(state) {
        item {
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                Box(
                    Modifier.size(44.dp).background(D5.Teal.copy(alpha = 0.22f), CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        familyGlyph(family),
                        style = d5Style(22.sp, FontWeight.Bold, D5.Teal),
                        modifier = Modifier.semantics {
                            contentDescription = AlertFamilyIcon.phoneIcon(family)
                        },
                    )
                }
            }
        }
        if (alert == null) {
            item {
                Text(
                    text("w4.title"),
                    style = d5Style(17.sp, FontWeight.Bold),
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        } else {
            val time = formatAt(alert.at)
            item {
                Column(
                    modifier = Modifier.fillMaxWidth().semantics(mergeDescendants = true) {
                        contentDescription = AccessibilityLabels.alertDetail(alert, time)
                    },
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Text(alert.title, style = d5Style(16.sp, FontWeight.Bold), textAlign = TextAlign.Center)
                    alert.body?.let {
                        Text(it, style = d5Style(12.sp, color = D5.Secondary), textAlign = TextAlign.Center)
                    }
                    Text(time, style = d5Style(10.sp, color = D5.Tertiary), textAlign = TextAlign.Center)
                }
            }
        }
        request?.let { display ->
            val labels = AccessibilityLabels.requestLines(display, requestText::getValue, formatAt)
            itemsIndexed(display.lines) { index, line ->
                Column(
                    modifier = Modifier.semantics(mergeDescendants = true) {
                        contentDescription = labels[index]
                    },
                ) {
                    line.label?.let {
                        Text(resolve(it, text, formatAt), style = d5Style(10.sp, color = D5.Secondary))
                    }
                    Text(resolve(line.value, text, formatAt), style = d5Style(13.sp, FontWeight.SemiBold))
                }
            }
        }
        item {
            ActionPill(text("w4.openOnPhone"), Glyph.PHONE) {
                onOpenOnPhone()
                confirmationGeneration += 1
                confirmationVisible = true
            }
        }
        if (confirmationVisible) {
            item {
                Text(
                    text("w4.checkYourPhone"),
                    style = d5Style(12.sp, color = D5.Secondary),
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        if (request != null) {
            item { ActionPill(dismissLabel, null, onDismissRequest) }
        }
    }
}

/** A Design 5 action capsule, as the Apple Watch's Open on phone button. */
@Composable
private fun ActionPill(label: String, glyph: Glyph?, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(50))
            .background(D5.ModePill)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 9.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        glyph?.let { GlyphIcon(it, D5.Primary, 13.dp) }
        Text(label, style = d5Style(13.sp, FontWeight.Bold))
    }
}

@Composable
private fun resolve(
    value: AlertDisplayValue,
    text: @Composable (String) -> String,
    formatAt: (Long) -> String,
): String = value.text ?: value.at?.let(formatAt) ?: text(requireNotNull(value.key))

internal fun familyGlyph(family: String?): String = when (AlertFamilyIcon.phoneIcon(family)) {
    "SendIcon" -> "↗"
    "DownloadIcon" -> "↓"
    "ClockIcon" -> "◷"
    "MessageIcon" -> "✉"
    "ListIcon" -> "≡"
    "CoinsIcon" -> "\$"
    "TokenIcon" -> "○"
    "LineChartIcon" -> "⌁"
    "DocumentIcon" -> "▤"
    else -> "●"
}

@Composable
private fun alertDetailText(key: String): String = stringResource(
    when (key) {
        "w4.title" -> R.string.w4_title
        "w4.openOnPhone" -> R.string.w4_open_on_phone
        "w4.checkYourPhone" -> R.string.w4_check_your_phone
        "w4.dismiss" -> R.string.w4_dismiss
        "w4.requestSentence" -> R.string.w4_request_sentence
        "w4.requestAmount" -> R.string.w4_request_amount
        "w4.requestExpired" -> R.string.w4_request_expired
        "w4.requestExpiry" -> R.string.w4_request_expiry
        else -> error("Unknown alert detail text: $key")
    },
)

private const val OPEN_CONFIRMATION_MS = 3_000L
