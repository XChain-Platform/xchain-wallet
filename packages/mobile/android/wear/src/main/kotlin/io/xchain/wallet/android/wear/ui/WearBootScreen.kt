// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.ui

import android.provider.Settings
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.xchain.wallet.android.wear.R

@Composable
fun WearBootScreen() {
    val context = LocalContext.current
    val animationsEnabled = remember(context) {
        Settings.Global.getFloat(
            context.contentResolver,
            Settings.Global.ANIMATOR_DURATION_SCALE,
            1f,
        ) != 0f
    }

    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black),
        contentAlignment = Alignment.Center,
    ) {
        val bootWidth = maxWidth * BOOT_WIDTH_FRACTION
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Image(
                painter = painterResource(R.drawable.xchain_logo),
                contentDescription = stringResource(R.string.accessibility_opening_wallet),
                modifier = Modifier
                    .width(bootWidth)
                    .aspectRatio(LOGO_ASPECT_RATIO)
                    .testTag(BOOT_LOGO_TAG),
            )
            Spacer(Modifier.height(16.dp))
            BootProgressBar(bootWidth, animationsEnabled)
        }
    }
}

@Composable
private fun BootProgressBar(width: Dp, animationsEnabled: Boolean) {
    Box(
        modifier = Modifier
            .width(width)
            .height(4.dp)
            .clip(RoundedCornerShape(4.dp))
            .clipToBounds()
            .background(Color(0x33FFFFFF))
            .testTag(BOOT_PROGRESS_TAG),
    ) {
        if (animationsEnabled) {
            SlidingFill()
        } else {
            Box(
                Modifier
                    .fillMaxSize()
                    .background(BRAND_BLUE),
            )
        }
    }
}

@Composable
private fun SlidingFill() {
    val transition = rememberInfiniteTransition(label = "wear boot progress")
    val position by transition.animateFloat(
        initialValue = -FILL_FRACTION,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 1_200, easing = FastOutSlowInEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "wear boot progress position",
    )
    BoxWithConstraints(Modifier.fillMaxSize()) {
        Box(
            Modifier
                .offset(x = maxWidth * position)
                .fillMaxWidth(FILL_FRACTION)
                .height(4.dp)
                .background(BRAND_BLUE, RoundedCornerShape(4.dp)),
        )
    }
}

internal const val BOOT_LOGO_TAG = "wear-boot-logo"
internal const val BOOT_PROGRESS_TAG = "wear-boot-progress"
private const val BOOT_WIDTH_FRACTION = 0.55f
private const val FILL_FRACTION = 0.4f
private const val LOGO_ASPECT_RATIO = 320f / 198f
private val BRAND_BLUE = Color(0xFF0089D0)
