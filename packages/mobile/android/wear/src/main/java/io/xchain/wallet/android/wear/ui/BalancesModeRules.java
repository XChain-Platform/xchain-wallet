// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

package io.xchain.wallet.android.wear.ui;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Balances list and coin mode rules, ported from the Apple Watch BalancesModeRules.swift.
 * The round-screen geometry is Wear-only: a straight strip of five chips cannot sit low on a
 * round face without the outer chips running off the edge, so on round screens the chips follow
 * an arc inside the bezel instead.
 */
public final class BalancesModeRules {
    public enum Mode {
        LIST,
        COIN
    }

    public static final int CROWN_STEP = 1;
    public static final int STRIP_WIDTH = 5;
    public static final double STRIP_HEIGHT = 38.0;
    public static final double STRIP_BOTTOM_SAFE_INSET = 4.0;
    public static final double STRIP_EDGE_INSET = 18.0;
    public static final double SLOT_WIDTH = 32.0;
    public static final double SLOT_SPACING = 10.0;
    public static final double CHIP_DIAMETER = 22.0;
    public static final double SELECTED_CHIP_DIAMETER = 28.0;
    /** The white ring sits 3 dp outside the selected chip and is 2 dp wide. */
    public static final double RING_RADIUS = (SELECTED_CHIP_DIAMETER + 3 * 2 + 2) / 2;
    public static final double COIN_ART_LARGEST_DIAMETER = 88.0;
    public static final double COIN_ART_COMPACT_DIAMETER = 76.0;
    public static final double COIN_ART_MINIMUM_DIAMETER = 40.0;
    /** Name, amount and position lines under the coin art (the Apple Watch's 57 pt plus Wear line height). */
    public static final double COIN_TEXT_HEIGHT = 62.0;
    /** Space kept between a ringed chip and the round edge. */
    public static final double ROUND_EDGE_MARGIN = 4.0;
    /** Distance between neighbouring chip centres along the arc. */
    public static final double ARC_PITCH = 34.0;
    /** Rotary scroll per coin when the device reports no scroll factor: Android's 64 dp unit. */
    public static final double ROTARY_STEP_DP = 64.0;

    private BalancesModeRules() {}

    public static int step(int index, int count, int delta) {
        if (count <= 0) {
            return 0;
        }
        return Math.min(Math.max(index + delta, 0), count - 1);
    }

    public static List<Integer> stripWindow(int index, int count, int width) {
        if (count <= 0 || width <= 0) {
            return Collections.emptyList();
        }
        int visible = Math.min(count, width);
        int safeIndex = Math.min(Math.max(index, 0), count - 1);
        int start = Math.min(Math.max(safeIndex - visible / 2, 0), count - visible);
        List<Integer> window = new ArrayList<>(visible);
        for (int i = start; i < start + visible; i++) {
            window.add(i);
        }
        return Collections.unmodifiableList(window);
    }

    public static double stripSlotX(
            int slot,
            int selected,
            int visible,
            double slotWidth,
            double slotSpacing,
            double screenWidth) {
        if (visible <= 0 || slotWidth <= 0 || screenWidth <= 0) {
            return 0;
        }
        int safeSlot = Math.min(Math.max(slot, 0), visible - 1);
        int safeSelected = Math.min(Math.max(selected, 0), visible - 1);
        double halfSlot = Math.min(slotWidth / 2, screenWidth / 2);
        double availableSpan = Math.max(screenWidth - halfSlot * 2, 0);
        double pitch = visible > 1
                ? Math.min(slotWidth + Math.max(slotSpacing, 0), availableSpan / (visible - 1))
                : 0;
        double minimumStart = halfSlot;
        double maximumStart = screenWidth - halfSlot - (visible - 1) * pitch;
        double idealStart = screenWidth / 2 - safeSelected * pitch;
        double start = Math.min(Math.max(idealStart, minimumStart), maximumStart);
        return start + safeSlot * pitch;
    }

    /** Top and bottom of the strip band on a square screen. */
    public static double[] stripFrame(double screenHeight) {
        double bottom = Math.max(screenHeight - STRIP_BOTTOM_SAFE_INSET, 0);
        double top = Math.max(bottom - STRIP_HEIGHT, 0);
        return new double[] {top, bottom};
    }

