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

class OpenOnPhoneConfirmation {
    companion object {
        const val DURATION_MS = 3_000L
    }

    var shownAtMs: Long? = null
        private set

    var generation: Int = 0
        private set

    fun show(nowMs: Long): Int {
        shownAtMs = nowMs
        generation += 1
        return generation
    }

    fun expire(generation: Int) {
        if (generation == this.generation) {
            shownAtMs = null
        }
    }

    fun isVisible(nowMs: Long): Boolean {
        val shownAtMs = shownAtMs ?: return false
        return nowMs >= shownAtMs && nowMs < shownAtMs + DURATION_MS
    }

    fun remainingMs(nowMs: Long): Long {
        val shownAtMs = shownAtMs ?: return 0
        return if (isVisible(nowMs)) shownAtMs + DURATION_MS - nowMs else 0
    }
}
