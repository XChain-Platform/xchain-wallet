// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import XCTest
@testable import WatchApp

@MainActor
final class BalancesModeRulesTests: XCTestCase {
    func testStepClampsAtBothEndsAndMovesInTheMiddle() {
        XCTAssertEqual(BalancesModeRules.step(index: 0, count: 50, delta: -1), 0)
        XCTAssertEqual(BalancesModeRules.step(index: 49, count: 50, delta: 1), 49)
        XCTAssertEqual(BalancesModeRules.step(index: 24, count: 50, delta: 1), 25)
        XCTAssertEqual(BalancesModeRules.step(index: 24, count: 50, delta: -1), 23)
    }

    func testCrownUpMeansNextCoin() {
        XCTAssertEqual(BalancesCoinMode.crownStep, 1)
        XCTAssertEqual(BalancesModeRules.step(index: 5, count: 50, delta: 1), 6)
    }

    func testStripWindowAcrossFiftyCoins() {
        XCTAssertEqual(BalancesModeRules.stripWindow(index: 0, count: 50), Array(0...6))
        XCTAssertEqual(BalancesModeRules.stripWindow(index: 25, count: 50), Array(22...28))
        XCTAssertEqual(BalancesModeRules.stripWindow(index: 49, count: 50), Array(43...49))
    }

    func testStripWindowShowsAllThreeCoins() {
        XCTAssertEqual(BalancesModeRules.stripWindow(index: 0, count: 3), [0, 1, 2])
        XCTAssertEqual(BalancesModeRules.stripWindow(index: 1, count: 3), [0, 1, 2])
        XCTAssertEqual(BalancesModeRules.stripWindow(index: 2, count: 3), [0, 1, 2])
    }

    func testStripSlotsStayOnScreen() throws {
        let slotWidth = 26.0
        let screenWidth = 176.0

        for selectedIndex in [0, 1, 2, 25, 48, 49] {
            let visible = BalancesModeRules.stripWindow(
                index: selectedIndex,
                count: 50,
                width: 7
            )
            let selectedSlot = try XCTUnwrap(visible.firstIndex(of: selectedIndex))
            let centers = visible.indices.map { slot in
                BalancesModeRules.stripSlotX(
                    slot: slot,
                    selected: selectedSlot,
                    visible: visible.count,
                    slotWidth: slotWidth,
                    screenWidth: screenWidth
                )
            }

            for center in centers {
                XCTAssertGreaterThanOrEqual(center - slotWidth / 2, 0)
                XCTAssertLessThanOrEqual(center + slotWidth / 2, screenWidth)
            }

            if selectedIndex == 25 {
                XCTAssertEqual(centers[selectedSlot], screenWidth / 2, accuracy: 0.001)
            }
        }

        let startCenters = stripCenters(
            selectedIndex: 0,
            slotWidth: slotWidth,
            screenWidth: screenWidth
        )
        let endCenters = stripCenters(
            selectedIndex: 49,
            slotWidth: slotWidth,
            screenWidth: screenWidth
        )
        XCTAssertEqual(startCenters[0], slotWidth / 2, accuracy: 0.001)
        XCTAssertEqual(endCenters[6], screenWidth - slotWidth / 2, accuracy: 0.001)
    }

    func testStripShowsFiveChipsAboveBottomEdge() throws {
        let slotWidth = 32.0
        let screenWidth = 176.0
        let screenHeight = 215.0

        for selectedIndex in [0, 2, 25, 49] {
            let visible = BalancesModeRules.stripWindow(
                index: selectedIndex,
                count: 50,
                width: 5
            )
            XCTAssertEqual(visible.count, 5)

            let selectedSlot = try XCTUnwrap(visible.firstIndex(of: selectedIndex))
            for slot in visible.indices {
                let center = BalancesModeRules.stripSlotX(
                    slot: slot,
                    selected: selectedSlot,
                    visible: visible.count,
                    slotWidth: slotWidth,
                    screenWidth: screenWidth
                )
                XCTAssertGreaterThanOrEqual(center - slotWidth / 2, 0)
                XCTAssertLessThanOrEqual(center + slotWidth / 2, screenWidth)
            }

            let stripFrame = BalancesModeRules.stripFrame(screenHeight: screenHeight)
            XCTAssertLessThanOrEqual(
                stripFrame.upperBound,
                screenHeight - BalancesModeRules.stripBottomSafeInset
            )
        }
    }

