// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import XCTest
@testable import WatchApp

final class DismissedRequestTests: XCTestCase {
    private var defaults: UserDefaults!
    private var suiteName: String!

    override func setUpWithError() throws {
        suiteName = "DismissedRequestTests.\(UUID().uuidString)"
        defaults = try XCTUnwrap(UserDefaults(suiteName: suiteName))
        defaults.removePersistentDomain(forName: suiteName)
    }

    override func tearDownWithError() throws {
        defaults.removePersistentDomain(forName: suiteName)
    }

    func testRequestWaitsWithoutStoredDismissal() {
        let dismissed = DismissedRequest(defaults: defaults)

        XCTAssertTrue(dismissed.isWaiting(requestId: "req-01"))
        XCTAssertEqual(dismissed.waitingCount(requestId: "req-01"), 1)
    }

    func testEmptyRequestNeverWaits() {
        let dismissed = DismissedRequest(defaults: defaults)

        XCTAssertFalse(dismissed.isWaiting(requestId: ""))
        XCTAssertEqual(dismissed.waitingCount(requestId: ""), 0)
    }

    func testDismissalPersistsAndOnlySuppressesMatchingRequest() {
        let dismissed = DismissedRequest(defaults: defaults)
        dismissed.dismiss("req-01")

        XCTAssertEqual(dismissed.dismissedId, "req-01")
        XCTAssertFalse(dismissed.isWaiting(requestId: "req-01"))
        XCTAssertEqual(dismissed.waitingCount(requestId: "req-01"), 0)

        let restored = DismissedRequest(defaults: defaults)
        XCTAssertEqual(restored.dismissedId, "req-01")
        XCTAssertTrue(restored.isWaiting(requestId: "req-02"))
        XCTAssertEqual(restored.waitingCount(requestId: "req-02"), 1)
        XCTAssertEqual(restored.dismissedId, "req-01")
    }

    func testEmptyDismissalLeavesStoredIdUnchanged() {
        let dismissed = DismissedRequest(defaults: defaults)
        dismissed.dismiss("req-01")
        dismissed.dismiss("")

        XCTAssertEqual(dismissed.dismissedId, "req-01")
    }

    func testStaticWaitingRule() {
        XCTAssertTrue(DismissedRequest.isWaiting(requestId: "req-01", dismissedId: nil))
        XCTAssertFalse(DismissedRequest.isWaiting(requestId: "req-01", dismissedId: "req-01"))
        XCTAssertFalse(DismissedRequest.isWaiting(requestId: "", dismissedId: nil))
        XCTAssertTrue(DismissedRequest.isWaiting(requestId: "req-02", dismissedId: "req-01"))
    }
}
