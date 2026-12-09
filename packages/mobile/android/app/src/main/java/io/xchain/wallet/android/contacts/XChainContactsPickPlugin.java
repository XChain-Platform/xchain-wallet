/*
 * Copyright © 2025–2026 Dankest, LLC
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

package io.xchain.wallet.android.contacts;

import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract;
import android.provider.ContactsContract.Contacts;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * The picker-backed contacts plugin. The annotation is not inherited, so the
 * subclass repeats the name the bridge reads from the registered class.
 */
@CapacitorPlugin(name = "XChainContacts")
public class XChainContactsPickPlugin extends XChainContactsPlugin {
    public static final boolean RELEASE_PROVEN = false;

    private static final String[] COLUMNS = {
        "mimetype", "data1", "data2", "data3", "data4", "data6",
        "data7", "data8", "data9", "data10", "data15",
    };

    @PluginMethod
    public void pick(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_PICK, Contacts.CONTENT_URI);
        startActivityForResult(call, intent, "pickResult");
    }

    @ActivityCallback
    private void pickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri picked = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != android.app.Activity.RESULT_OK || picked == null) {
            call.resolve(new JSObject().put("cancelled", true));
            return;
        }
        try {
            Uri entities = Uri.withAppendedPath(picked, Contacts.Entity.CONTENT_DIRECTORY);
            call.resolve(PickedContactRows.map(read(entities)));
        } catch (SecurityException error) {
            call.reject("UNREADABLE", "UNREADABLE");
        }
    }

    private List<Map<String, Object>> read(Uri entities) {
        List<Map<String, Object>> rows = new ArrayList<>();
        try (Cursor cursor = getContext().getContentResolver().query(entities, COLUMNS, null, null, null)) {
            if (cursor == null) return rows;
            while (cursor.moveToNext()) {
                Map<String, Object> row = new HashMap<>();
                for (int i = 0; i < COLUMNS.length; i++) {
                    if (cursor.isNull(i)) continue;
                    row.put(COLUMNS[i], cursor.getType(i) == Cursor.FIELD_TYPE_BLOB
                            ? cursor.getBlob(i) : cursor.getString(i));
                }
                rows.add(row);
            }
        }
        return rows;
    }
}
