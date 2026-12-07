// Copyright © 2025-2026 Dankest, LLC
// SPDX-License-Identifier: AGPL-3.0-or-later

import XCTest
@testable import WatchApp

@MainActor
final class Design4CoverageTests: XCTestCase {
    func testDesign4ReturnsAViewForEveryGalleryScreen() throws {
        let design = try XCTUnwrap(WatchDesignRegistry.design(number: 4))

        for screen in WatchGalleryFixture.screenNames.sorted() {
            XCTAssertNotNil(
                design.view(screen: screen, model: WatchGalleryFixture.model(for: screen)),
                screen
            )
        }
    }
}
