// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation
import Observation

enum BalancesModeRules: Equatable {
    case list
    case coin

    static let stripHeight = 38.0
    // Lift the chip row off the screen edge (the band itself still reaches the edge).
    static let stripBottomSafeInset = 4.0
    // Pull the outer chips in so a ringed chip clears the rounded bottom corners.
    static let stripEdgeInset = 18.0
    static let coinArtLargestDiameter = 88.0
    static let coinArtCompactDiameter = 76.0
    static let coinArtMinimumDiameter = 40.0
    static let coinTextHeight = 57.0
    static let coinStackSpacing = 0.0

    static func step(index: Int, count: Int, delta: Int) -> Int {
        guard count > 0 else { return 0 }
        return min(max(index + delta, 0), count - 1)
    }

    static func stripWindow(index: Int, count: Int, width: Int = 7) -> [Int] {
        guard count > 0, width > 0 else { return [] }
        let visibleCount = min(count, width)
        let safeIndex = min(max(index, 0), count - 1)
        let start = min(max(safeIndex - visibleCount / 2, 0), count - visibleCount)
        return Array(start..<(start + visibleCount))
    }

    static func stripSlotX(
        slot: Int,
        selected: Int,
        visible: Int,
        slotWidth: Double,
        slotSpacing: Double = 0,
        screenWidth: Double
    ) -> Double {
        guard visible > 0, slotWidth > 0, screenWidth > 0 else { return 0 }
        let safeSlot = min(max(slot, 0), visible - 1)
        let safeSelected = min(max(selected, 0), visible - 1)
        let halfSlot = min(slotWidth / 2, screenWidth / 2)
        let availableSpan = max(screenWidth - halfSlot * 2, 0)
        let pitch = visible > 1
            ? min(slotWidth + max(slotSpacing, 0), availableSpan / Double(visible - 1))
            : 0
        let minimumStart = halfSlot
        let maximumStart = screenWidth - halfSlot - Double(visible - 1) * pitch
        let idealStart = screenWidth / 2 - Double(safeSelected) * pitch
        let start = min(max(idealStart, minimumStart), maximumStart)
        return start + Double(safeSlot) * pitch
    }

    static func stripFrame(
        screenHeight: Double,
        bottomSafeInset: Double = stripBottomSafeInset
    ) -> ClosedRange<Double> {
        let safeInset = max(bottomSafeInset, stripBottomSafeInset)
        let bottom = max(screenHeight - safeInset, 0)
        let top = max(bottom - stripHeight, 0)
        return top...bottom
    }

    // Shrink the coin art so the art, its text and the strip fit above the strip's clearance.
    static func coinArtDiameter(width: Double, height: Double) -> Double {
        let widest = width < 190 ? coinArtCompactDiameter : coinArtLargestDiameter
        let room = stripFrame(screenHeight: height).lowerBound
            - 3 * coinStackSpacing
            - coinTextHeight
        return min(widest, max(room, coinArtMinimumDiameter))
    }

    static func coinIndex(forListPosition position: Int?, count: Int) -> Int {
        guard count > 0 else { return 0 }
        return min(max(position ?? 0, 0), count - 1)
    }

    static func listPosition(forCoin index: Int) -> Int {
        max(index, 0)
    }
}

@Observable
final class BalancesModeModel {
    var mode: BalancesModeRules
    var selectedCoinIndex: Int
    var listCrownDetent: Int
    var coinCrownDetent: Int
    var listScrollTarget: Int?

    init(
        mode: BalancesModeRules = .list,
        selectedCoinIndex: Int = 0,
        listCrownDetent: Int = 0,
        coinCrownDetent: Int = 0,
        listScrollTarget: Int? = nil
    ) {
        self.mode = mode
        self.selectedCoinIndex = selectedCoinIndex
        self.listCrownDetent = listCrownDetent
        self.coinCrownDetent = coinCrownDetent
        self.listScrollTarget = listScrollTarget
    }

#if DEBUG
    // Listing screenshots only: `-WatchStartScreen coins` opens Balances in coin
    // view, the same state the Coins/List header button sets. Compiled out of Release.
    static func launchDefault() -> BalancesModeModel {
        let args = ProcessInfo.processInfo.arguments
        if let at = args.firstIndex(of: "-WatchStartScreen"), args.indices.contains(at + 1),
           args[at + 1] == "coins" {
            return BalancesModeModel(mode: .coin)
        }
        return BalancesModeModel()
    }
#else
    static func launchDefault() -> BalancesModeModel { BalancesModeModel() }
#endif
}