    public static int coinIndex(Integer listPosition, int count) {
        if (count <= 0) {
            return 0;
        }
        int position = listPosition == null ? 0 : listPosition;
        return Math.min(Math.max(position, 0), count - 1);
    }

    public static int listPosition(int coinIndex) {
        return Math.max(coinIndex, 0);
    }

    /** Radius of the circle the strip chips sit on, inside a round screen of this diameter. */
    public static double arcRadius(double diameter) {
        return Math.max(diameter / 2 - RING_RADIUS - ROUND_EDGE_MARGIN, 0);
    }

    /**
     * Centre of chip slot {@code slot} of {@code visible} on a round screen, as {x, y} from the
     * screen's top-left corner. Slots are spread evenly around the bottom of the face.
     */
    public static double[] arcSlotCenter(int slot, int visible, double diameter) {
        double radius = arcRadius(diameter);
        if (visible <= 0 || radius <= 0) {
            return new double[] {diameter / 2, diameter / 2};
        }
        double stepRadians = ARC_PITCH / radius;
        double angle = (slot - (visible - 1) / 2.0) * stepRadians;
        double centre = diameter / 2;
        return new double[] {centre + radius * Math.sin(angle), centre + radius * Math.cos(angle)};
    }

    /** Outer radius of a strip chip: the ring for the selected chip, the disc plus 2 dp otherwise. */
    public static double chipRadius(boolean selected) {
        return selected ? RING_RADIUS : CHIP_DIAMETER / 2 + 2;
    }

    /**
     * Lowest y the coin text may reach on a round screen: just above any chip that sits under
     * the text column of half-width {@code textHalfWidth}.
     */
    public static double arcTextBottom(
            int visible, int selectedSlot, double diameter, double textHalfWidth) {
        double bottom = diameter;
        double centre = diameter / 2;
        for (int slot = 0; slot < visible; slot++) {
            double[] point = arcSlotCenter(slot, visible, diameter);
            double radius = chipRadius(slot == selectedSlot);
            if (Math.abs(point[0] - centre) - radius < textHalfWidth) {
                bottom = Math.min(bottom, point[1] - radius);
            }
        }
        return bottom;
    }

    /** Coin art diameter that fits between {@code top} and {@code bottom} with the coin text. */
    public static double coinArtDiameter(double width, double top, double bottom) {
        double widest = width < 210 ? COIN_ART_COMPACT_DIAMETER : COIN_ART_LARGEST_DIAMETER;
        double room = bottom - top - COIN_TEXT_HEIGHT - 3 * 2;
        return Math.min(widest, Math.max(room, COIN_ART_MINIMUM_DIAMETER));
    }

    /** Half the width of a round screen at height {@code y}; zero outside the circle. */
    public static double chordHalfWidth(double diameter, double y) {
        double radius = diameter / 2;
        double dy = Math.abs(y - radius);
        return dy >= radius ? 0 : Math.sqrt(radius * radius - dy * dy);
    }

    /**
     * Bottom content padding that lets the last list row scroll fully inside a round face: the
     * row's lower corners must sit where the face is at least {@code rowWidth} wide.
     */
    public static double listBottomPadding(double diameter, double rowWidth) {
        double radius = diameter / 2;
        double half = Math.min(rowWidth / 2, radius);
        double dy = Math.sqrt(radius * radius - half * half);
        return Math.max(radius - dy, 0);
    }

    /**
     * Converts rotary scroll into whole coin steps. Returns {steps, remainder}: positive scroll
     * (the crown turned to scroll down) moves to the next coin, as on the Apple Watch.
     */
    public static double[] rotarySteps(double accumulated, double delta, double stepPixels) {
        if (stepPixels <= 0) {
            return new double[] {0, 0};
        }
        double total = accumulated + delta;
        double steps = total >= 0 ? Math.floor(total / stepPixels) : Math.ceil(total / stepPixels);
        return new double[] {steps, total - steps * stepPixels};
    }
}
