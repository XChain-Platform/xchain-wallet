// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI
import XCTest
@testable import WatchApp

@MainActor
final class BalancesScreenTests: XCTestCase {
    func testRenderedBodyContainsOnlyHeaderTokenRowsAndGearMenu() {
        let screen = make(inbox: [item("alert", read: false)])
        let content = renderedContent(in: screen.listBody)

        XCTAssertTrue(content.typeNames.contains { $0.contains("DigitalCrown") })
        XCTAssertTrue(content.typeNames.contains { $0.contains("List") })
        XCTAssertTrue(content.typeNames.contains { $0.contains("NavigationLink") })
        XCTAssertEqual(Set(content.selections.map(\.id)), ["r1", "r2"])
        XCTAssertTrue(content.strings.contains("$8.00"))
        XCTAssertTrue(content.strings.contains("gearshape.fill"))
        XCTAssertTrue(content.strings.contains("circle.grid.2x2.fill"))
        XCTAssertTrue(content.strings.contains("w1.walletTotal"))
        XCTAssertTrue(content.strings.contains("w1.coins"))
        XCTAssertTrue(content.strings.contains("w1.showCoins"))
        XCTAssertFalse(content.strings.contains("bell"))
        XCTAssertFalse(content.strings.contains("qrcode"))
        XCTAssertFalse(content.strings.contains("info.circle"))
        XCTAssertFalse(content.strings.contains("w1.requestWaiting"))
        XCTAssertFalse(content.strings.contains("w1.refresh"))
        XCTAssertEqual(content.menuSelections.count, 1)
        XCTAssertEqual(BalancesScreen.crownStep, 1)
        XCTAssertEqual(screen.crownUpperBound, 1)
    }

    func testReturningToListScrollsToSelectedCoin() {
        let model = BalancesModeModel()
        let screen = make(rowCount: 8, modeModel: model)

        XCTAssertEqual(model.mode, .list)
        screen.toggleBalanceMode()
        XCTAssertEqual(model.mode, .coin)
        screen.selectCoin(at: 5)
        screen.toggleBalanceMode()
        XCTAssertEqual(model.mode, .list)

        let expected = BalancesModeRules.listPosition(forCoin: 5)
        XCTAssertEqual(model.listScrollTarget, expected)
        XCTAssertEqual(screen.listScrollBinding.wrappedValue, expected)
    }

    func testModeToggleKeepsTheNearestListPosition() {
        let model = BalancesModeModel(listScrollTarget: 4)
        let screen = make(rowCount: 8, modeModel: model)

        screen.toggleBalanceMode()

        XCTAssertEqual(model.selectedCoinIndex, 4)
        XCTAssertEqual(screen.modeTitleKey, "w1.list")
        XCTAssertEqual(screen.modeAccessibilityKey, "w1.showList")
        XCTAssertEqual(screen.modeIconName, "list.bullet")
    }

    func testHeaderIsNotInteractiveAndDoesNotChangeMode() throws {
        var recorded: [WatchUnitsMode] = []
        let screen = make(mode: .fiat, setMode: { recorded.append($0) })
        let header = try XCTUnwrap(screen.display.header)

        XCTAssertTrue(renderedButtons(in: screen.headerView(header)).isEmpty)
        XCTAssertTrue(recorded.isEmpty)
    }

    func testDisplayFollowsModeAndUsesSharedPresenterTypes() {
        let fiat: BalancesDisplay = make(mode: .fiat).display
        let units: BalancesDisplay = make(mode: .units).display
        let line: BalanceLine? = fiat.lines.first
        let text: BalanceText? = line?.primary

        XCTAssertEqual(fiat.lines.count, 2)
        XCTAssertEqual(text?.text, "$5.00")
        XCTAssertEqual(units.lines.first?.primary?.text, "1.5 BTC")
    }

    func testBannersRenderUnderTheClockLineHeader() {
        let base = make()
        let screen = BalancesScreen(
            snapshot: base.snapshot, mode: nil, phoneReachable: false, now: 1_000,
            setMode: { _ in }, open: { _ in }
        )
        let content = renderedContent(in: screen.listBody)

        XCTAssertFalse(screen.display.banners.isEmpty)
        for key in screen.display.banners {
            XCTAssertTrue(content.strings.contains(key), key)
        }
        XCTAssertGreaterThan(BalancesScreen.clockReserveWidth, 0)
        XCTAssertGreaterThan(BalancesScreen.headerLeadingInset, 7)
    }

    func testClockLineHeaderUsesALargerTotalAndTallTapTargets() {
        XCTAssertGreaterThan(BalancesLayout.headerTotalSize, 15)
        XCTAssertGreaterThan(BalancesScreen.headerControlDiameter, 24)
        XCTAssertGreaterThanOrEqual(BalancesScreen.headerControlHitHeight, 44)
        XCTAssertGreaterThanOrEqual(
            BalancesScreen.headerControlHitWidth, BalancesScreen.headerControlDiameter
        )
    }

