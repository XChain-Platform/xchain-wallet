// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI
import XCTest
@testable import WatchApp

@MainActor
final class StatusScreenTests: XCTestCase {
    private func screen(
        reachable: Bool = true,
        hideAmounts: Bool = false,
        onToggleHideAmounts: @escaping (Bool) -> Void = { _ in }
    ) -> StatusScreen {
        StatusScreen(
            reachable: reachable,
            balancesAt: 1_700_000_000_000,
            session: "unlocked",
            hideAmounts: hideAmounts,
            appVersion: "1.2.3",
            walletName: "Daily wallet",
            networkName: "Mainnet",
            onToggleHideAmounts: onToggleHideAmounts
        )
    }

    func testAboutHasOnlyThePhoneStatusRow() {
        let rows = screen().rows

        XCTAssertEqual(rows, [
            StatusRows.Row(labelKey: "about.phone", valueKey: "about.connected"),
        ])
    }

    func testUnreachablePhoneUsesNotConnectedStatus() {
        XCTAssertEqual(screen(reachable: false).rows, [
            StatusRows.Row(labelKey: "about.phone", valueKey: "about.notConnected"),
        ])
    }

    func testAboutIdentityIncludesLogoAppVersionWalletAndNetwork() {
        let view = screen()
        let content = renderedContent(in: view.body)

        XCTAssertEqual(StatusScreen.logoName, "XChainLogo")
        XCTAssertEqual(StatusScreen.appNameKey, "about.appName")
        XCTAssertEqual(view.appVersion, "1.2.3")
        XCTAssertEqual(view.walletName, "Daily wallet")
        XCTAssertEqual(view.networkName, "Mainnet")
        XCTAssertTrue(content.strings.contains("XChainLogo"))
        XCTAssertTrue(content.strings.contains("about.appName"))
        XCTAssertTrue(content.strings.contains("state.version"))
        XCTAssertTrue(content.strings.contains("Daily wallet"))
        XCTAssertTrue(content.strings.contains("Mainnet"))
        XCTAssertTrue(content.strings.contains("about.phone"))
        XCTAssertTrue(content.strings.contains("about.connected"))
        XCTAssertFalse(content.strings.contains("about.wallet"))
        XCTAssertFalse(content.strings.contains("about.network"))
        XCTAssertFalse(content.strings.contains("state.lastSync"))
        XCTAssertFalse(content.strings.contains("state.session"))
    }

    func testNetworkNameIsCapitalized() {
        for (networkName, displayName) in [
            ("mainnet", "Mainnet"),
            ("testnet", "Testnet"),
            ("regtest", "Regtest"),
        ] {
            let view = StatusScreen(
                reachable: true,
                balancesAt: nil,
                session: nil,
                hideAmounts: false,
                appVersion: "1.2.3",
                walletName: "Daily wallet",
                networkName: networkName,
                onToggleHideAmounts: { _ in }
            )

            XCTAssertEqual(view.networkName, displayName)
            XCTAssertTrue(renderedContent(in: view.body).strings.contains(displayName))
        }
    }

    func testHideAmountsControlRemainsBelowPhoneStatus() {
        var values: [Bool] = []
        let view = screen(
            hideAmounts: true,
            onToggleHideAmounts: { values.append($0) }
        )
        let content = renderedContent(in: view.body)

        XCTAssertTrue(view.hideAmounts)
        XCTAssertTrue(content.strings.contains("state.hideAmounts"))
        view.onToggleHideAmounts(false)
        XCTAssertEqual(values, [false])
    }

    private func renderedContent(in value: Any) -> (strings: Set<String>, typeNames: Set<String>) {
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
}
