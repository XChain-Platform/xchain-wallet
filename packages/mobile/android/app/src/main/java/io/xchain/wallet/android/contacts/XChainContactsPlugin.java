/*
 * Copyright © 2025–2026 Dankest, LLC
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

package io.xchain.wallet.android.contacts;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

/** Base contacts plugin: registers file export without contact-store access. */
@CapacitorPlugin(name = "XChainContacts")
public class XChainContactsPlugin extends Plugin {
    private String cardText;

    @PluginMethod
    public void saveCard(PluginCall call) {
        cardText = call.getString("text");
        call.getData().remove("text");

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.setType("text/vcard");
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.putExtra(Intent.EXTRA_TITLE, call.getString("fileName"));
        startActivityForResult(call, intent, "saveCardResult");
    }

    @ActivityCallback
    private void saveCardResult(PluginCall call, ActivityResult result) {
        String text = cardText;
        cardText = null;
        if (call == null) return;

        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null || text == null) {
            call.resolve(new JSObject().put("saved", false));
            return;
        }

        try (OutputStream output = getContext().getContentResolver().openOutputStream(uri)) {
            if (output == null) {
                call.reject("UNWRITABLE", "UNWRITABLE");
                return;
            }
            output.write(text.getBytes(StandardCharsets.UTF_8));
            call.resolve(new JSObject().put("saved", true));
        } catch (IOException | SecurityException error) {
            call.reject("UNWRITABLE", "UNWRITABLE");
        }
    }
}
