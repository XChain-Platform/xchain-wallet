/*
 * Copyright © 2025-2026 Dankest, LLC
 * Based on XChain Platform by Dankest, LLC - https://dankest.llc
 *
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * This file is part of XChain Platform. Licensed under the GNU Affero
 * General Public License v3.0 or later; see LICENSE.md. A commercial
 * license (without AGPL source-disclosure terms) is available -
 * contact legal@dankest.llc.
 */

package io.xchain.wallet.android.notify;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;
import static org.robolectric.Shadows.shadowOf;

import android.content.Context;
import android.content.Intent;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 35)
public class XChainNotifyOpenSettingsTest {

    @Test
    public void opensApplicationNotificationSettings() {
        Context context = RuntimeEnvironment.getApplication();
        TestPlugin plugin = new TestPlugin(context);
        TestCall call = new TestCall();

        plugin.openSettings(call);

        Intent intent = shadowOf(RuntimeEnvironment.getApplication()).getNextStartedActivity();
        assertNotNull(intent);
        assertEquals(Settings.ACTION_APP_NOTIFICATION_SETTINGS, intent.getAction());
        assertEquals(context.getPackageName(),
                intent.getStringExtra(Settings.EXTRA_APP_PACKAGE));
        assertTrue((intent.getFlags() & Intent.FLAG_ACTIVITY_NEW_TASK) != 0);
        assertNotNull(call.result);
        assertTrue(call.result.optBoolean("opened"));
    }

    private static final class TestPlugin extends XChainNotifyPlugin {
        private final Context context;

        TestPlugin(Context context) {
            this.context = context;
        }

        @Override
        public Context getContext() {
            return context;
        }
    }

    private static final class TestCall extends PluginCall {
        JSObject result;

        TestCall() {
            super(null, "XChainNotify", "test", "openSettings", new JSObject());
        }

        @Override
        public void resolve(JSObject data) {
            result = data;
        }
    }
}
