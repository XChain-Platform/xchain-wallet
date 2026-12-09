// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.ui;

import io.xchain.wallet.android.wear.data.SnapshotReceive;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Receive page rules, ported from the Apple Watch ReceivePages.swift plus the round-face fit. */
public final class ReceivePages {
    public static final float COIN_LABEL_HEIGHT = 14f;
    public static final float CONTENT_SPACING = 4f;
    public static final int QUIET_ZONE_MODULES = 2;
    /** The coin label sits just under the time on a round face. */
    public static final float LABEL_TOP_FRACTION = 0.11f;

    private ReceivePages() {}

    /** Chains with an address, first entry per chain, in snapshot order. */
    public static List<SnapshotReceive> pages(List<SnapshotReceive> receive) {
        if (receive == null) {
            return Collections.emptyList();
        }
        Set<String> chainIds = new HashSet<>();
        List<SnapshotReceive> pages = new ArrayList<>();
        for (SnapshotReceive entry : receive) {
            if (entry.getChainId().trim().isEmpty() || entry.getAddress().trim().isEmpty()) {
                continue;
            }
            if (chainIds.add(entry.getChainId())) {
                pages.add(entry);
            }
        }
        return Collections.unmodifiableList(pages);
    }

    /** Square side on a rectangular face: as wide as the screen, as tall as the room left. */
    public static double qrSide(double availableWidth, double availableHeight) {
        return Math.max(Math.min(availableWidth, availableHeight), 0);
    }

    /**
     * Largest square, centred left to right with its top edge at {@code top}, whose four corners
     * stay inside a round face of this diameter.
     */
    public static double roundQrSide(double diameter, double top) {
        double r = diameter / 2;
        double above = r - top;
        if (above <= 0) {
            return 0;
        }
        double topHalf = Math.sqrt(Math.max(r * r - above * above, 0));
        double bottomHalf = (4 * above + Math.sqrt(Math.max(20 * r * r - 4 * above * above, 0))) / 10;
        return Math.max(2 * Math.min(topHalf, bottomHalf), 0);
    }
}
