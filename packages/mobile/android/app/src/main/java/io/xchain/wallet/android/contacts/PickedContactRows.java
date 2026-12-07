/*
 * Copyright © 2025–2026 Dankest, LLC
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

package io.xchain.wallet.android.contacts;

import android.provider.ContactsContract.CommonDataKinds.Email;
import android.provider.ContactsContract.CommonDataKinds.Event;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import android.provider.ContactsContract.CommonDataKinds.Photo;
import android.provider.ContactsContract.CommonDataKinds.StructuredName;
import android.provider.ContactsContract.CommonDataKinds.StructuredPostal;
import android.provider.ContactsContract.CommonDataKinds.Website;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.time.DateTimeException;
import java.time.LocalDate;
import java.time.MonthDay;
import java.util.Base64;
import java.util.List;
import java.util.Map;

public final class PickedContactRows {
    private PickedContactRows() {}

    public static JSObject map(List<? extends Map<String, ?>> rows) {
        JSObject picked = new JSObject();
        JSArray phones = new JSArray();
        JSArray emails = new JSArray();
        JSArray addresses = new JSArray();
        JSArray urls = new JSArray();
        for (Map<String, ?> row : rows) {
            String mime = text(row, "mimetype");
            if (StructuredName.CONTENT_ITEM_TYPE.equals(mime)) picked.put("name", text(row, "data1"));
            else if (Phone.CONTENT_ITEM_TYPE.equals(mime)) phones.put(point(row, phoneType(row), "data1"));
            else if (Email.CONTENT_ITEM_TYPE.equals(mime)) emails.put(point(row, emailType(row), "data1"));
            else if (StructuredPostal.CONTENT_ITEM_TYPE.equals(mime)) addresses.put(address(row));
            else if (Website.CONTENT_ITEM_TYPE.equals(mime)) urls.put(text(row, "data1"));
            else if (Event.CONTENT_ITEM_TYPE.equals(mime) && number(row, "data2") == Event.TYPE_BIRTHDAY) {
                JSObject birthday = birthday(text(row, "data1"));
                if (birthday != null) picked.put("birthday", birthday);
            } else if (Photo.CONTENT_ITEM_TYPE.equals(mime) && row.get("data15") instanceof byte[]) {
                byte[] bytes = (byte[]) row.get("data15");
                picked.put("image", new JSObject()
                        .put("type", imageType(bytes))
                        .put("base64", Base64.getEncoder().encodeToString(bytes)));
            }
        }
        picked.put("phones", phones);
        picked.put("emails", emails);
        picked.put("postalAddresses", addresses);
        picked.put("urls", urls);
        return picked;
    }

    private static JSObject point(Map<String, ?> row, String label, String valueKey) {
        return new JSObject().put("label", label).put("value", text(row, valueKey));
    }

    private static JSObject address(Map<String, ?> row) {
        return new JSObject()
                .put("label", postalType(row))
                .put("street", text(row, "data4"))
                .put("extended", text(row, "data6"))
                .put("locality", text(row, "data7"))
                .put("region", text(row, "data8"))
                .put("postalCode", text(row, "data9"))
                .put("country", text(row, "data10"));
    }

    private static String phoneType(Map<String, ?> row) {
        switch (number(row, "data2")) {
            case Phone.TYPE_MOBILE: return "mobile";
            case Phone.TYPE_HOME: return "home";
            case Phone.TYPE_WORK: return "work";
            case Phone.TYPE_CUSTOM: return customType(row);
            default: return "other";
        }
    }

    private static String emailType(Map<String, ?> row) {
        switch (number(row, "data2")) {
            case Email.TYPE_MOBILE: return "mobile";
            case Email.TYPE_HOME: return "home";
            case Email.TYPE_WORK: return "work";
            case Email.TYPE_CUSTOM: return customType(row);
            default: return "other";
        }
    }

    private static String postalType(Map<String, ?> row) {
        switch (number(row, "data2")) {
            case StructuredPostal.TYPE_HOME: return "home";
            case StructuredPostal.TYPE_WORK: return "work";
            case StructuredPostal.TYPE_CUSTOM: return customType(row);
            default: return "other";
        }
    }

    private static String customType(Map<String, ?> row) {
        String label = text(row, "data3");
        return label.isEmpty() ? "custom" : label;
    }

    private static JSObject birthday(String value) {
        try {
            if (value.matches("\\d{4}-\\d{2}-\\d{2}")) {
                LocalDate date = LocalDate.parse(value);
                return new JSObject().put("year", date.getYear())
                        .put("month", date.getMonthValue()).put("day", date.getDayOfMonth());
            }
            if (value.matches("--\\d{2}-\\d{2}")) {
                MonthDay date = MonthDay.parse(value);
                return new JSObject().put("month", date.getMonthValue()).put("day", date.getDayOfMonth());
            }
        } catch (DateTimeException ignored) {
            return null;
        }
        return null;
    }

    private static String imageType(byte[] bytes) {
        if (bytes.length >= 8 && bytes[0] == (byte) 0x89 && bytes[1] == 'P') return "image/png";
        if (bytes.length >= 6 && bytes[0] == 'G' && bytes[1] == 'I') return "image/gif";
        if (bytes.length >= 12 && bytes[0] == 'R' && bytes[8] == 'W') return "image/webp";
        return "image/jpeg";
    }

    private static int number(Map<String, ?> row, String key) {
        Object value = row.get(key);
        if (value instanceof Number) return ((Number) value).intValue();
        try { return Integer.parseInt(String.valueOf(value)); }
        catch (NumberFormatException error) { return -1; }
    }

    private static String text(Map<String, ?> row, String key) {
        Object value = row.get(key);
        return value == null ? "" : String.valueOf(value);
    }
}