    func testStripClearsRoundedBottomEdge() {
        // Use the coin area measured on the 46 mm simulator (204 x 181.5 pt from x 2, y 66.5).
        let areaX = 2.0, areaTop = 66.5, width = 204.0, height = 181.5, screenBottom = 248.0
        let stripFrame = BalancesModeRules.stripFrame(screenHeight: height)
        let ringRadius = (28.0 + 3 * 2 + 2) / 2
        let chipCentreY = areaTop + (stripFrame.lowerBound + stripFrame.upperBound) / 2

        XCTAssertGreaterThanOrEqual(stripFrame.upperBound - stripFrame.lowerBound, ringRadius * 2)
        XCTAssertLessThan(chipCentreY + ringRadius, screenBottom)
        // Compare with the screen mask, where a ringed chip at y 225 needs its centre at x 34.5 or more.
        XCTAssertEqual(chipCentreY, 225, accuracy: 0.5)
        let edgeChipCentreX = areaX + BalancesModeRules.stripEdgeInset + 32.0 / 2
        XCTAssertGreaterThanOrEqual(edgeChipCentreX, 34.5)
        XCTAssertLessThanOrEqual(areaX + width - BalancesModeRules.stripEdgeInset - 32.0 / 2, 208 - 34.5)
        XCTAssertGreaterThanOrEqual(
            BalancesModeRules.coinArtDiameter(width: width, height: height),
            76
        )
    }

    func testCoinArtShrinksSoArtTextAndStripFitTheScreen() {
        for (width, height) in [(176.0, 150.0), (204.0, 175.5), (205.0, 184.5), (204.0, 400.0)] {
            let diameter = BalancesModeRules.coinArtDiameter(width: width, height: height)
            let strip = BalancesModeRules.stripFrame(screenHeight: height)
            let stack = diameter
                + BalancesModeRules.coinTextHeight
                + 3 * BalancesModeRules.coinStackSpacing
            let widest = width < 190
                ? BalancesModeRules.coinArtCompactDiameter
                : BalancesModeRules.coinArtLargestDiameter

            XCTAssertLessThanOrEqual(diameter, widest)
            XCTAssertGreaterThanOrEqual(diameter, BalancesModeRules.coinArtMinimumDiameter)
            if diameter > BalancesModeRules.coinArtMinimumDiameter {
                XCTAssertLessThanOrEqual(stack, strip.lowerBound + 0.001)
            }
        }
        XCTAssertEqual(
            BalancesModeRules.coinArtDiameter(width: 204, height: 400),
            BalancesModeRules.coinArtLargestDiameter
        )
    }

    func testKeepYourPlaceRoundTrip() {
        let coin = BalancesModeRules.coinIndex(forListPosition: 17, count: 50)
        XCTAssertEqual(coin, 17)
        XCTAssertEqual(BalancesModeRules.listPosition(forCoin: coin), 17)
    }

    private func stripCenters(
        selectedIndex: Int,
        slotWidth: Double,
        screenWidth: Double
    ) -> [Double] {
        let visible = BalancesModeRules.stripWindow(index: selectedIndex, count: 50, width: 7)
        let selectedSlot = visible.firstIndex(of: selectedIndex) ?? 0
        return visible.indices.map { slot in
            BalancesModeRules.stripSlotX(
                slot: slot,
                selected: selectedSlot,
                visible: visible.count,
                slotWidth: slotWidth,
                screenWidth: screenWidth
            )
        }
    }
}
