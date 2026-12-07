// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import XCTest
@testable import WatchApp

@MainActor
final class Design1CoverageTests: XCTestCase {
    func testDesignReturnsAViewForEveryGalleryScreen() {
        let design = Design1()

        for screen in WatchGalleryFixture.screenNames.sorted() {
            XCTAssertNotNil(
                design.view(screen: screen, model: WatchGalleryFixture.model(for: screen)),
                screen
            )
        }
    }

    func testDesignRejectsUnknownScreen() {
        XCTAssertNil(
            Design1().view(
                screen: "unknown-screen",
                model: WatchGalleryFixture.model(for: "balances-fiat")
            )
        )
    }
}
