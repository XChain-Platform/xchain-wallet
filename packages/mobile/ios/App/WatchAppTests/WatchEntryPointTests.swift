// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI
import XCTest
@testable import WatchApp

@MainActor
final class WatchEntryPointTests: XCTestCase {
    func testBalancesURLRoutesToBalancesAndUnknownURLsAreIgnored() throws {
        XCTAssertEqual(
            WatchScreenGraph.entryPoint(url: try XCTUnwrap(URL(string: "xchain://balances"))),
            .balances
        )
        XCTAssertNil(
            WatchScreenGraph.entryPoint(url: try XCTUnwrap(URL(string: "xchain://alerts")))
        )
        XCTAssertNil(
            WatchScreenGraph.entryPoint(url: try XCTUnwrap(URL(string: "https://balances")))
        )
    }

    func testAlertTapRoutesToMatchingDetailOrAlertsList() {
        let inbox = [item(id: "alert-1")]
        let delegate = WatchApplicationDelegate(
            pendingRequest: { nil },
            pendingInbox: { inbox }
        )

        XCTAssertTrue(delegate.route(
            notificationId: "alert-1",
            category: "alert",
            actionId: NotificationSceneRules.defaultActionId
        ))
        XCTAssertEqual(delegate.entryPoint, .alertDetail(id: "alert-1"))

        XCTAssertTrue(delegate.route(
            notificationId: "missing-alert",
            category: "alert",
            actionId: NotificationSceneRules.defaultActionId
        ))
        XCTAssertEqual(delegate.entryPoint, .alerts)
    }

    func testAlertRouteIgnoresUnsupportedActionsAndCategories() {
        let delegate = WatchApplicationDelegate(
            pendingRequest: { nil },
            pendingInbox: { [self.item(id: "alert-1")] }
        )

        XCTAssertFalse(delegate.route(
            notificationId: "alert-1",
            category: "alert",
            actionId: NotificationSceneRules.dismissActionId
        ))
        XCTAssertFalse(delegate.route(
            notificationId: "alert-1",
            category: "unknown",
            actionId: NotificationSceneRules.defaultActionId
        ))
        XCTAssertNil(delegate.entryPoint)
    }

    func testActiveRefreshGateAllowsAtMostOneRefreshEveryThirtySeconds() {
        var gate = BalancesRefreshGate()
        let start = Date(timeIntervalSince1970: 1_000)

        XCTAssertFalse(gate.shouldRefresh(scenePhase: .inactive, now: start))
        XCTAssertTrue(gate.shouldRefresh(scenePhase: .active, now: start))
        XCTAssertFalse(gate.shouldRefresh(
            scenePhase: .active,
            now: start.addingTimeInterval(29.999)
        ))
        XCTAssertFalse(gate.shouldRefresh(
            scenePhase: .background,
            now: start.addingTimeInterval(30)
        ))
        XCTAssertTrue(gate.shouldRefresh(
            scenePhase: .active,
            now: start.addingTimeInterval(30)
        ))
    }

    private func item(id: String) -> SnapshotInboxItem {
        SnapshotInboxItem(
            id: id,
            family: "messages",
            kind: "message",
            title: "Title",
            body: "Body",
            at: 1,
            read: false
        )
    }
}
