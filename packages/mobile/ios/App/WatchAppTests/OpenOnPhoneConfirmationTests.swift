// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import XCTest
@testable import WatchApp

final class OpenOnPhoneConfirmationTests: XCTestCase {
    func testVisibilityAndRetapGeneration() {
        let t0 = Date(timeIntervalSince1970: 1_000)
        var confirmation = OpenOnPhoneConfirmation()

        XCTAssertFalse(confirmation.isVisible(at: t0))
        XCTAssertEqual(confirmation.remaining(at: t0), 0)
        XCTAssertEqual(confirmation.show(at: t0), 1)
        XCTAssertTrue(confirmation.isVisible(at: t0))
        XCTAssertEqual(confirmation.remaining(at: t0), 3)
        XCTAssertTrue(confirmation.isVisible(at: t0.addingTimeInterval(2.9)))
        XCTAssertFalse(confirmation.isVisible(at: t0.addingTimeInterval(3)))
        XCTAssertFalse(confirmation.isVisible(at: t0.addingTimeInterval(-0.1)))
        XCTAssertEqual(confirmation.show(at: t0.addingTimeInterval(2)), 2)
        XCTAssertTrue(confirmation.isVisible(at: t0.addingTimeInterval(4)))
        XCTAssertEqual(confirmation.remaining(at: t0.addingTimeInterval(4)), 1)
        confirmation.expire(generation: 1)
        XCTAssertTrue(confirmation.isVisible(at: t0.addingTimeInterval(4)))
        confirmation.expire(generation: 2)
        XCTAssertFalse(confirmation.isVisible(at: t0.addingTimeInterval(4)))
    }

    func testDurationIsThreeSeconds() {
        XCTAssertEqual(OpenOnPhoneConfirmation.duration, 3)
    }
}
