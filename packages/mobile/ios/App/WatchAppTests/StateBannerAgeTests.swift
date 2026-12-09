// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import WatchConnectivity
import XCTest
@testable import WatchApp

@MainActor
final class StateBannerAgeTests: XCTestCase {
    private let templates = [
        "state.ageJustNow": "Updated just now",
        "state.ageMinutes": "Updated {n} min ago",
        "state.ageHours": "Updated {n} h ago",
    ]

    func testAgeTextAtZeroMinutes() {
        XCTAssertEqual(ageText(minutes: 0), "Updated just now")
    }

    func testAgeTextAtFiveMinutes() {
        XCTAssertEqual(ageText(minutes: 5), "Updated 5 min ago")
    }

    func testAgeTextAtNinetyMinutes() {
        XCTAssertEqual(ageText(minutes: 90), "Updated 1 h ago")
    }

    func testAgeTextAtTwentyFourHours() {
        XCTAssertEqual(ageText(minutes: 24 * 60), "Updated 24 h ago")
    }

    func testAmberThresholdRemainsAfterFifteenMinutes() {
        XCTAssertEqual(ageLine(milliseconds: 15 * 60_000), .age)
        XCTAssertEqual(ageLine(milliseconds: 15 * 60_000 + 1), .ageAmber)
    }

    func testRefreshControlSendsRefreshIntent() throws {
        let session = RefreshSessionSpy()
        let phoneLink = PhoneLink(
            session: session,
            saveSnapshot: { _ in },
            saveDetail: { _ in },
            saveImage: { _, _ in }
        )
        let screen = BalancesScreen(
            snapshot: nil,
            mode: nil,
            phoneReachable: true,
            now: nil,
            setMode: { _ in },
            open: { _ in },
            phoneLink: phoneLink
        )

        screen.refresh()

        let message = try XCTUnwrap(session.messages.first)
        XCTAssertEqual(message["kind"] as? String, "refresh")
        XCTAssertNotNil(message["value"] as? [String: Any])
    }

    private func ageText(minutes: Int64) -> String? {
        StateBannerRules.ageText(
            hasSnapshot: true,
            balancesAt: 1_000_000,
            now: 1_000_000 + minutes * 60_000,
            text: { self.templates[$0] ?? $0 }
        )
    }

    private func ageLine(milliseconds: Int64) -> WatchAgeLine? {
        StateBannerRules.ageLine(
            hasSnapshot: true,
            balancesAt: 1_000_000,
            now: 1_000_000 + milliseconds
        )
    }
}

private final class RefreshSessionSpy: PhoneSession {
    var isReachable = true
    var messages: [[String: Any]] = []

    func setDelegate(_ delegate: WCSessionDelegate) {}
    func activate() {}
    func send(_ message: [String: Any]) { messages.append(message) }
}
