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

import io.xchain.wallet.android.wear.data.OpenOnPhoneConfirmation
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OpenOnPhoneConfirmationTest {
    @Test
    fun visibilityWindowAndRemainingTime() {
        val confirmation = OpenOnPhoneConfirmation()
        assertFalse(confirmation.isVisible(0L))
        assertEquals(0L, confirmation.remainingMs(0L))

        assertEquals(1, confirmation.show(1_000L))
        assertTrue(confirmation.isVisible(1_000L))
        assertEquals(3_000L, confirmation.remainingMs(1_000L))
        assertTrue(confirmation.isVisible(3_999L))
        assertFalse(confirmation.isVisible(4_000L))
        assertFalse(confirmation.isVisible(999L))
    }

    @Test
    fun staleExpiryDoesNotHideNewerConfirmation() {
        val confirmation = OpenOnPhoneConfirmation()
        assertEquals(1, confirmation.show(1_000L))
        assertEquals(2, confirmation.show(3_000L))
        assertTrue(confirmation.isVisible(5_000L))
        assertEquals(1_000L, confirmation.remainingMs(5_000L))

        confirmation.expire(1)
        assertTrue(confirmation.isVisible(5_000L))
        confirmation.expire(2)
        assertFalse(confirmation.isVisible(5_000L))
    }

    @Test
    fun durationIsThreeSeconds() {
        assertEquals(3_000L, OpenOnPhoneConfirmation.DURATION_MS)
    }
}
