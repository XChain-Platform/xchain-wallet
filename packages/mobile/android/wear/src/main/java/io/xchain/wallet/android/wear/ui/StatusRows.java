package io.xchain.wallet.android.wear.ui;

import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Objects;

/** The About screen's rows, as the Apple Watch StatusRows: one phone row under the facts. */
public final class StatusRows {
    public static final String TITLE_KEY = "w1.about";
    public static final String APP_NAME_KEY = "about.appName";
    public static final String VERSION_KEY = "state.version";
    public static final String PHONE_KEY = "about.phone";
    public static final String CONNECTED_KEY = "about.connected";
    public static final String NOT_CONNECTED_KEY = "about.notConnected";
    public static final String HIDE_AMOUNTS_KEY = "state.hideAmounts";

    public static final class Row {
        public final String labelKey;
        public final String valueKey;

        public Row(String labelKey, String valueKey) {
            this.labelKey = labelKey;
            this.valueKey = valueKey;
        }

        @Override
        public boolean equals(Object other) {
            if (this == other) {
                return true;
            }
            if (!(other instanceof Row)) {
                return false;
            }
            Row row = (Row) other;
            return Objects.equals(labelKey, row.labelKey) && Objects.equals(valueKey, row.valueKey);
        }

        @Override
        public int hashCode() {
            return Objects.hash(labelKey, valueKey);
        }

        @Override
        public String toString() {
            return "Row{labelKey='" + labelKey + "', valueKey='" + valueKey + "'}";
        }
    }

    private StatusRows() {}

    public static List<Row> rows(boolean reachable) {
        return Collections.singletonList(
                new Row(PHONE_KEY, reachable ? CONNECTED_KEY : NOT_CONNECTED_KEY));
    }

    /** The network line under the wallet name: the snapshot's network kind, capitalised. */
    public static String networkName(String kind) {
        if (kind == null || kind.trim().isEmpty()) {
            return "-";
        }
        String trimmed = kind.trim();
        return trimmed.substring(0, 1).toUpperCase(Locale.ROOT) + trimmed.substring(1).toLowerCase(Locale.ROOT);
    }
}
