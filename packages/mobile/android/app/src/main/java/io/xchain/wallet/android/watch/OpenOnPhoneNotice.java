/*
 * Copyright © 2025-2026 Dankest, LLC
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

package io.xchain.wallet.android.watch;

import android.app.ActivityManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONObject;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;

public final class OpenOnPhoneNotice {

    public static final String FALLBACK_TITLE = "Open on phone";
    public static final String NOTICE_TAG = "watch-open-on-phone";
    public static final String EXTRA_ROUTE = "xc_watch_open_route";

    private static final String EXTRA_CONSUMED = "xc_watch_open_consumed";
    private static final String CHANNEL_ID = "xc_watch_open_on_phone";
    private static final String CONFIG_FILE = "activity-check.json";
    private static final int NOTICE_ID = 1;

    private OpenOnPhoneNotice() {}

    public static String route(JSONObject value) {
        if (value == null) return null;
        Object route = value.opt("route");
        return route instanceof String && !((String) route).trim().isEmpty()
                ? (String) route : null;
    }

    public static boolean shouldPostNotice(String kind, boolean appInForeground) {
        return "openOnPhone".equals(kind) && !appInForeground;
    }

    public static String title(String storedTitle) {
        if (storedTitle == null) return FALLBACK_TITLE;
        String title = storedTitle.trim();
        return title.isEmpty() ? FALLBACK_TITLE : title;
    }

    public static String routeFromExtra(String extra) {
        return extra == null || extra.trim().isEmpty() ? null : extra;
    }

    static boolean appInForeground() {
        ActivityManager.RunningAppProcessInfo state = new ActivityManager.RunningAppProcessInfo();
        ActivityManager.getMyMemoryState(state);
        return state.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND;
    }

    static String takeRoute(Intent intent) {
        if (intent == null || intent.getBooleanExtra(EXTRA_CONSUMED, false)) return null;
        String route = routeFromExtra(intent.getStringExtra(EXTRA_ROUTE));
        if (route != null) intent.putExtra(EXTRA_CONSUMED, true);
        return route;
    }

    static void post(Context context, String route) {
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (launch == null) return;
        launch.putExtra(EXTRA_ROUTE, route);
        PendingIntent pending = PendingIntent.getActivity(
                context,
                NOTICE_ID,
                launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String title = title(storedTitle(context));
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        manager.createNotificationChannel(new NotificationChannel(
                CHANNEL_ID, FALLBACK_TITLE, NotificationManager.IMPORTANCE_DEFAULT));
        int icon = context.getApplicationInfo().icon;
        if (icon == 0) icon = android.R.drawable.stat_notify_sync_noanim;
        try {
            NotificationManagerCompat.from(context).notify(
                    NOTICE_TAG,
                    NOTICE_ID,
                    new NotificationCompat.Builder(context, CHANNEL_ID)
                            .setSmallIcon(icon)
                            .setContentTitle(title)
                            .setContentIntent(pending)
                            .setAutoCancel(true)
                            .setLocalOnly(true)
                            .build());
        } catch (SecurityException ignored) {}
    }

    private static String storedTitle(Context context) {
        try {
            File file = new File(context.getFilesDir(), CONFIG_FILE);
            if (!file.isFile()) return null;
            String json = new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8);
            Object value = new JSONObject(json).opt("openOnPhoneTitle");
            return value instanceof String ? (String) value : null;
        } catch (Exception ignored) {
            return null;
        }
    }
}
