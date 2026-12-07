/*
 * Copyright © 2025–2026 Dankest, LLC
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

package io.xchain.wallet.android.contacts;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;

import android.provider.ContactsContract.CommonDataKinds.Email;
import android.provider.ContactsContract.CommonDataKinds.Event;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import android.provider.ContactsContract.CommonDataKinds.Photo;
import android.provider.ContactsContract.CommonDataKinds.StructuredName;
import android.provider.ContactsContract.CommonDataKinds.StructuredPostal;
import android.provider.ContactsContract.CommonDataKinds.Website;

import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@RunWith(RobolectricTestRunner.class)
public class PickedContactRowsTest {
    @Test
    public void mapsEverySupportedContactRow() throws Exception {
        List<Map<String, Object>> rows = new ArrayList<>();
        rows.add(row(StructuredName.CONTENT_ITEM_TYPE, "data1", "Ada Lovelace"));
        rows.add(row(Phone.CONTENT_ITEM_TYPE, "data1", "+44 20 1234", "data2", Phone.TYPE_MOBILE));
        rows.add(row(Phone.CONTENT_ITEM_TYPE, "data1", "555-0100", "data2", Phone.TYPE_CUSTOM,
                "data3", "Main line"));
        rows.add(row(Email.CONTENT_ITEM_TYPE, "data1", "ada@example.test", "data2", Email.TYPE_WORK));
        rows.add(row(StructuredPostal.CONTENT_ITEM_TYPE,
                "data2", StructuredPostal.TYPE_HOME, "data4", "12 St James's Square",
                "data5", "ignored box", "data6", "Second floor", "data7", "London",
                "data8", "Greater London", "data9", "SW1Y 4LB", "data10", "United Kingdom"));
        rows.add(row(Website.CONTENT_ITEM_TYPE, "data1", "https://example.test/ada"));
        rows.add(row(Event.CONTENT_ITEM_TYPE, "data1", "1815-12-10", "data2", Event.TYPE_BIRTHDAY));
        rows.add(row(Photo.CONTENT_ITEM_TYPE, "data15", new byte[] {
                (byte) 0x89, 'P', 'N', 'G', 13, 10, 26, 10 }));

        JSObject result = PickedContactRows.map(rows);

        assertEquals("Ada Lovelace", result.getString("name"));
        JSONArray phones = result.getJSONArray("phones");
        assertEquals("mobile", phones.getJSONObject(0).getString("label"));
        assertEquals("+44 20 1234", phones.getJSONObject(0).getString("value"));
        assertEquals("Main line", phones.getJSONObject(1).getString("label"));
        assertEquals("work", result.getJSONArray("emails").getJSONObject(0).getString("label"));
        JSONObject address = result.getJSONArray("postalAddresses").getJSONObject(0);
        assertEquals("home", address.getString("label"));
        assertEquals("12 St James's Square", address.getString("street"));
        assertEquals("Second floor", address.getString("extended"));
        assertEquals("London", address.getString("locality"));
        assertEquals("Greater London", address.getString("region"));
        assertEquals("SW1Y 4LB", address.getString("postalCode"));
        assertEquals("United Kingdom", address.getString("country"));
        assertFalse(address.has("data5"));
        assertEquals("https://example.test/ada", result.getJSONArray("urls").getString(0));
        assertEquals(1815, result.getJSObject("birthday").getInteger("year").intValue());
        assertEquals(12, result.getJSObject("birthday").getInteger("month").intValue());
        assertEquals(10, result.getJSObject("birthday").getInteger("day").intValue());
        assertEquals("image/png", result.getJSObject("image").getString("type"));
        assertEquals("iVBORw0KGgo=", result.getJSObject("image").getString("base64"));
    }

    @Test
    public void mapsTypeNamesAndBirthdayWithoutYear() throws Exception {
        List<Map<String, Object>> rows = new ArrayList<>();
        rows.add(row(Phone.CONTENT_ITEM_TYPE, "data1", "1", "data2", Phone.TYPE_HOME));
        rows.add(row(Phone.CONTENT_ITEM_TYPE, "data1", "2", "data2", Phone.TYPE_WORK));
        rows.add(row(Phone.CONTENT_ITEM_TYPE, "data1", "3", "data2", Phone.TYPE_OTHER));
        rows.add(row(Email.CONTENT_ITEM_TYPE, "data1", "a@b.test", "data2", Email.TYPE_MOBILE));
        rows.add(row(Email.CONTENT_ITEM_TYPE, "data1", "b@b.test", "data2", Email.TYPE_HOME));
        rows.add(row(Email.CONTENT_ITEM_TYPE, "data1", "c@b.test", "data2", Email.TYPE_CUSTOM));
        rows.add(row(StructuredPostal.CONTENT_ITEM_TYPE, "data2", StructuredPostal.TYPE_CUSTOM,
                "data3", "Shipping", "data7", "Paris"));
        rows.add(row(Event.CONTENT_ITEM_TYPE, "data1", "--02-29", "data2", Event.TYPE_BIRTHDAY));
        rows.add(row(Event.CONTENT_ITEM_TYPE, "data1", "2020-01-01", "data2", Event.TYPE_ANNIVERSARY));

        JSObject result = PickedContactRows.map(rows);

        assertEquals("home", result.getJSONArray("phones").getJSONObject(0).getString("label"));
        assertEquals("work", result.getJSONArray("phones").getJSONObject(1).getString("label"));
        assertEquals("other", result.getJSONArray("phones").getJSONObject(2).getString("label"));
        assertEquals("mobile", result.getJSONArray("emails").getJSONObject(0).getString("label"));
        assertEquals("home", result.getJSONArray("emails").getJSONObject(1).getString("label"));
        assertEquals("custom", result.getJSONArray("emails").getJSONObject(2).getString("label"));
        assertEquals("Shipping", result.getJSONArray("postalAddresses").getJSONObject(0).getString("label"));
        assertFalse(result.getJSObject("birthday").has("year"));
        assertEquals(2, result.getJSObject("birthday").getInteger("month").intValue());
        assertEquals(29, result.getJSObject("birthday").getInteger("day").intValue());
    }

    @Test
    public void ignoresUnsupportedAndMalformedRows() throws Exception {
        List<Map<String, Object>> rows = new ArrayList<>();
        rows.add(row("vnd.example/unknown", "data1", "private"));
        rows.add(row(Event.CONTENT_ITEM_TYPE, "data1", "2023-02-29", "data2", Event.TYPE_BIRTHDAY));
        rows.add(row(Photo.CONTENT_ITEM_TYPE, "data15", "not bytes"));

        JSObject result = PickedContactRows.map(rows);

        assertEquals(0, result.getJSONArray("phones").length());
        assertEquals(0, result.getJSONArray("emails").length());
        assertEquals(0, result.getJSONArray("postalAddresses").length());
        assertEquals(0, result.getJSONArray("urls").length());
        assertFalse(result.has("birthday"));
        assertFalse(result.has("image"));
    }

    private static Map<String, Object> row(String mime, Object... values) {
        Map<String, Object> row = new HashMap<>();
        row.put("mimetype", mime);
        for (int index = 0; index < values.length; index += 2) {
            row.put((String) values[index], values[index + 1]);
        }
        return row;
    }
}
