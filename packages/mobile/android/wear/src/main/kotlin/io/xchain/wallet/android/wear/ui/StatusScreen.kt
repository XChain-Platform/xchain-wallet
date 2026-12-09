package io.xchain.wallet.android.wear.ui

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.material3.SwitchButton
import androidx.wear.compose.material3.Text
import io.xchain.wallet.android.wear.R

/** The About screen that replaced Status: logo, app, version, wallet, network, phone. */
@Composable
fun StatusScreen(
    reachable: Boolean,
    hideAmounts: Boolean,
    appVersion: String,
    walletName: String,
    networkName: String,
    onHideAmountsChange: (Boolean) -> Unit,
) = StatusScreen(reachable, hideAmounts, appVersion, walletName, networkName, onHideAmountsChange) {
    statusText(it)
}

@Composable
internal fun StatusScreen(
    reachable: Boolean,
    hideAmounts: Boolean,
    appVersion: String,
    walletName: String,
    networkName: String,
    onHideAmountsChange: (Boolean) -> Unit,
    text: @Composable (String) -> String,
) {
    val state = rememberTransformingLazyColumnState()
    val appName = text(StatusRows.APP_NAME_KEY)
    val version = "${text(StatusRows.VERSION_KEY)} $appVersion"
    val rows = StatusRows.rows(reachable).map { text(it.labelKey) to text(it.valueKey) }
    val hideLabel = text(StatusRows.HIDE_AMOUNTS_KEY)
    MenuColumn(state) {
        item {
            Column(
                Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Image(
                    painterResource(R.drawable.xchain_logo),
                    contentDescription = appName,
                    modifier = Modifier.width(96.dp),
                    contentScale = ContentScale.Fit,
                )
                Text(appName, style = d5Style(17.sp, FontWeight.Bold), textAlign = TextAlign.Center)
                Text(version, style = d5Style(11.sp, color = D5.Secondary), textAlign = TextAlign.Center)
                Text(
                    walletName,
                    style = d5Style(13.sp, FontWeight.Bold),
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(networkName, style = d5Style(11.sp, color = D5.Secondary), textAlign = TextAlign.Center)
            }
        }
        rows.forEach { (label, value) ->
            item {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(50))
                        .background(D5.Pill)
                        .padding(horizontal = 10.dp, vertical = 6.dp)
                        .semantics(mergeDescendants = true) { contentDescription = "$label, $value" },
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(label, style = d5Style(12.sp, color = D5.Secondary), modifier = Modifier.weight(1f))
                    Text(value, style = d5Style(12.sp, FontWeight.SemiBold))
                }
            }
        }
        item {
            SwitchButton(
                checked = hideAmounts,
                onCheckedChange = onHideAmountsChange,
                modifier = Modifier.fillMaxWidth(),
                label = { Text(hideLabel, style = d5Style(12.sp)) },
            )
        }
    }
}

@Composable
private fun statusText(key: String): String = stringResource(
    when (key) {
        "about.appName" -> R.string.about_app_name
        "about.phone" -> R.string.about_phone
        "about.connected" -> R.string.about_connected
        "about.notConnected" -> R.string.about_not_connected
        "state.hideAmounts" -> R.string.state_hide_amounts
        "state.version" -> R.string.state_version
        else -> error("Unknown about text: $key")
    },
)
