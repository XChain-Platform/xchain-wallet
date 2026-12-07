// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation

enum BalancesLayout {
    static let rowLimit = 50
    static let listRowPitch: CGFloat = 43
    // Match the gap the watchOS List puts between rows (it has no row spacing setting).
    static let listSystemRowSpacing: CGFloat = 5
    static let listRowHeight: CGFloat = listRowPitch - listSystemRowSpacing
    static let listRowTrailingInset: CGFloat = 3
    // Large enough to read at a glance on the clock line; long totals still scale down to fit.
    static let headerTotalSize: CGFloat = 20
    // Match the approved coin layout, which shows the total at 0.7 of the earlier 15 point list size.
    static let coinHeaderTotalSize: CGFloat = 10.5
    static let listGlowWidth: CGFloat = 44

    enum Item: Equatable {
        case request
        case row(Int)
        case moreOnPhone
        case empty
    }

    static func items(rowCount: Int, hasRequest: Bool, capped: Bool) -> [Item] {
        var items: [Item] = []

        if hasRequest {
            items.append(.request)
        }

        let listedRowCount = min(max(rowCount, 0), rowLimit)
        if listedRowCount == 0 {
            items.append(.empty)
            return items
        }

        items.append(contentsOf: (0..<listedRowCount).map(Item.row))
        if capped {
            items.append(.moreOnPhone)
        }

        return items
    }

    static func textKey(_ item: Item) -> String? {
        switch item {
        case .request:
            return "w1.requestWaiting"
        case .moreOnPhone:
            return "state.moreOnPhone"
        case .empty:
            return "w1.empty"
        case .row:
            return nil
        }
    }

    static func headerKey(fiatMode: Bool) -> String? {
        fiatMode ? nil : "w1.title"
    }

    static func amountCell(
        fiatMode: Bool,
        amountText: String,
        fiatText: String,
        noPrice: Bool
    ) -> (primary: String, secondary: String?) {
        guard fiatMode else {
            return (primary: amountText, secondary: nil)
        }

        return (
            primary: fiatText,
            secondary: noPrice ? amountText : nil
        )
    }
}
