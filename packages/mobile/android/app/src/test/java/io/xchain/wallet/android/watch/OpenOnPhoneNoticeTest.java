/*
 * Copyright © 2025-2026 Dankest, LLC
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

package io.xchain.wallet.android.watch;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;

@RunWith(RobolectricTestRunner.class)
public final class OpenOnPhoneNoticeTest {

    @Test
    public void routeReturnsValidRoutesVerbatim() throws Exception {
        assertEquals("/request/req-01",
                OpenOnPhoneNotice.route(new JSONObject("{\"route\":\"/request/req-01\"}")));
        assertEquals("/asset/BTC:XCHAIN",
                OpenOnPhoneNotice.route(new JSONObject("{\"route\":\"/asset/BTC:XCHAIN\"}")));
    }

    @Test
    public void routeRejectsMissingInvalidAndBlankRoutes() throws Exception {
        assertNull(OpenOnPhoneNotice.route(new JSONObject("{\"route\":\"\"}")));
        assertNull(OpenOnPhoneNotice.route(new JSONObject("{\"route\":\"   \"}")));
        assertNull(OpenOnPhoneNotice.route(new JSONObject("{\"route\":42}")));
        assertNull(OpenOnPhoneNotice.route(new JSONObject("{}")));
        assertNull(OpenOnPhoneNotice.route(null));
    }

    @Test
    public void noticePostsOnlyForBackgroundOpenOnPhone() {
        assertTrue(OpenOnPhoneNotice.shouldPostNotice("openOnPhone", false));
        assertFalse(OpenOnPhoneNotice.shouldPostNotice("openOnPhone", true));
        assertFalse(OpenOnPhoneNotice.shouldPostNotice("markRead", false));
    }

    @Test
    public void titleTrimsStoredTitleAndFallsBack() {
        assertEquals("Abrir en el teléfono",
                OpenOnPhoneNotice.title("  Abrir en el teléfono "));
        assertEquals("Open on phone", OpenOnPhoneNotice.title(null));
        assertEquals("Open on phone", OpenOnPhoneNotice.title("   "));
    }

    @Test
    public void routeExtraPreservesNonBlankValue() {
        assertEquals("/alerts/notification:tx-confirmed:send-01",
                OpenOnPhoneNotice.routeFromExtra(
                        "/alerts/notification:tx-confirmed:send-01"));
        assertNull(OpenOnPhoneNotice.routeFromExtra(null));
        assertNull(OpenOnPhoneNotice.routeFromExtra(""));
    }
}