    func testNilSnapshotRendersNoBalanceRows() {
        let screen = BalancesScreen(
            snapshot: nil, mode: nil, phoneReachable: true, now: nil,
            setMode: { _ in }, open: { _ in }
        )
        let content = renderedContent(in: screen.body)

        XCTAssertEqual(screen.display.banners, ["state.loading"])
        XCTAssertTrue(screen.rows.isEmpty)
        XCTAssertTrue(content.strings.contains("state.loading"))
        XCTAssertEqual(content.menuSelections.count, 1)
    }

    func testListRowPitchMatchesReference() {
        XCTAssertEqual(BalancesLayout.listRowPitch, 43)
        XCTAssertEqual(
            BalancesLayout.listRowHeight + BalancesLayout.listSystemRowSpacing,
            BalancesLayout.listRowPitch
        )
        XCTAssertGreaterThan(BalancesLayout.listRowHeight, 0)
        XCTAssertFalse(make(rowCount: 0).showsListGlow)
        XCTAssertTrue(make(rowCount: 2).showsListGlow)
    }

    private func renderedContent(in value: Any) -> (
        strings: Set<String>,
        selections: [BalanceSelection],
        menuSelections: [WatchMenuSelection],
        typeNames: Set<String>
    ) {
        var strings = Set<String>()
        var selections: [BalanceSelection] = []
        var menuSelections: [WatchMenuSelection] = []
        var typeNames = Set<String>()
        var visited = Set<ObjectIdentifier>()

        func visit(_ value: Any, depth: Int) {
            guard depth < 50 else { return }
            typeNames.insert(String(reflecting: type(of: value)))
            if let string = value as? String { strings.insert(string) }
            if let selection = value as? BalanceSelection { selections.append(selection) }
            if let selection = value as? WatchMenuSelection { menuSelections.append(selection) }

            let mirror = Mirror(reflecting: value)
            if mirror.displayStyle == .class {
                let identifier = ObjectIdentifier(value as AnyObject)
                guard visited.insert(identifier).inserted else { return }
            }
            for child in mirror.children { visit(child.value, depth: depth + 1) }
        }

        visit(value, depth: 0)
        return (strings, selections, menuSelections, typeNames)
    }

    private func renderedButtons(in value: Any) -> [Any] {
        var buttons: [Any] = []

        func visit(_ value: Any, depth: Int) {
            guard depth < 40 else { return }
            if String(reflecting: type(of: value)).hasPrefix("SwiftUI.Button<") {
                buttons.append(value)
                return
            }
            for child in Mirror(reflecting: value).children {
                visit(child.value, depth: depth + 1)
            }
        }

        visit(value, depth: 0)
        return buttons
    }

    private func make(
        mode: WatchUnitsMode? = nil,
        isTest: Bool = false,
        inbox: [SnapshotInboxItem] = [],
        rowCount: Int = 2,
        modeModel: BalancesModeModel = BalancesModeModel(),
        setMode: @escaping (WatchUnitsMode) -> Void = { _ in },
        open: @escaping (WatchScreen) -> Void = { _ in }
    ) -> BalancesScreen {
        BalancesScreen(
            snapshot: snapshot(isTest: isTest, inbox: inbox, rowCount: rowCount),
            mode: mode,
            phoneReachable: true,
            now: 1_000,
            setMode: setMode,
            open: open,
            modeModel: modeModel
        )
    }

    private func item(_ id: String, read: Bool) -> SnapshotInboxItem {
        SnapshotInboxItem(
            id: id, family: "messages", kind: "k", title: "t", body: "b", at: 1, read: read
        )
    }

    private func snapshot(
        isTest: Bool,
        inbox: [SnapshotInboxItem],
        rowCount: Int = 2
    ) -> Snapshot {
        let fixtureRows = (0..<rowCount).map { index in
            let number = index + 1
            return row(
                id: "r\(number)",
                name: index == 0 ? "Bitcoin" : index == 1 ? "Litecoin" : "Coin \(number)",
                tick: index == 0 ? "BTC" : index == 1 ? "LTC" : "C\(number)",
                amount: index == 0 ? "1.5 BTC" : index == 1 ? "2 LTC" : "\(number) C\(number)",
                fiat: index == 0 ? "$5.00" : index == 1 ? "$3.00" : "$\(number).00"
            )
        }
        return Snapshot(
            v: 1, builtAt: 1_000, balancesAt: 1_000, pricesAt: 1_000, session: "unlocked",
            network: SnapshotNetwork(kind: isTest ? "testnet" : "mainnet", isTest: isTest),
            fiatCode: "USD", hidden: false, unitDefault: "fiat", walletName: "w",
            totals: SnapshotTotals(fiatText: "$8.00", unitsText: "3.5 coins"),
            rows: fixtureRows,
            capped: false, receive: [], inbox: inbox,
            request: Request(
                id: "q", kind: .request, iconHash: "", sentence: "s",
                amountText: "1", expiresAt: nil
            ),
            settings: SnapshotSettings(showTotal: true, enabled: true)
        )
    }

    private func row(
        id: String, name: String, tick: String, amount: String, fiat: String
    ) -> SnapshotRow {
        SnapshotRow(
            id: id, chainId: "\(tick.lowercased())-mainnet", tick: tick, displayName: name,
            amountText: amount, fiatText: fiat, noPrice: false, pendingText: "",
            unavailable: false, iconHash: "", tickerColor: "#F7931A", hasDetail: true
        )
    }
}
