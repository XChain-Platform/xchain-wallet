// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI
import XCTest
@testable import WatchApp

@MainActor
final class WatchMenuScreenTests: XCTestCase {
    func testRowsOpenDestinationsShowCountsAndUseAbout() {
        var opened: [WatchScreen] = []
        let screen = make(open: { opened.append($0) })
        let content = renderedContent(in: screen.body)
        let buttons = renderedButtons(in: screen.body)

        XCTAssertTrue(content.strings.contains("Daily wallet"))
        XCTAssertTrue(content.strings.contains("w1.menu"))
        XCTAssertTrue(content.strings.contains("w1.receive"))
        XCTAssertTrue(content.strings.contains("w3.title"))
        XCTAssertTrue(content.strings.contains("w1.requests"))
        XCTAssertTrue(content.strings.contains("w1.amounts"))
        XCTAssertTrue(content.strings.contains("w1.fiat"))
        XCTAssertTrue(content.strings.contains("w1.about"))
        XCTAssertTrue(content.strings.contains("info.circle.fill"))
        XCTAssertTrue(content.strings.contains("2"))
        XCTAssertTrue(content.strings.contains("1"))
        XCTAssertTrue(content.typeNames.contains { $0.hasSuffix(".MenuRowIcon") })
        XCTAssertFalse(content.typeNames.contains { $0.hasPrefix("SwiftUI.Menu<") })
        XCTAssertEqual(buttons.count, 4)
        for button in buttons {
            XCTAssertTrue(invokeAction(in: button))
        }

        XCTAssertEqual(opened, [.alertDetail, .receive, .alerts, .status])
    }

    func testHidesRequestsWithoutWaitingWork() {
        let screen = make(waitingCount: 0)
        let content = renderedContent(in: screen.body)

        XCTAssertFalse(content.strings.contains("w1.requests"))
        XCTAssertEqual(renderedButtons(in: screen.body).count, 3)
    }

    func testAmountsChoiceUsesFiatAndUnitsRows() {
        var modes: [WatchUnitsMode] = []
        let screen = AmountsChoiceScreen(
            mode: .fiat,
            isTestNetwork: false,
            setMode: { modes.append($0) }
        )
        let content = renderedContent(in: screen.body)
        let buttons = renderedButtons(in: screen.body)

        XCTAssertTrue(content.strings.contains("w1.showAmountsIn"))
        XCTAssertTrue(content.strings.contains("w1.fiat"))
        XCTAssertTrue(content.strings.contains("w1.units"))
        XCTAssertFalse(content.strings.contains("w1.usd"))
        XCTAssertEqual(buttons.count, 2)
        for button in buttons {
            XCTAssertTrue(invokeAction(in: button))
        }
        XCTAssertEqual(modes, [.units])
    }

    func testTestNetworkRejectsFiatAndShowsExplanation() {
        var modes: [WatchUnitsMode] = []
        let screen = AmountsChoiceScreen(
            mode: .units,
            isTestNetwork: true,
            setMode: { modes.append($0) }
        )
        let content = renderedContent(in: screen.body)

        screen.select(.fiat)
        XCTAssertTrue(modes.isEmpty)
        XCTAssertFalse(screen.canSelect(.fiat))
        XCTAssertTrue(screen.canSelect(.units))
        XCTAssertTrue(content.strings.contains("w1.noFiatTestNetworks"))
    }

    func testLabelsIncludeCountsAndLocalizedControlNames() {
        let screen = make()
        let amounts = AmountsChoiceScreen(mode: .fiat, isTestNetwork: false, setMode: { _ in })

        XCTAssertEqual(screen.controlLabel("w1.receive"), "Receive")
        XCTAssertEqual(screen.countLabel("w3.title", count: 2), "Alerts, 2")
        XCTAssertEqual(screen.countLabel("w1.requests", count: 1), "Requests, 1")
        XCTAssertEqual(screen.controlLabel("w1.amounts"), "Amounts")
        XCTAssertEqual(screen.controlLabel(WatchMenuScreen.aboutKey), "About")
        XCTAssertEqual(amounts.controlLabel(AmountsChoiceScreen.fiatKey), "Fiat")
        XCTAssertEqual(amounts.controlLabel(AmountsChoiceScreen.unitsKey), "Units")
    }

    private func make(
        mode: WatchUnitsMode = .fiat,
        isTestNetwork: Bool = false,
        waitingCount: Int = 1,
        setMode: @escaping (WatchUnitsMode) -> Void = { _ in },
        open: @escaping (WatchScreen) -> Void = { _ in }
    ) -> WatchMenuScreen {
        WatchMenuScreen(
            mode: mode,
            isTestNetwork: isTestNetwork,
            unreadCount: 2,
            waitingCount: waitingCount,
            walletName: "Daily wallet",
            setMode: setMode,
            open: open
        )
    }

    private func renderedContent(in value: Any) -> (
        strings: Set<String>,
        typeNames: Set<String>
    ) {
        var strings = Set<String>()
        var typeNames = Set<String>()
        var visited = Set<ObjectIdentifier>()

        func visit(_ value: Any, depth: Int) {
            guard depth < 50 else { return }
            typeNames.insert(String(reflecting: type(of: value)))
            if let string = value as? String { strings.insert(string) }

            let mirror = Mirror(reflecting: value)
            if mirror.displayStyle == .class {
                let identifier = ObjectIdentifier(value as AnyObject)
                guard visited.insert(identifier).inserted else { return }
            }
            for child in mirror.children { visit(child.value, depth: depth + 1) }
        }

        visit(value, depth: 0)
        return (strings, typeNames)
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

    private func invokeAction(in value: Any, depth: Int = 0) -> Bool {
        guard depth < 40 else { return false }
        for child in Mirror(reflecting: value).children {
            if child.label == "action", let action = child.value as? (() -> Void) {
                action()
                return true
            }
            if child.label == "closure",
               let action = child.value as? (@MainActor () -> Void) {
                action()
                return true
            }
            if invokeAction(in: child.value, depth: depth + 1) { return true }
        }
        return false
    }
}
